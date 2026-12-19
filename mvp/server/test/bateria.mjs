// Bateria de provas com peças reais de loja: as mesmas peças e fotos em cada motor, lado a lado.
// Usa o caminho real do servidor (baixa a foto da peça, valida a foto da cliente, recorta) e só
// troca o motor. O recorte é o que o widget mede na foto da peça (o servidor só usa a base: os pés).
//
//   node test/bateria.mjs            prévia GRÁTIS: a imagem exata que cada motor receberia
//   node test/bateria.mjs --rodar    provas de verdade (GASTA: ~US$ 0,05 Nano Banana, ~0,075 FASHN)
//                                    --so 1,3 (só essas peças)  --clientes a.jpg,b.jpg (fotos de test/fotos)  --motores nanobanana,fashn (padrão: os dois)
// Saída: test/resultados/bateria/ (folha-previa.jpg ou folha-provas.jpg, mais as imagens).
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

process.env.BANCO = ':memory:';
process.env.LIMITE_DIARIO_IP = '1000';
const { criarApp } = await import('../src/app.js');
const fashn = await import('../motores/fashn.js');
const nanobanana = await import('../motores/nanobanana.js');

const CDN = 'https://acdn-us.mitiendanube.com/stores/001/345/808/products/';
const FUT = 'https://dcdn-us.mitiendanube.com/stores/004/435/066/products/';
// Peças da Be Moon, com a foto da cor escolhida e o que o widget mediu nela (test/medir no navegador).
const PECAS = [
  { nome: 'MACAQUINHO MODELADOR KAREN COM MANGA (marsala)', tipo: 'overall', url: CDN + 'img_9442-1afbe9c65488dd66e017894053959268-1024-1024.webp', recorte: '0.097,1.000' },
  { nome: 'MACAQUINHO MODELADOR KAREN COM MANGA (verde)', tipo: 'overall', url: CDN + 'img_9473-0bc3c9c067a0b04af317894053957617-1024-1024.webp', recorte: '0.141,1.000' },
  { nome: 'MACACÃO TRICOT MODAL VIRGINIA', tipo: 'overall', url: CDN + 'facetune_01-06-2025-21-34-30-f06e95cac478da870717488246311750-1024-1024.webp', recorte: '0.247,0.942' },
  { nome: 'CALÇA JEANS CORES', tipo: 'lower', url: CDN + 'img_4457-a863cc31b06ae37f7817870681728099-1024-1024.webp', recorte: '0.228,0.965' },
  { nome: 'SAIA MANAUS', tipo: 'lower', url: CDN + 'img_2804-34afbae5e8bbe2960e17613331278200-1024-1024.webp', recorte: '0.164,1.000' },
  { nome: 'BLUSA GABY ALÇA MÉDIA (marinho)', tipo: 'upper', url: CDN + 'facetune_12-04-2025-11-02-11-57ca7fa067d43e310217444667567436-1024-1024.webp' },
  // Futwear (camisas de time, foto sem modelo)
  { nome: 'Camisa Flamengo III - 2026', tipo: 'upper', url: FUT + 'img_8093-82a0782f029cbcc65e17896748571579-1024-1024.webp' },
  { nome: 'Camiseta Corinthians Retrô 1990 Kalunga listrada', tipo: 'upper', url: FUT + 'img_1689-70e8d0287ba57f54a217909786668257-1024-1024.webp' },
];
let CLIENTES = ['cliente-jeans.jpg', 'cliente-blazer.jpg'];
const MOTORES = { nanobanana, fashn };

const args = process.argv.slice(2);
const opcao = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const rodar = args.includes('--rodar');
if (opcao('--clientes')) CLIENTES = opcao('--clientes').split(','); // fotos em test/fotos/
const so = opcao('--so')?.split(',').map(Number);
const quais = (opcao('--motores') || 'nanobanana,fashn').split(',');
const pecas = PECAS.map((p, i) => ({ ...p, n: i + 1 })).filter((p) => !so || so.includes(p.n));
const SAIDA = path.resolve('test/resultados/bateria');
fs.mkdirSync(SAIDA, { recursive: true });

