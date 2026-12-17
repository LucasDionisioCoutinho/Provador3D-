// Testes com os motores de IA de verdade (gastam cota). Passam pela API completa:
// validação, fila, limite e timeout de 60 s.
//
//   node test/preparar-fotos.mjs                 (uma vez)
//   node test/motores.mjs                        (todos os motores configurados)
//   node test/motores.mjs --motores fashn --tentativas 3
//
// Saída: test/resultados/ (imagens, comparações e motores.json)
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { criarApp } from '../src/app.js';
import { MOTORES } from '../motores/index.js';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const FOTOS = path.join(AQUI, 'fotos');
const SAIDA = path.join(AQUI, 'resultados');
fs.mkdirSync(SAIDA, { recursive: true });

const arg = (nome, padrao) => { const i = process.argv.indexOf(`--${nome}`); return i > 0 ? process.argv[i + 1] : padrao; };
const configurado = { catvton: true, gemini: !!process.env.GEMINI_API_KEY, fashn: !!process.env.FAL_KEY };
const motores = arg('motores', 'fashn,catvton,gemini').split(',').filter((m) => MOTORES[m]);
const TENTATIVAS = Number(arg('tentativas', 10));
const SO = arg('so', '1,2,3,4').split(',');

process.env.LIMITE_DIARIO = '1000';
process.env.LIMITE_DIARIO_IP = '1000';
const silencio = console.log;

async function subir(nome) {
  console.log = () => {}; // o log do servidor atrapalha a leitura do relatório
  const s = criarApp({ motor: MOTORES[nome] }).listen(0);
  await new Promise((r) => s.once('listening', r));
  console.log = silencio;
  return { base: `http://127.0.0.1:${s.address().port}`, fechar: () => s.close() };
}

async function provar(base, foto, roupa) {
  const form = new FormData();
  form.append('roupa', roupa);
  form.append('foto', new Blob([fs.readFileSync(path.join(FOTOS, foto))], { type: foto.endsWith('.png') ? 'image/png' : 'image/jpeg' }), foto);
  const t0 = Date.now();
  console.log = () => {};
  const r = await fetch(`${base}/api/provar`, { method: 'POST', body: form, headers: { 'X-Visitante': 'teste-' + Math.random() } });
  const ms = Date.now() - t0;
  const corpo = r.ok ? Buffer.from(await r.arrayBuffer()) : await r.json().catch(() => ({}));
  console.log = silencio;
  return r.ok ? { ok: true, status: r.status, ms, imagem: corpo } : { ok: false, status: r.status, ms, erro: corpo.erro, mensagem: corpo.mensagem };
}

const rotulo = (texto, largura) => Buffer.from(`<svg width="${largura}" height="44"><rect width="100%" height="100%" fill="#fff"/><text x="8" y="29" font-size="20" font-family="sans-serif" fill="#111">${texto.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text></svg>`);

/** Monta uma folha com as imagens lado a lado (ou o erro, se falhou). */
async function montar(arquivo, celulas) {
  const L = 360, A = 480;
  const blocos = await Promise.all(celulas.map(async ({ titulo, imagem, erro }) => {
    const img = imagem
      ? await sharp(imagem).resize(L, A, { fit: 'contain', background: '#f3f4f6' }).png().toBuffer()
      : await sharp({ create: { width: L, height: A, channels: 3, background: '#fee2e2' } })
        .composite([{ input: Buffer.from(`<svg width="${L}" height="${A}"><foreignObject/><text x="14" y="${A / 2}" font-size="17" font-family="sans-serif" fill="#991b1b">${(erro || 'falhou').slice(0, 38).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text></svg>`) }]).png().toBuffer();
    return sharp({ create: { width: L, height: A + 44, channels: 3, background: '#fff' } })
      .composite([{ input: rotulo(titulo, L), top: 0, left: 0 }, { input: img, top: 44, left: 0 }]).png().toBuffer();
  }));
  await sharp({ create: { width: L * blocos.length + 8 * (blocos.length - 1), height: A + 44, channels: 3, background: '#fff' } })
    .composite(blocos.map((b, i) => ({ input: b, top: 0, left: i * (L + 8) })))
    .jpeg({ quality: 88 }).toFile(path.join(SAIDA, arquivo));
}

const relatorio = { data: new Date().toISOString(), motores: {} };
const fmt = (r) => (r.ok ? `ok em ${(r.ms / 1000).toFixed(1)} s` : `${r.status} ${r.erro}: ${r.mensagem} (${(r.ms / 1000).toFixed(1)} s)`);

