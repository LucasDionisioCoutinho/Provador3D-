// Testes da API com um motor falso: validam as regras sem gastar cota de IA.
// Rode com: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { criarApp } from '../src/app.js';
import { ErroMotor } from '../motores/erros.js';
import { abrirBanco } from '../src/lojas.js';

process.env.BANCO = ':memory:'; // testes nunca tocam o banco de verdade

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const servidores = [];
const logs = [];
const logOriginal = console.log;
before(() => { console.log = (...a) => { logs.push(a.join(' ')); }; });
after(() => { console.log = logOriginal; servidores.forEach((s) => s.close()); });

async function subir(motor, opcoes = {}) {
  const app = criarApp({ motor: { nome: 'falso', provedor: 'teste', ...motor }, ...opcoes });
  const s = app.listen(0);
  servidores.push(s);
  await new Promise((r) => s.once('listening', r));
  return `http://127.0.0.1:${s.address().port}`;
}

const fotoBoa = () => sharp({ create: { width: 600, height: 800, channels: 3, background: { r: 150, g: 140, b: 130 } } }).jpeg().toBuffer();
const motorOk = { provar: async (p) => sharp(p).jpeg().toBuffer() };
let visitante = 0;

async function enviar(base, { foto, roupa = 'camiseta-lisa', tipo = 'image/jpeg', nome = 'foto.jpg', id } = {}) {
  const form = new FormData();
  form.append('roupa', roupa);
  if (foto) form.append('foto', new Blob([foto], { type: tipo }), nome);
  const r = await fetch(`${base}/api/provar`, { method: 'POST', body: form, headers: { 'X-Visitante': id || `v${++visitante}` } });
  const tipoResp = r.headers.get('content-type') || '';
  return { status: r.status, headers: r.headers, corpo: tipoResp.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
}

test('foto boa: devolve JPEG e cabeçalhos', async () => {
  const base = await subir(motorOk);
  const r = await enviar(base, { foto: await fotoBoa() });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'image/jpeg');
  assert.equal(r.headers.get('x-provas-restantes'), '4');
  assert.equal((await sharp(r.corpo).metadata()).format, 'jpeg');
});

test('formato errado: GIF, texto com extensão .jpg e WebP são recusados (415)', async () => {
  const base = await subir(motorOk);
  const gif = await sharp({ create: { width: 600, height: 800, channels: 3, background: '#888' } }).gif().toBuffer();
  const webp = await sharp({ create: { width: 600, height: 800, channels: 3, background: '#888' } }).webp().toBuffer();
  for (const [foto, tipo, nome] of [[gif, 'image/gif', 'a.gif'], [Buffer.from('não sou imagem'), 'image/jpeg', 'falsa.jpg'], [webp, 'image/webp', 'a.webp']]) {
    const r = await enviar(base, { foto, tipo, nome });
    assert.equal(r.status, 415, nome);
    assert.equal(r.corpo.erro, 'formato');
    assert.match(r.corpo.mensagem, /JPG ou PNG/);
  }
});

test('foto grande demais (6 MB) é recusada (413)', async () => {
  const base = await subir(motorOk);
  const grande = Buffer.concat([await fotoBoa(), Buffer.alloc(6 * 1024 * 1024)]);
  const r = await enviar(base, { foto: grande });
  assert.equal(r.status, 413);
  assert.match(r.corpo.mensagem, /5 MB/);
});

test('foto escura, estourada ou pequena: erro claro (422)', async () => {
  const base = await subir(motorOk);
  const casos = [
    [{ r: 20, g: 20, b: 25 }, 600, /escura/],
    [{ r: 250, g: 250, b: 250 }, 600, /clara demais/],
    [{ r: 150, g: 140, b: 130 }, 200, /resolução baixa/],
  ];
  for (const [cor, lado, msg] of casos) {
    const foto = await sharp({ create: { width: lado, height: lado, channels: 3, background: cor } }).png().toBuffer();
    const r = await enviar(base, { foto, tipo: 'image/png', nome: 'a.png' });
    assert.equal(r.status, 422);
    assert.match(r.corpo.mensagem, msg);
  }
});

