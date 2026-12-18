// Compara modelos de prova virtual do fal.ai com as mesmas fotos e a mesma peça.
// GASTA CRÉDITOS DE VERDADE (~US$ 0,04 a 0,075 por prova). Uso:
//   node test/comparar-modelos.mjs <peça.jpg> "<descrição da peça>" <foto1> [foto2 ...]
// Opções (variáveis de ambiente): MODELOS=flux-vto,image-apps (só esses), PESSOA_MP=2 e PECA_MP=1
// (tamanho enviado), ROTULO=v2 (sufixo dos arquivos, para não sobrescrever rodadas anteriores).
// Resultado: test/resultados/comparacao/ (uma imagem por prova + uma folha lado a lado).
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const [peca, descricao, ...fotos] = process.argv.slice(2);
if (!peca || !descricao || !fotos.length) {
  console.error('uso: node test/comparar-modelos.mjs <peça.jpg> "<descrição>" <foto1> [foto2 ...]');
  process.exit(1);
}
const CHAVE = process.env.FAL_KEY;
if (!CHAVE) { console.error('FAL_KEY ausente no .env'); process.exit(1); }
const SAIDA = path.resolve('test/resultados/comparacao');
fs.mkdirSync(SAIDA, { recursive: true });

// JPEG com no máximo `mp` megapixels (o FLUX aceita pessoa até 2 MP e peça até 1 MP).
async function jpeg(arquivo, mp) {
  const img = sharp(arquivo).rotate();
  const { width: w, height: h } = await img.metadata();
  const escala = Math.min(1, Math.sqrt((mp * 1e6) / (w * h)));
  const buf = await img.resize(Math.round(w * escala), Math.round(h * escala)).flatten({ background: '#fff' }).jpeg({ quality: 92 }).toBuffer();
  return { uri: `data:image/jpeg;base64,${buf.toString('base64')}`, w: Math.round(w * escala), h: Math.round(h * escala) };
}
const proporcao = (w, h) => {
  const r = w / h, op = { '9:16': 9 / 16, '3:4': 3 / 4, '1:1': 1, '4:3': 4 / 3, '16:9': 16 / 9 };
  return Object.entries(op).sort((a, b) => Math.abs(a[1] - r) - Math.abs(b[1] - r))[0][0];
};

const MODELOS = {
  'flux-vto': {
    nome: 'FLUX Try-On Pro', url: 'https://fal.run/fal-ai/flux-pro/v1/vto',
    corpo: (p, g) => ({
      prompt: `${descricao}. Change only the clothing: the person wears this garment instead of their current outfit. Everything else in the person photo stays exactly as it is: face, hair, body, pose, hands, anything they hold or carry, their shoes, the background, the floor and the lighting. Do not add or remove anything else.`,
      human_image_url: p.uri, garment_image_url: g.uri, seed: 42, output_format: 'jpeg', sync_mode: true,
    }),
  },
  'image-apps': {
    nome: 'Virtual Try-On (image-apps)', url: 'https://fal.run/fal-ai/image-apps-v2/virtual-try-on',
    corpo: (p, g) => ({ person_image_url: p.uri, clothing_image_url: g.uri, preserve_pose: true, aspect_ratio: { ratio: proporcao(p.w, p.h) } }),
  },
  'fashn-mascara': {
    nome: 'FASHN v1.6 (máscara)', url: 'https://fal.run/fal-ai/fashn/tryon/v1.6',
    corpo: (p, g) => ({
      model_image: p.uri, garment_image: g.uri, category: 'one-pieces', mode: 'quality', garment_photo_type: 'model',
      segmentation_free: false, moderation_level: 'conservative', num_samples: 1, seed: 42, output_format: 'jpeg', sync_mode: true,
    }),
  },
};