for (const nome of motores) {
  const rel = (relatorio.motores[nome] = { nome: MOTORES[nome].nome });
  console.log(`\n=== ${MOTORES[nome].nome} ===`);
  if (!configurado[nome]) { rel.pulado = 'chave do motor não configurada (FAL_KEY ou GEMINI_API_KEY)'; console.log('pulado:', rel.pulado); continue; }
  const srv = await subir(nome);
  try {
    if (SO.includes('1') || SO.includes('2')) {
      console.log('Teste 1/2: mesma pessoa, peça lisa, estampada e justa');
      const celulas = [{ titulo: 'Original', imagem: fs.readFileSync(path.join(FOTOS, 'mulher.png')) }];
      rel.pecas = {};
      for (const roupa of ['camiseta-lisa', 'camiseta-estampada', 'regata-justa']) {
        const r = await provar(srv.base, 'mulher.png', roupa);
        rel.pecas[roupa] = { ok: r.ok, ms: r.ms, erro: r.erro, mensagem: r.mensagem };
        console.log(`  ${roupa}: ${fmt(r)}`);
        if (r.ok) fs.writeFileSync(path.join(SAIDA, `${nome}-${roupa}.jpg`), r.imagem);
        celulas.push({ titulo: `${roupa} (${(r.ms / 1000).toFixed(0)} s)`, imagem: r.imagem, erro: r.mensagem });
      }
      await montar(`comparar-${nome}-pecas.jpg`, celulas);
    }
    if (SO.includes('3')) {
      console.log('Teste 3: fotos ruins enviadas direto ao servidor (sem a checagem do navegador)');
      rel.fotosRuins = {};
      for (const foto of ['escura.jpg', 'lado.jpg', 'cortada.jpg']) {
        const r = await provar(srv.base, foto, 'camiseta-lisa');
        rel.fotosRuins[foto] = { ok: r.ok, status: r.status, ms: r.ms, erro: r.erro, mensagem: r.mensagem };
        console.log(`  ${foto}: ${fmt(r)}`);
        if (r.ok) fs.writeFileSync(path.join(SAIDA, `${nome}-ruim-${foto}`), r.imagem);
      }
    }
    if (SO.includes('4')) {
      console.log(`Teste 4: ${TENTATIVAS} tentativas seguidas (homem + camiseta estampada)`);
      const tentativas = [];
      for (let i = 0; i < TENTATIVAS; i++) {
        const r = await provar(srv.base, 'homem.png', 'camiseta-estampada');
        tentativas.push({ ok: r.ok, ms: r.ms, status: r.status, erro: r.erro });
        console.log(`  ${i + 1}: ${fmt(r)}`);
        if (r.ok && i === 0) fs.writeFileSync(path.join(SAIDA, `${nome}-homem-estampada.jpg`), r.imagem);
      }
      const oks = tentativas.filter((t) => t.ok).map((t) => t.ms).sort((a, b) => a - b);
      rel.tentativas = tentativas;
      rel.resumo = {
        sucesso: `${oks.length}/${TENTATIVAS}`,
        taxaFalha: `${Math.round((100 * (TENTATIVAS - oks.length)) / TENTATIVAS)}%`,
        tempoMedio: oks.length ? `${(oks.reduce((a, b) => a + b, 0) / oks.length / 1000).toFixed(1)} s` : '-',
        tempoMediano: oks.length ? `${(oks[Math.floor(oks.length / 2)] / 1000).toFixed(1)} s` : '-',
        tempoMax: oks.length ? `${(oks.at(-1) / 1000).toFixed(1)} s` : '-',
      };
      console.log('  resumo:', JSON.stringify(rel.resumo));
    }
  } finally {
    srv.fechar();
  }
}

// Teste 1: mesma pessoa e mesma peça nos dois motores
const lado = motores.filter((m) => fs.existsSync(path.join(SAIDA, `${m}-camiseta-lisa.jpg`)));
if (lado.length) {
  await montar('comparar-motores.jpg', [
    { titulo: 'Original', imagem: fs.readFileSync(path.join(FOTOS, 'mulher.png')) },
    ...lado.map((m) => ({ titulo: MOTORES[m].nome.slice(0, 30), imagem: fs.readFileSync(path.join(SAIDA, `${m}-camiseta-lisa.jpg`)) })),
  ]);
}
fs.writeFileSync(path.join(SAIDA, 'motores.json'), JSON.stringify(relatorio, null, 2));
console.log('\nRelatório em test/resultados/motores.json');
process.exit(0);
