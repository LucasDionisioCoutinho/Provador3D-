"""Gera as 3 roupas de exemplo da demonstração a partir da foto real da camiseta da loja.

  lisa       camiseta branca sem o logo (logo apagado)
  estampada  a mesma camiseta com uma estampa listrada + bolinhas, mantendo sombras e dobras
  justa      regata canelada preta, ajustada ao corpo, desenhada aqui

Uso: python scripts/gerar-roupas.py   (precisa de Pillow e numpy)
"""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

AQUI = os.path.dirname(os.path.abspath(__file__))
ORIGEM = os.path.join(AQUI, '..', '..', '..', 'produtos', 'camiseta.png')
DESTINO = os.path.join(AQUI, '..', 'public', 'roupas')
os.makedirs(DESTINO, exist_ok=True)

cam = np.asarray(Image.open(ORIGEM).convert('RGBA')).astype(np.float32)
rgb, alfa = cam[..., :3], cam[..., 3]
h, w = alfa.shape

# --- lisa: apaga o logo (pixels escuros no peito) trocando pela cor do tecido em volta
lum = rgb.mean(axis=2)
caixa = np.zeros_like(lum, bool)
caixa[110:200, 220:310] = True
logo = caixa & (lum < 200) & (alfa > 0)
logo = np.asarray(Image.fromarray((logo * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(7))) > 0
lisa = rgb.copy()
anel = caixa & ~logo & (alfa > 0)
tecido = np.median(rgb[anel], axis=0)  # cor do tecido em volta do logo
lisa[logo] = tecido
suave = np.asarray(Image.fromarray(lisa.astype(np.uint8)).filter(ImageFilter.GaussianBlur(3))).astype(np.float32)
borda = np.asarray(Image.fromarray((logo * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(9))) > 0
lisa[borda] = suave[borda]
Image.fromarray(np.dstack([lisa, alfa]).astype(np.uint8)).save(os.path.join(DESTINO, 'camiseta-lisa.png'))

# --- estampada: padrão colorido multiplicado pela sombra do tecido
sombra = (lisa.mean(axis=2) / 255.0)[..., None]
sombra = np.clip(sombra / np.percentile(sombra[alfa > 0], 90), 0, 1.05)
yy, xx = np.mgrid[0:h, 0:w]
cores = np.array([[214, 64, 69], [245, 238, 220], [32, 76, 140], [245, 238, 220]], np.float32)
faixa = ((yy + xx * 0.35) // 34).astype(int) % 4
padrao = cores[faixa]
bolinha = ((xx % 46 - 23) ** 2 + (yy % 46 - 23) ** 2) < 7 ** 2
padrao[bolinha & (faixa % 2 == 1)] = [240, 180, 40]
estampada = np.clip(padrao * sombra, 0, 255)
Image.fromarray(np.dstack([estampada, alfa]).astype(np.uint8)).save(os.path.join(DESTINO, 'camiseta-estampada.png'))

# --- justa: regata canelada preta, cintura marcada
W, H = 520, 700
img = Image.new('RGBA', (W, H), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
cx = W // 2

def curva(p0, p1, p2, n=24):  # Bézier quadrática
    return [((1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t ** 2 * p2[0],
             (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t ** 2 * p2[1]) for t in np.linspace(0, 1, n)]

direita = (
    [(cx + 62, 30), (cx + 96, 30)]                         # alça
    + curva((cx + 96, 30), (cx + 100, 175), (cx + 158, 215))  # cava
    + curva((cx + 158, 215), (cx + 112, 430), (cx + 132, 665))  # lateral, cintura marcada
)
esquerda = [(2 * cx - x, y) for x, y in reversed(direita)]
decote = curva((cx - 62, 30), (cx, 230), (cx + 62, 30))
contorno = decote + direita + [(cx + 132, 665), (cx - 132, 665)] + esquerda
d.polygon(contorno, fill=(28, 28, 32, 255))
arr = np.asarray(img).astype(np.float32)
m = arr[..., 3] > 0
yy, xx = np.mgrid[0:H, 0:W]
canelado = 0.82 + 0.18 * (np.sin(xx / 3.2) > 0)                          # nervuras verticais
volume = 1.0 + 0.55 * np.exp(-((xx - cx) / 120.0) ** 2) * (yy > 120)     # luz no centro do tronco
arr[..., :3] = np.clip(arr[..., :3] * (canelado * volume)[..., None], 0, 255)
arr[~m] = 0
out = Image.fromarray(arr.astype(np.uint8))
a = out.getchannel('A').filter(ImageFilter.GaussianBlur(1.2))
out.putalpha(a)
out.save(os.path.join(DESTINO, 'regata-justa.png'))
print('ok:', os.listdir(DESTINO))