test('sem foto ou peça inexistente: 400', async () => {
  const base = await subir(motorOk);
  assert.equal((await enviar(base, {})).status, 400);
  assert.equal((await enviar(base, { foto: await fotoBoa(), roupa: '../../etc/passwd' })).status, 400);
});

test('limite: 5 provas por visitante por dia, a 6ª recebe 429', async () => {
  const base = await subir(motorOk);
  const foto = await fotoBoa();
  const status = [];
  for (let i = 0; i < 6; i++) status.push((await enviar(base, { foto, id: 'mesma-cliente' })).status);
  assert.deepEqual(status, [200, 200, 200, 200, 200, 429]);
  const r = await enviar(base, { foto, id: 'mesma-cliente' });
  assert.match(r.corpo.mensagem, /Volte amanhã/);
  // erro de foto não gasta prova
  const outra = await enviar(base, { foto: Buffer.from('x'), id: 'outra' });
  assert.equal(outra.status, 415);
  assert.equal((await enviar(base, { foto, id: 'outra' })).headers.get('x-provas-restantes'), '4');
});

test('motor lotado: mensagem amigável (503) e a prova é devolvida', async () => {
  const base = await subir({ provar: async () => { throw new ErroMotor('lotado', 'O provador gratuito está lotado agora. Tente de novo em alguns minutos.', 'ZeroGPU quota'); } });
  const r = await enviar(base, { foto: await fotoBoa(), id: 'c1' });
  assert.equal(r.status, 503);
  assert.match(r.corpo.mensagem, /lotado/);
  assert.equal(r.headers.get('x-provas-restantes'), '5');
});

test('timeout: motor que demora mais que o limite recebe 504 e é cancelado', async () => {
  let cancelado = false;
  const base = await subir({
    provar: (p, r, { signal }) => new Promise((ok, falha) => {
      const t = setTimeout(() => ok(p), 5000);
      signal.addEventListener('abort', () => { cancelado = true; clearTimeout(t); falha(signal.reason); });
    }),
  }, { timeoutMs: 300 });
  const ini = Date.now();
  const r = await enviar(base, { foto: await fotoBoa() });
  assert.equal(r.status, 504);
  assert.ok(Date.now() - ini < 2000);
  assert.ok(cancelado);
  assert.match(r.corpo.mensagem, /demorou/);
});

test('fila: 1 rodando + 1 esperando; a 3ª prova simultânea recebe 503 na hora', async () => {
  const base = await subir({ provar: async (p) => { await espera(400); return p; } }, { concorrencia: 1, filaMax: 1 });
  const foto = await fotoBoa();
  const rs = await Promise.all([0, 1, 2].map(async (i) => { await espera(i * 60); return enviar(base, { foto }); }));
  assert.deepEqual(rs.map((r) => r.status).sort(), [200, 200, 503]);
  assert.match(rs.find((r) => r.status === 503).corpo.mensagem, /lotado/);
});

test('privacidade: a foto é zerada na memória e nenhum log contém imagem', async () => {
  let recebida;
  const base = await subir({ provar: async (p) => { recebida = p; return sharp(p).jpeg().toBuffer(); } });
  await enviar(base, { foto: await fotoBoa() });
  await espera(50);
  assert.ok(recebida.length > 0);
  assert.ok(recebida.every((b) => b === 0), 'buffer da foto deveria estar zerado');
  const tudo = logs.join('\n');
  assert.doesNotMatch(tudo, /[A-Za-z0-9+/]{200,}/, 'log não pode ter base64');
  assert.doesNotMatch(tudo, /127\.0\.0\.1|::1/, 'log não pode ter IP');
});

test('motor travado que ignora o cancelamento: responde 504 e não prende a fila', async () => {
  let chamadas = 0;
  const motor = { provar: async (p) => { chamadas++; if (chamadas === 1) return new Promise(() => {}); return sharp(p).jpeg().toBuffer(); } };
  const base = await subir(motor, { timeoutMs: 300, concorrencia: 1 });
  const r1 = await enviar(base, { foto: await fotoBoa() });
  assert.equal(r1.status, 504);
  const r2 = await enviar(base, { foto: await fotoBoa() });
  assert.equal(r2.status, 200);
});

