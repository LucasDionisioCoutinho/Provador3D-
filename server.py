#!/usr/bin/env python3
"""Servidor do protótipo do provador virtual.

Serve os arquivos da página e, se houver chave configurada, faz a ponte com o
serviço de try-on por IA (FASHN v1.6 hospedado no fal.ai). A chave fica só no
servidor, nunca no navegador do cliente.

Uso:
    pip install gradio_client              # uma vez, para a IA gratuita
    python3 server.py                      # IA gratuita (IDM-VTON no Hugging Face) + prévia
    FAL_KEY=sua_chave python3 server.py    # IA paga (FASHN no fal.ai), mais rápida e melhor

A IA gratuita usa uma demonstração pública no Hugging Face (ZeroGPU): tem fila,
limite de uso por dia e licença só para uso não comercial. Serve para testar.
Com uma conta gratuita no Hugging Face, HF_TOKEN=seu_token aumenta o limite.
Depois abra http://localhost:8000
Para abrir no celular na mesma rede Wi-Fi: HOST=0.0.0.0 python3 server.py
e acesse http://IP-DO-COMPUTADOR:8000 no celular.
"""
import base64
import json
import os
import tempfile
import threading
import urllib.error
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
FAL_KEY = os.environ.get("FAL_KEY", "").strip()
FAL_URL = os.environ.get("FAL_URL", "https://fal.run/fal-ai/fashn/tryon/v1.6")
MAX_BODY = 15 * 1024 * 1024
CATEGORIES = {"tops", "bottoms", "one-pieces", "auto"}
HF_SPACE = os.environ.get("HF_SPACE", "yisol/IDM-VTON")

try:
    from gradio_client import Client, handle_file  # IA gratuita
except ImportError:
    Client = None

PROVIDER = "fal" if FAL_KEY else ("hf" if Client else None)
_hf_client = None
_hf_lock = threading.Lock()


def save_data_url(data_url, folder, name):
    header, b64 = data_url.split(",", 1)
    ext = "png" if "png" in header else "jpg"
    path = os.path.join(folder, f"{name}.{ext}")
    with open(path, "wb") as f:
        f.write(base64.b64decode(b64))
    return path


def tryon_hf(model, garment, description):
    """IDM-VTON: só troca peças de cima (camisetas, camisas, blusas)."""
    global _hf_client
    with _hf_lock:  # uma prova por vez: a demonstração gratuita tem fila
        if _hf_client is None:
            token = os.environ.get("HF_TOKEN") or None
            _hf_client = Client(HF_SPACE, hf_token=token) if token else Client(HF_SPACE)
        with tempfile.TemporaryDirectory() as tmp:
            person = save_data_url(model, tmp, "pessoa")
            cloth = save_data_url(garment, tmp, "peca")
            result = _hf_client.predict(
                dict={"background": handle_file(person), "layers": [], "composite": None},
                garm_img=handle_file(cloth),
                garment_des=description[:200],
                is_checked=True,        # máscara automática
                is_checked_crop=True,   # recorta e devolve na foto inteira
                denoise_steps=30,
                seed=42,
                api_name="/tryon",
            )
        out_path = result[0] if isinstance(result, (list, tuple)) else result
        with open(out_path, "rb") as f:
            data = f.read()
    mime = "image/png" if data[:4] == b"\x89PNG" else "image/webp" if data[8:12] == b"WEBP" else "image/jpeg"
    return f"data:{mime};base64," + base64.b64encode(data).decode()


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def send_json(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/api/config":
            cats = ["tops", "bottoms", "one-pieces"] if PROVIDER == "fal" else ["tops"]
            return self.send_json(200, {"ai": bool(PROVIDER), "provider": PROVIDER, "categories": cats})
        return super().do_GET()

    def do_POST(self):
        if self.path != "/api/tryon":
            return self.send_json(404, {"error": "não encontrado"})
        if not PROVIDER:
            return self.send_json(400, {"error": "IA não configurada (instale gradio_client ou defina FAL_KEY)"})
        size = int(self.headers.get("Content-Length") or 0)
        if size <= 0 or size > MAX_BODY:
            return self.send_json(413, {"error": "imagem grande demais"})
        try:
            req = json.loads(self.rfile.read(size))
            model, garment = req["model_image"], req["garment_image"]
            if not (model.startswith("data:image/") and garment.startswith("data:image/")):
                raise ValueError
        except (ValueError, KeyError, TypeError):
            return self.send_json(400, {"error": "pedido inválido"})
        category = req.get("category") if req.get("category") in CATEGORIES else "auto"
        if PROVIDER == "hf":
            if category not in ("tops", "auto"):
                return self.send_json(400, {"error": "a IA gratuita só troca peças de cima"})
            try:
                return self.send_json(200, {"image": tryon_hf(model, garment, str(req.get("description") or "t-shirt"))})
            except Exception as e:
                msg = str(e)
                self.log_error("hf: %s", msg[:300])
                if "quota" in msg.lower():
                    return self.send_json(429, {"error": "a IA gratuita atingiu o limite de uso de hoje; tente mais tarde ou use um HF_TOKEN"})
                return self.send_json(502, {"error": "a IA gratuita não respondeu (pode estar cheia); tente de novo em alguns minutos"})
        payload = {
            "model_image": model,
            "garment_image": garment,
            "category": category,
            "mode": "balanced",
            "garment_photo_type": "flat-lay",
            "moderation_level": "conservative",
            "output_format": "jpeg",
            "sync_mode": True,  # resultado volta direto, sem ficar guardado no histórico do serviço
        }
        call = urllib.request.Request(
            FAL_URL,
            data=json.dumps(payload).encode(),
            headers={"Authorization": f"Key {FAL_KEY}", "Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(call, timeout=120) as r:
                out = json.loads(r.read())
        except urllib.error.HTTPError as e:
            detail = e.read().decode(errors="replace")[:300]
            self.log_error("fal %s: %s", e.code, detail)
            return self.send_json(502, {"error": f"o serviço de IA recusou o pedido ({e.code})"})
        except Exception as e:  # rede, timeout
            self.log_error("fal: %s", e)
            return self.send_json(502, {"error": "o serviço de IA não respondeu"})
        images = out.get("images") or []
        if not images or not images[0].get("url"):
            return self.send_json(502, {"error": "o serviço não devolveu imagem"})
        return self.send_json(200, {"image": images[0]["url"]})


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8000"))
    ia = {"fal": "paga (fal.ai)", "hf": "gratuita (Hugging Face)"}.get(PROVIDER, "desligada: rode pip install gradio_client")
    print(f"Provador em http://localhost:{port}  (IA: {ia})")
    ThreadingHTTPServer((os.environ.get("HOST", "127.0.0.1"), port), Handler).serve_forever()