async function rodar(chave, modelo, pessoa, roupa) {
  const t = Date.now();
  const r = await fetch(modelo.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Key ${CHAVE}` },
    body: JSON.stringify(modelo.corpo(pessoa, roupa)),
  });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`HTTP ${r.status} ${JSON.stringify(json?.detail ?? json).slice(0, 300)}`);
  const url = json.images?.[0]?.url;
  if (!url) throw new Error(`sem imagem: ${JSON.stringify(json).slice(0, 300)}`);
  const buf = url.startsWith('data:') ? Buffer.from(url.slice(url.indexOf(',') + 1), 'base64') : Buffer.from(await (await fetch(url)).arrayBuffer());
  return { buf, s: ((Date.now() - t) / 1000).toFixed(1) };
}

const ESCOLHIDOS = process.env.MODELOS ? process.env.MODELOS.split(',') : Object.keys(MODELOS);
for (const id of Object.keys(MODELOS)) if (!ESCOLHIDOS.includes(id)) delete MODELOS[id];
const SUFIXO = process.env.ROTULO ? `--${process.env.ROTULO}` : '';
// CORTAR_PES=0.07 corta essa fração de baixo da foto da peça (os pés da modelo), para o
// modelo não copiar o calçado dela para a cliente.
let pecaUsada = peca;
if (Number(process.env.CORTAR_PES) > 0) {
  const m = await sharp(peca).metadata();
  pecaUsada = await sharp(peca).extract({ left: 0, top: 0, width: m.width, height: Math.round(m.height * (1 - Number(process.env.CORTAR_PES))) }).toBuffer();
}
const roupa = await jpeg(pecaUsada, Number(process.env.PECA_MP || 0.5));
const linhas = [];
for (const foto of fotos) {
  const pessoa = await jpeg(foto, Number(process.env.PESSOA_MP || 1));
  const base = path.basename(foto, path.extname(foto));
  const res = await Promise.all(Object.entries(MODELOS).map(async ([id, m]) => {
    try {
      const { buf, s } = await rodar(id, m, pessoa, roupa);
      const arq = path.join(SAIDA, `${base}--${id}${SUFIXO}.jpg`);
      fs.writeFileSync(arq, buf);
      console.log(`ok    ${base} · ${m.nome}: ${s}s`);
      return { id, buf };
    } catch (e) {
      console.log(`ERRO  ${base} · ${m.nome}: ${e.message}`);
      return { id, buf: null };
    }
  }));
  linhas.push({ foto, res });
}

// Folha lado a lado: foto original | peça | um resultado por modelo.
const ALT = 640, rotulos = ['Foto enviada', 'Peça', ...Object.values(MODELOS).map((m) => m.nome)];
const col = async (entrada) => entrada ? sharp(entrada).rotate().resize({ height: ALT }).toBuffer({ resolveWithObject: true }) : null;
const blocos = [];
for (const { foto, res } of linhas) blocos.push(await Promise.all([foto, pecaUsada, ...res.map((r) => r.buf)].map(col)));
const LARG = Math.max(...blocos.map((b) => b.reduce((s, c) => s + (c ? c.info.width : 300) + 16, 16)));
const composicao = [];
const svgTexto = (t) => Buffer.from(`<svg width="420" height="40"><text x="0" y="28" font-family="Arial" font-size="24" fill="#111">${t}</text></svg>`);
blocos.forEach((b, i) => {
  let x = 16; const y = 16 + i * (ALT + 60);
  b.forEach((c, j) => {
    composicao.push({ input: svgTexto(rotulos[j]), left: x, top: y });
    if (c) composicao.push({ input: c.data, left: x, top: y + 44 });
    x += (c ? c.info.width : 300) + 16;
  });
});
const folha = path.join(SAIDA, `comparacao${SUFIXO}.jpg`);
await sharp({ create: { width: LARG, height: 16 + blocos.length * (ALT + 60), channels: 3, background: '#fff' } })
  .composite(composicao).jpeg({ quality: 85 }).toFile(folha);
console.log(`\nfolha: ${folha}`);