test('peça da loja por URL: só aceita HTTPS do CDN da Nuvemshop e um tipo válido', async () => {
  const base = await subir(motorOk);
  const casos = [
    ['https://evil.example.com/a.webp', 'upper'],
    ['http://dcdn-us.mitiendanube.com/stores/1/a.webp', 'upper'], // sem HTTPS
    ['https://mitiendanube.com.evil.io/a.webp', 'upper'], // domínio parecido
    ['https://127.0.0.1/a.webp', 'upper'],
    ['https://dcdn-us.mitiendanube.com/stores/1/a.webp', 'sapato'], // tipo inválido
  ];
  for (const [url, tipo] of casos) {
    const form = new FormData();
    form.append('roupaUrl', url); form.append('tipo', tipo);
    form.append('foto', new Blob([await fotoBoa()], { type: 'image/jpeg' }), 'f.jpg');
    const r = await fetch(`${base}/api/provar`, { method: 'POST', body: form, headers: { 'X-Visitante': `u${++visitante}` } });
    assert.equal(r.status, 400, url);
    assert.equal(r.headers.get('x-provas-restantes'), '5', 'recusa não gasta prova');
  }
});

test('peça da loja por URL: baixa a foto do CDN (WebP) e manda ao motor com o tipo certo', async () => {
  const fetchOriginal = globalThis.fetch;
  const webp = await sharp({ create: { width: 500, height: 600, channels: 3, background: '#111' } }).webp().toBuffer();
  globalThis.fetch = (url, op) => String(url).startsWith('https://dcdn-us.mitiendanube.com/')
    ? Promise.resolve(new Response(webp, { headers: { 'content-type': 'image/webp' } }))
    : fetchOriginal(url, op);
  try {
    let recebido;
    const base = await subir({ provar: async (p, roupa, op) => { recebido = { formato: (await sharp(roupa).metadata()).format, tipo: op.tipo, fotoPeca: op.fotoPeca }; return sharp(p).jpeg().toBuffer(); } });
    const form = new FormData();
    form.append('roupaUrl', 'https://dcdn-us.mitiendanube.com/stores/004/435/066/products/teste-1024-1024.webp');
    form.append('tipo', 'lower');
    form.append('foto', new Blob([await fotoBoa()], { type: 'image/jpeg' }), 'f.jpg');
    const r = await fetchOriginal(`${base}/api/provar`, { method: 'POST', body: form, headers: { 'X-Visitante': `u${++visitante}` } });
    assert.equal(r.status, 200);
    assert.deepEqual(recebido, { formato: 'jpeg', tipo: 'lower', fotoPeca: 'auto' });
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});

test('peça larga: classificação pelo tipo e pelo nome', async () => {
  const { pecaLarga } = await import('../src/pecaLarga.js');
  for (const nome of ['Calça Pantalona Linho', 'Vestido Midi Floral', 'Saia Longa Plissada', 'Calça Wide Leg', 'Camiseta Oversized'])
    assert.equal(pecaLarga(nome, 'lower'), true, nome);
  for (const nome of ['Camiseta Corinthians Retrô', 'Bermuda Cargo Preta', 'Legging Fitness', 'Calça Jogger', 'Regata Canelada'])
    assert.equal(pecaLarga(nome, 'upper'), false, nome);
  assert.equal(pecaLarga('Peça sem pista no nome', 'overall'), true, 'tipo overall é sempre larga');
});

// Peça da loja por URL com o fetch do CDN simulado (cada teste usa uma URL própria por causa do cache).
async function provarDaLoja(base, { url, tipo, nome, recorte }) {
  const form = new FormData();
  form.append('roupaUrl', url); form.append('tipo', tipo); form.append('nome', nome);
  if (recorte) form.append('recorte', recorte);
  form.append('foto', new Blob([await fotoBoa()], { type: 'image/jpeg' }), 'f.jpg');
  const r = await fetch(`${base}/api/provar`, { method: 'POST', body: form, headers: { 'X-Visitante': `u${++visitante}` } });
  return { status: r.status, headers: r.headers, corpo: (r.headers.get('content-type') || '').includes('json') ? await r.json() : null };
}
async function comCdnFalso(fn) {
  const fetchOriginal = globalThis.fetch;
  const peca = await sharp({ create: { width: 500, height: 1000, channels: 3, background: '#335533' } }).webp().toBuffer();
  globalThis.fetch = (url, op) => String(url).startsWith('https://dcdn-us.mitiendanube.com/')
    ? Promise.resolve(new Response(peca, { headers: { 'content-type': 'image/webp' } }))
    : fetchOriginal(url, op);
  try { return await fn(); } finally { globalThis.fetch = fetchOriginal; }
}

test('peça larga vai para o motor de peças largas, com a foto da peça recortada e o nome', async () => {
  await comCdnFalso(async () => {
    const chamadas = [];
    const registra = (qual) => ({
      nome: qual, provedor: 'teste',
      provar: async (p, roupa, op) => { const m = await sharp(roupa).metadata(); chamadas.push({ qual, altura: m.height, nome: op.nome }); return sharp(p).jpeg().toBuffer(); },
    });
    const app = criarApp({ motor: registra('principal'), motorLargas: registra('largas') });
    const s = app.listen(0); servidores.push(s); await new Promise((r) => s.once('listening', r));
    const base = `http://127.0.0.1:${s.address().port}`;

    const larga = await provarDaLoja(base, { url: 'https://dcdn-us.mitiendanube.com/stores/1/pantalona-1024-1024.webp', tipo: 'lower', nome: 'Calça Pantalona Verde', recorte: '0.200,0.900' });
    assert.equal(larga.status, 200);
    assert.equal(larga.headers.get('x-motor'), 'largas');
    assert.deepEqual(chamadas.at(-1), { qual: 'largas', altura: 700, nome: 'Calça Pantalona Verde' }, 'recorta 20% em cima e 10% embaixo de 1000 px');

    const justa = await provarDaLoja(base, { url: 'https://dcdn-us.mitiendanube.com/stores/1/camiseta-1024-1024.webp', tipo: 'upper', nome: 'Camiseta Preta', recorte: '0.200,0.900' });
    assert.equal(justa.status, 200);
    assert.deepEqual(chamadas.at(-1), { qual: 'principal', altura: 1000, nome: 'Camiseta Preta' }, 'peça comum não é recortada');

    const recorteRuim = await provarDaLoja(base, { url: 'https://dcdn-us.mitiendanube.com/stores/1/saia-1024-1024.webp', tipo: 'lower', nome: 'Saia Rodada', recorte: '0.9,0.1' });
    assert.equal(recorteRuim.status, 200);
    assert.equal(chamadas.at(-1).altura, 1000, 'recorte absurdo é ignorado');
  });
});

test('cenário trocado pela IA: tenta de novo; se repetir, recusa sem mostrar e devolve a prova', async () => {
  await comCdnFalso(async () => {
    const outroCenario = () => sharp({ create: { width: 600, height: 800, channels: 3, background: '#f2f2f2' } }).jpeg().toBuffer();
    let tentativas = 0, sementes = [];
    const umaVezErrado = { nome: 'largas', provedor: 'teste', confereFundo: true,
      provar: async (p, roupa, op) => { sementes.push(op.seed); return ++tentativas === 1 ? outroCenario() : sharp(p).jpeg().toBuffer(); } };
    let base = await subir(motorOk, { motorLargas: umaVezErrado });
    const r1 = await provarDaLoja(base, { url: 'https://dcdn-us.mitiendanube.com/stores/1/vestido-a-1024-1024.webp', tipo: 'overall', nome: 'Vestido Longo' });
    assert.equal(r1.status, 200, 'a segunda tentativa manteve o cenário');
    assert.deepEqual(sementes, [42, 7], 'tenta de novo com outra semente');

    const sempreErrado = { nome: 'largas', provedor: 'teste', confereFundo: true, provar: outroCenario };
    base = await subir(motorOk, { motorLargas: sempreErrado });
    const r2 = await provarDaLoja(base, { url: 'https://dcdn-us.mitiendanube.com/stores/1/vestido-b-1024-1024.webp', tipo: 'overall', nome: 'Vestido Longo' });
    assert.equal(r2.status, 502);
    assert.match(r2.corpo.mensagem, /Tente outra foto/);
    assert.equal(r2.headers.get('x-provas-restantes'), '5', 'falha da IA não gasta prova da cliente');
  });
});

test('com o FASHN como motor principal, as peças largas usam o FLUX (como no servidor de verdade)', async () => {
  const { MOTORES } = await import('../motores/index.js');
  const app = criarApp({ motor: MOTORES.fashn });
  const s = app.listen(0); servidores.push(s); await new Promise((r) => s.once('listening', r));
  const saude = await (await fetch(`http://127.0.0.1:${s.address().port}/api/saude`)).json();
  assert.equal(saude.motor, MOTORES.fashn.nome);
  assert.equal(saude.motorLargas, MOTORES.flux.nome);
  assert.match(saude.provedor, /FASHN.*FLUX/, 'o aviso de privacidade cita os dois serviços');
});

// ---------- Várias lojas ----------

async function subirComLojas(lojas, motor = motorOk) {
  const app = criarApp({ motor: { nome: 'falso', provedor: 'teste', ...motor }, lojas, exigirLoja: true });
  const s = app.listen(0); servidores.push(s); await new Promise((r) => s.once('listening', r));
  return `http://127.0.0.1:${s.address().port}`;
}
async function provarNaLoja(base, { loja, origem, id }) {
  const form = new FormData();
  form.append('roupa', 'camiseta-lisa');
  form.append('foto', new Blob([await fotoBoa()], { type: 'image/jpeg' }), 'f.jpg');
  const headers = { 'X-Visitante': id || `l${++visitante}` };
  if (loja) headers['X-Loja'] = loja;
  if (origem) headers.Origin = origem;
  const r = await fetch(`${base}/api/provar`, { method: 'POST', body: form, headers });
  return { status: r.status, corpo: (r.headers.get('content-type') || '').includes('json') ? await r.json() : null };
}

test('lojas: só aceita loja cadastrada e ativa, vinda do próprio domínio (e subdomínios)', async () => {
  const lojas = abrirBanco(':memory:');
  lojas.criar({ id: 'futwear', nome: 'Futwear', dominios: 'https://lojafutwear.com.br/', plano: 'essencial' });
  const base = await subirComLojas(lojas);
  assert.equal((await provarNaLoja(base, { loja: 'futwear', origem: 'https://lojafutwear.com.br' })).status, 200);
  assert.equal((await provarNaLoja(base, { loja: 'futwear', origem: 'https://www.lojafutwear.com.br' })).status, 200, 'www. vale');
  for (const [loja, origem, porque] of [
    [undefined, 'https://lojafutwear.com.br', 'sem código da loja'],
    ['futwear', 'https://outrosite.com.br', 'outro site usando o código'],
    ['futwear', 'https://lojafutwear.com.br.golpe.io', 'domínio parecido'],
    ['futwear', undefined, 'sem Origin (fora do navegador)'],
    ['nao-existe', 'https://lojafutwear.com.br', 'loja inexistente'],
  ]) {
    const r = await provarNaLoja(base, { loja, origem });
    assert.equal(r.status, 403, porque);
    assert.equal(r.corpo.erro, 'loja', porque);
  }
  lojas.atualizar('futwear', { ativa: false });
  assert.equal((await provarNaLoja(base, { loja: 'futwear', origem: 'https://lojafutwear.com.br' })).status, 403, 'desativada');
});

test('lojas: limite do plano no mês; com "extra" continua e cobra a prova a mais', async () => {
  const lojas = abrirBanco(':memory:');
  lojas.criar({ id: 'loja-a', nome: 'Loja A', dominios: 'loja-a.com.br', plano: 'essencial' });
  const agora = new Date();
  for (let i = 0; i < 149; i++) lojas.registrar('loja-a', 'provou', 'Camiseta', agora); // plano Essencial = 150
  const base = await subirComLojas(lojas);
  const origem = 'https://loja-a.com.br';

  let saude = await (await fetch(`${base}/api/loja?loja=loja-a`, { headers: { Origin: origem } })).json();
  assert.deepEqual(saude, { nome: 'Loja A', disponivel: true });
  assert.equal((await provarNaLoja(base, { loja: 'loja-a', origem })).status, 200, 'a 150ª prova passa');
  const cheia = await provarNaLoja(base, { loja: 'loja-a', origem });
  assert.equal(cheia.status, 429);
  assert.equal(cheia.corpo.erro, 'cota_loja');
  saude = await (await fetch(`${base}/api/loja?loja=loja-a`, { headers: { Origin: origem } })).json();
  assert.equal(saude.disponivel, false, 'o widget não mostra o botão');

  lojas.atualizar('loja-a', { extra: true });
  assert.equal((await provarNaLoja(base, { loja: 'loja-a', origem })).status, 200, 'com extra, segue');
  const rel = lojas.relatorio(lojas.buscar('loja-a'));
  assert.equal(rel.provou, 151);
  assert.deepEqual(rel.cobranca, { plano: 199.9, extras: 1, valorExtras: 1.5, total: 201.4 });
});

test('lojas: falha do motor não conta no plano; eventos do widget entram no relatório', async () => {
  const lojas = abrirBanco(':memory:');
  lojas.criar({ id: 'loja-b', nome: 'Loja B', dominios: 'loja-b.com.br', plano: 'profissional' });
  const origem = 'https://loja-b.com.br';
  const base = await subirComLojas(lojas, { provar: async () => { throw new ErroMotor('lotado', 'cheio'); } });
  assert.equal((await provarNaLoja(base, { loja: 'loja-b', origem })).status, 503);

  const evento = (corpo, o = origem) => fetch(`${base}/api/evento`, { method: 'POST', body: JSON.stringify(corpo), headers: { 'Content-Type': 'text/plain', Origin: o } });
  for (const tipo of ['botao', 'botao', 'botao', 'botao', 'abriu', 'comprou_apos_prova']) assert.equal((await evento({ loja: 'loja-b', tipo })).status, 204);
  assert.equal((await evento({ loja: 'loja-b', tipo: 'provou' })).status, 400, 'o navegador não pode inventar provas');
  assert.equal((await evento({ loja: 'loja-b', tipo: 'botao' }, 'https://outro.com')).status, 403, 'outro site não mexe nos números');

  const rel = lojas.relatorio(lojas.buscar('loja-b'));
  assert.equal(rel.provou, 0, 'falha não gasta prova do plano');
  assert.equal(rel.falhou, 1);
  assert.equal(rel.botao, 4);
  assert.equal(rel.abriu, 1);
  assert.equal(rel.taxaAbertura, 25);
  assert.equal(rel.comprou_apos_prova, 1);
});

test('lojas: cadastro recusa código, plano e domínio inválidos', () => {
  const lojas = abrirBanco(':memory:');
  assert.throws(() => lojas.criar({ id: 'Loja Com Espaço', dominios: 'a.com.br', plano: 'essencial' }), /código inválido/);
  assert.throws(() => lojas.criar({ id: 'loja', dominios: 'a.com.br', plano: 'gratis' }), /plano inválido/);
  assert.throws(() => lojas.criar({ id: 'loja', dominios: 'não é domínio', plano: 'essencial' }), /domínio/);
  const l = lojas.criar({ id: 'loja', dominios: 'https://WWW.Loja.com.br/produtos, loja.com.br', plano: 'avancado' });
  assert.deepEqual(l.dominios, ['www.loja.com.br', 'loja.com.br']);
});