async function subir(motor) {
  const s = criarApp({ motor, motorReserva: null }).listen(0); // sem reserva: cada prova é só do motor testado
  await new Promise((r) => s.once('listening', r));
  return { s, base: `http://127.0.0.1:${s.address().port}` };
}
let visitante = 0;
async function provar(base, peca, cliente) {
  const form = new FormData();
  form.append('roupaUrl', peca.url); form.append('tipo', peca.tipo); form.append('nome', peca.nome);
  if (peca.recorte) form.append('recorte', peca.recorte);
  form.append('foto', new Blob([fs.readFileSync(path.resolve('test/fotos', cliente))], { type: 'image/jpeg' }), cliente);
  const r = await fetch(`${base}/api/provar`, { method: 'POST', body: form, headers: { 'X-Visitante': `bateria${++visitante}` } });
  return { status: r.status, motor: r.headers.get('x-motor'), corpo: Buffer.from(await r.arrayBuffer()) };
}
const quadro = (buf, w, h) => sharp(buf).resize(w, h, { fit: 'contain', background: '#fff' }).jpeg().toBuffer();
async function texto(t, w, h = 40) {
  const esc = t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return sharp(Buffer.from(`<svg width="${w}" height="${h}"><rect width="100%" height="100%" fill="#fff"/><text x="6" y="26" font-family="Arial" font-size="18">${esc}</text></svg>`)).png().toBuffer();
}
async function folha(linhas, colunas, arquivo) {
  const W = 300, H = 420, T = 40;
  const partes = [];
  for (const [j, c] of colunas.entries()) partes.push({ input: await texto(c, W), left: j * W, top: 0 });
  for (const [i, l] of linhas.entries()) {
    for (const [j, c] of l.celulas.entries()) if (c) partes.push({ input: await quadro(c, W, H), left: j * W, top: T + i * (H + T) });
    partes.push({ input: await texto(l.rotulo, W * colunas.length), left: 0, top: T + i * (H + T) + H });
  }
  await sharp({ create: { width: W * colunas.length, height: T + linhas.length * (H + T), channels: 3, background: '#fff' } })
    .composite(partes).jpeg({ quality: 85 }).toFile(path.join(SAIDA, arquivo));
  console.log('folha:', path.join(SAIDA, arquivo));
}

if (!rodar) {
  // Prévia: motores falsos que só guardam a imagem que receberiam (com as marcas do motor real).
  const recebido = {};
  const falso = (k) => ({ nome: MOTORES[k].nome, provedor: 'prévia',
    provar: async (foto, roupa, op) => { recebido[k] = { roupa: Buffer.from(roupa), foto: Buffer.from(foto), op }; return sharp(foto).jpeg().toBuffer(); } });
  const linhas = [];
  for (const p of pecas) {
    const loja = Buffer.from(await (await fetch(p.url)).arrayBuffer());
    const cel = [loja];
    for (const k of quais) {
      const app = await subir(falso(k));
      const r = await provar(app.base, p, CLIENTES[0]);
      app.s.close();
      cel.push(r.status === 200 ? recebido[k].roupa : null);
      if (r.status !== 200) console.log(`  ${p.n} ${k}: erro ${r.status} ${r.corpo.toString().slice(0, 120)}`);
    }
    linhas.push({ rotulo: `${p.n}. ${p.nome.slice(0, 50)} (${p.tipo})`, celulas: cel });
  }
  await folha(linhas, ['Foto na loja', ...quais.map((k) => `${MOTORES[k].nome.split(' ')[0]} recebe`)], 'folha-previa.jpg');
  // Fotos das clientes como chegam ao motor (validadas, sem metadados, reduzidas).
  const fotos = [];
  for (const c of CLIENTES) {
    const app = await subir(falso('nanobanana'));
    await provar(app.base, pecas[0], c); app.s.close();
    fotos.push(recebido.nanobanana.foto);
  }
  await folha([{ rotulo: CLIENTES.join('   |   '), celulas: fotos }], CLIENTES, 'folha-clientes.jpg');
  console.log(`\nprovas se rodar: ${pecas.length * CLIENTES.length * quais.length} (${pecas.length} peças x ${CLIENTES.length} fotos x ${quais.length} motores)`);
} else {
  if (!process.env.FAL_KEY) { console.error('FAL_KEY ausente no .env'); process.exit(1); }
  const linhas = [];
  for (const p of pecas) {
    const loja = Buffer.from(await (await fetch(p.url)).arrayBuffer());
    for (const c of CLIENTES) {
      const cel = [loja];
      for (const k of quais) {
        const app = await subir(MOTORES[k]);
        const t0 = Date.now();
        const r = await provar(app.base, p, c);
        app.s.close();
        const arq = `p${p.n}-${path.parse(c).name}-${k}${process.env.ROTULO ? '-' + process.env.ROTULO : ''}.jpg`; // ROTULO=x não sobrescreve outra rodada
        if (r.status === 200) fs.writeFileSync(path.join(SAIDA, arq), r.corpo);
        console.log(`${p.n} ${c} ${k}: ${r.status} ${Math.round((Date.now() - t0) / 1000)}s${r.status === 200 ? ' ' + arq : ' ' + r.corpo.toString().slice(0, 120)}`);
        cel.push(r.status === 200 ? r.corpo : null);
      }
      linhas.push({ rotulo: `${p.n}. ${p.nome.slice(0, 34)} | ${path.parse(c).name}`, celulas: cel });
    }
  }
  await folha(linhas, ['Foto na loja', ...quais.map((k) => MOTORES[k].nome)], 'folha-provas.jpg');
}
