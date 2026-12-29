// Testes da API com um motor falso: validam as regras sem gastar cota de IA.
// Rode com: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { criarApp } from '../src/app.js';
import { ErroMotor } from '../motores/erros.js';
import { abrirBanco, lerLojasConfig } from '../src/lojas.js';
import { LIMITES, LIMITES_DEMO } from '../src/limite.js';
const N = LIMITES.POR_VISITANTE;
LIMITES.POR_IP = 1000; // os testes saem todos do mesmo IP; o teto por IP não pode atrapalhar a conta
import crypto from 'node:crypto';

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
  assert.equal(r.headers.get('x-provas-restantes'), String(N - 1));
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

test('limite: N provas por visitante por dia, a seguinte recebe 429', async () => {
  const base = await subir(motorOk);
  const foto = await fotoBoa();
  const status = [];
  for (let i = 0; i <= N; i++) status.push((await enviar(base, { foto, id: 'mesma-cliente' })).status);
  assert.deepEqual(status, [...Array(N).fill(200), 429]);
  const r = await enviar(base, { foto, id: 'mesma-cliente' });
  assert.match(r.corpo.mensagem, /Volte amanhã/);
  // erro de foto não gasta prova
  const outra = await enviar(base, { foto: Buffer.from('x'), id: 'outra' });
  assert.equal(outra.status, 415);
  assert.equal((await enviar(base, { foto, id: 'outra' })).headers.get('x-provas-restantes'), String(N - 1));
});

test('motor lotado: mensagem amigável (503) e a prova é devolvida', async () => {
  const base = await subir({ provar: async () => { throw new ErroMotor('lotado', 'O provador gratuito está lotado agora. Tente de novo em alguns minutos.', 'ZeroGPU quota'); } });
  const r = await enviar(base, { foto: await fotoBoa(), id: 'c1' });
  assert.equal(r.status, 503);
  assert.match(r.corpo.mensagem, /lotado/);
  assert.equal(r.headers.get('x-provas-restantes'), String(N));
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
    assert.equal(r.headers.get('x-provas-restantes'), String(N), 'recusa não gasta prova');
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

test('foto da peça: em calça e peça inteira corta só os pés da modelo; o nome chega ao motor', async () => {
  await comCdnFalso(async () => {
    const chamadas = [];
    const base = await subir({ provar: async (p, roupa, op) => { chamadas.push({ altura: (await sharp(roupa).metadata()).height, nome: op.nome }); return sharp(p).jpeg().toBuffer(); } });

    const calca = await provarDaLoja(base, { url: 'https://dcdn-us.mitiendanube.com/stores/1/pantalona-1024-1024.webp', tipo: 'lower', nome: 'Calça Pantalona Verde', recorte: '0.200,0.900' });
    assert.equal(calca.status, 200);
    assert.deepEqual(chamadas.at(-1), { altura: 900, nome: 'Calça Pantalona Verde' }, 'tira 10% embaixo de 1000 px; o topo fica inteiro');

    await provarDaLoja(base, { url: 'https://dcdn-us.mitiendanube.com/stores/1/macacao-1024-1024.webp', tipo: 'overall', nome: 'Macacão Tricot', recorte: '0,0.900' });
    assert.equal(chamadas.at(-1).altura, 900, 'peça inteira: também só os pés');

    await provarDaLoja(base, { url: 'https://dcdn-us.mitiendanube.com/stores/1/camiseta-1024-1024.webp', tipo: 'upper', nome: 'Camiseta Preta', recorte: '0.200,0.900' });
    assert.equal(chamadas.at(-1).altura, 1000, 'parte de cima não é recortada');

    const recorteRuim = await provarDaLoja(base, { url: 'https://dcdn-us.mitiendanube.com/stores/1/saia-1024-1024.webp', tipo: 'lower', nome: 'Saia Rodada', recorte: '0.9,0.1' });
    assert.equal(recorteRuim.status, 200);
    assert.equal(chamadas.at(-1).altura, 1000, 'recorte absurdo é ignorado');
  });
});

test('cenário trocado pela IA: tenta de novo; se repetir, recusa sem mostrar e devolve a prova', async () => {
  await comCdnFalso(async () => {
    const outroCenario = () => sharp({ create: { width: 600, height: 800, channels: 3, background: '#f2f2f2' } }).jpeg().toBuffer();
    let tentativas = 0, sementes = [];
    const umaVezErrado = { confereFundo: true,
      provar: async (p, roupa, op) => { sementes.push(op.seed); return ++tentativas === 1 ? outroCenario() : sharp(p).jpeg().toBuffer(); } };
    let base = await subir(umaVezErrado);
    const r1 = await provarDaLoja(base, { url: 'https://dcdn-us.mitiendanube.com/stores/1/vestido-a-1024-1024.webp', tipo: 'overall', nome: 'Vestido Longo' });
    assert.equal(r1.status, 200, 'a segunda tentativa manteve o cenário');
    assert.deepEqual(sementes, [42, 7], 'tenta de novo com outra semente');

    base = await subir({ confereFundo: true, provar: outroCenario });
    const r2 = await provarDaLoja(base, { url: 'https://dcdn-us.mitiendanube.com/stores/1/vestido-b-1024-1024.webp', tipo: 'overall', nome: 'Vestido Longo' });
    assert.equal(r2.status, 502);
    assert.match(r2.corpo.mensagem, /Tente outra foto/);
    assert.equal(r2.headers.get('x-provas-restantes'), String(N), 'falha da IA não gasta prova da cliente');
  });
});

test('motor principal falha: a prova vai para o de reserva, uma vez; sem reserva, erro como antes', async () => {
  const reserva = { nome: 'reserva', provedor: 'Reserva', provar: async (p) => sharp(p).jpeg().toBuffer() };
  const caiu = { provar: async () => { throw new ErroMotor('indisponivel', 'fora do ar', 'HTTP 500'); } };
  let base = await subir(caiu, { motorReserva: reserva });
  const r = await enviar(base, { foto: await fotoBoa() });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('x-motor'), 'reserva');
  assert.ok(logs.some((l) => /falso falhou \(indisponivel/.test(l)), 'registra no log');

  const reservaCaiu = { ...reserva, provar: caiu.provar };
  base = await subir(caiu, { motorReserva: reservaCaiu });
  assert.equal((await enviar(base, { foto: await fotoBoa(), id: 'r2' })).status, 503, 'as duas falharam');

  const config = { provar: async () => { throw new ErroMotor('config', 'sem chave', 'FAL_KEY'); } };
  base = await subir(config, { motorReserva: reserva });
  assert.equal((await enviar(base, { foto: await fotoBoa(), id: 'r3' })).status, 500, 'erro de configuração não troca de motor');
});

test('com o Nano Banana como motor principal, o FASHN fica de reserva (como no servidor de verdade)', async () => {
  const { MOTORES } = await import('../motores/index.js');
  const app = criarApp({ motor: MOTORES.nanobanana });
  const s = app.listen(0); servidores.push(s); await new Promise((r) => s.once('listening', r));
  const saude = await (await fetch(`http://127.0.0.1:${s.address().port}/api/saude`)).json();
  assert.equal(saude.motor, MOTORES.nanobanana.nome);
  assert.equal(saude.reserva, MOTORES.fashn.nome);
  assert.match(saude.provedor, /Google.*FASHN/, 'o aviso de privacidade cita os dois serviços');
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
  form.append('aceite', 'widget-2026-12-19');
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
  for (let i = 0; i < 199; i++) lojas.registrar('loja-a', 'provou', 'Camiseta', agora); // plano Essencial = 200
  const base = await subirComLojas(lojas);
  const origem = 'https://loja-a.com.br';

  let saude = await (await fetch(`${base}/api/loja?loja=loja-a`, { headers: { Origin: origem } })).json();
  assert.deepEqual(saude, { nome: 'Loja A', disponivel: true });
  assert.equal((await provarNaLoja(base, { loja: 'loja-a', origem })).status, 200, 'a 200ª prova passa');
  const cheia = await provarNaLoja(base, { loja: 'loja-a', origem });
  assert.equal(cheia.status, 429);
  assert.equal(cheia.corpo.erro, 'cota_loja');
  saude = await (await fetch(`${base}/api/loja?loja=loja-a`, { headers: { Origin: origem } })).json();
  assert.equal(saude.disponivel, false, 'o widget não mostra o botão');

  lojas.atualizar('loja-a', { extra: true });
  assert.equal((await provarNaLoja(base, { loja: 'loja-a', origem })).status, 200, 'com extra, segue');
  const rel = lojas.relatorio(lojas.buscar('loja-a'));
  assert.equal(rel.provou, 201);
  assert.deepEqual(rel.cobranca, { plano: 149.9, extras: 1, valorExtras: 1.5, total: 151.4 });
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

test('lojas: a variável LOJAS cria as que faltam e atualiza as existentes, a cada início', () => {
  const lojas = abrirBanco(':memory:');
  const config = lerLojasConfig(JSON.stringify([
    { id: 'loja-a', nome: 'Loja A', dominios: 'loja-a.com.br', plano: 'essencial' },
    { id: 'loja-b', dominios: ['lojab.com.br', 'lojab.lojavirtualnuvem.com.br'], plano: 'profissional', extra: true },
    { id: 'loja-c', dominios: 'lojac.com.br', plano: 'essencial', ativa: false },
  ]));
  assert.equal(lojas.sincronizar(config).length, 3);
  assert.deepEqual(lojas.buscar('loja-b').dominios, ['lojab.com.br', 'lojab.lojavirtualnuvem.com.br']);
  assert.equal(lojas.buscar('loja-c').ativa, false);
  lojas.registrar('loja-a', 'provou', 'Camisa');
  lojas.sincronizar([{ id: 'loja-a', dominios: 'loja-a.com.br', plano: 'avancado' }]);
  assert.equal(lojas.buscar('loja-a').plano, 'avancado', 'mudou o plano');
  assert.equal(lojas.buscar('loja-a').nome, 'Loja A', 'campo ausente fica como estava');
  assert.equal(lojas.uso(lojas.buscar('loja-a')).provas, 1, 'a contagem do mês continua');
  assert.deepEqual(lerLojasConfig(''), []);
  assert.throws(() => lerLojasConfig('{loja'), /JSON/);
  assert.throws(() => lerLojasConfig('{"id":"x"}'), /lista/);
  assert.throws(() => lojas.sincronizar([{ id: 'loja-x', dominios: 'x.com.br', plano: 'inexistente' }]), /plano/);
});

test('teste grátis: 30 provas; aviso ao dono com metade usada e no fim, uma vez cada', async () => {
  const lojas = abrirBanco(':memory:');
  lojas.criar({ id: 'loja-t', nome: 'Loja T', dominios: 'loja-t.com.br', plano: 'teste' });
  for (let i = 0; i < 14; i++) lojas.registrar('loja-t', 'provou', 'Camiseta');
  const base = await subirComLojas(lojas);
  const origem = 'https://loja-t.com.br';
  const avisos = () => logs.filter((l) => l.includes('[aviso]') && l.includes('Loja T'));

  assert.equal((await provarNaLoja(base, { loja: 'loja-t', origem })).status, 200);
  assert.equal(avisos().length, 1);
  assert.match(avisos()[0], /15 de 30 provas do teste \(50%\)/);
  assert.equal((await provarNaLoja(base, { loja: 'loja-t', origem })).status, 200);
  assert.equal(avisos().length, 1, 'a 16ª não avisa de novo');

  for (let i = 0; i < 13; i++) lojas.registrar('loja-t', 'provou', 'Camiseta');
  assert.equal((await provarNaLoja(base, { loja: 'loja-t', origem })).status, 200, 'a 30ª passa');
  assert.equal(avisos().length, 2);
  assert.match(avisos()[1], /usou as 30 provas do teste\. O botão saiu do site até a loja assinar/);
  assert.equal((await provarNaLoja(base, { loja: 'loja-t', origem })).status, 429, 'a 31ª não');
});

test('teste grátis: acaba em 7 dias ou 30 provas, o que vier primeiro; não renova no mês seguinte', () => {
  const lojas = abrirBanco(':memory:');
  const l = lojas.criar({ id: 'loja-d', nome: 'D', dominios: 'd.com.br', plano: 'teste' });
  const criada = new Date(l.criada_em);
  const dias = (n) => new Date(criada.getTime() + n * 86400000);
  assert.equal(lojas.uso(l, dias(6.9)).disponivel, true, 'dentro dos 7 dias');
  assert.equal(lojas.uso(l, dias(7.1)).disponivel, false, 'passou dos 7 dias, mesmo sem usar');
  assert.equal(lojas.uso(l, dias(7.1)).restantes, 0);

  // 30 provas antes dos 7 dias: acaba, e o mês seguinte não devolve as provas.
  for (let i = 0; i < 30; i++) lojas.registrar('loja-d', 'provou', 'Camisa', dias(i < 20 ? 0 : 1));
  assert.equal(lojas.uso(l, dias(2)).disponivel, false, '30 provas usadas');
  assert.equal(lojas.uso(l, dias(2)).provas, 30);

  // Com "extra" ligado por engano, o teste não passa do limite.
  const e = lojas.criar({ id: 'loja-e', nome: 'E', dominios: 'e.com.br', plano: 'teste', extra: true });
  for (let i = 0; i < 30; i++) lojas.registrar('loja-e', 'provou', 'Camisa');
  assert.equal(lojas.uso(e).disponivel, false);

  // Assinou: vale o plano pago, contado por mês.
  const p = lojas.atualizar('loja-e', { plano: 'start' });
  assert.equal(lojas.uso(p).disponivel, true);
  assert.equal(lojas.uso(p, dias(40)).disponivel, true, 'plano pago não tem prazo de 7 dias');
});

async function provarNaDemo(base, { roupa = 'demo-camisa-listrada', origem = 'https://vestiia.com.br', id, cf, aceite = 'demo-2026-12-19' } = {}) {
  const form = new FormData();
  form.append('roupa', roupa);
  if (aceite) form.append('aceite', aceite);
  if (cf) form.append('cf', cf);
  form.append('foto', new Blob([await fotoBoa()], { type: 'image/jpeg' }), 'f.jpg');
  const headers = { 'X-Visitante': id || `d${++visitante}` };
  if (origem) headers.Origin = origem;
  const r = await fetch(`${base}/api/demo/provar`, { method: 'POST', body: form, headers });
  return { status: r.status, corpo: (r.headers.get('content-type') || '').includes('json') ? await r.json() : null };
}

test('demo do site: só do site da Vestiia, só peças da demo, 2 por pessoa e teto do dia', async () => {
  const salvo = { ...LIMITES_DEMO };
  Object.assign(LIMITES_DEMO, { POR_IP: 100, TETO_DIA: 3 }); // os testes saem todos do mesmo IP
  try {
    const base = await subirComLojas(abrirBanco(':memory:'));
    assert.equal((await provarNaDemo(base, { origem: 'https://outrosite.com.br' })).status, 403, 'outro site');
    assert.equal((await provarNaDemo(base, { origem: '' })).status, 403, 'fora do navegador');
    assert.equal((await provarNaDemo(base, { roupa: 'camiseta-lisa' })).status, 400, 'peça que não é da demo');
    const catalogo = await (await fetch(`${base}/api/catalogo`)).json();
    assert.ok(!catalogo.some((r) => r.id.startsWith('demo-')), 'peças da demo não aparecem no catálogo das lojas');

    assert.equal((await provarNaDemo(base, { id: 'ana' })).status, 200);
    assert.equal((await provarNaDemo(base, { id: 'ana', origem: 'https://www.vestiia.com.br', roupa: 'demo-vestido-terracota' })).status, 200, 'www. vale');
    const terceira = await provarNaDemo(base, { id: 'ana' });
    assert.equal(terceira.status, 429);
    assert.match(terceira.corpo.mensagem, /2 provas grátis de hoje.*WhatsApp/);

    assert.equal((await provarNaDemo(base, { id: 'bia' })).status, 200, 'a 3ª do dia (teto)');
    const fechada = await provarNaDemo(base, { id: 'bia' });
    assert.equal(fechada.status, 429);
    assert.match(fechada.corpo.mensagem, /fechou por hoje/);
    const info = await (await fetch(`${base}/api/demo`, { headers: { Origin: 'https://vestiia.com.br', 'X-Visitante': 'caio' } })).json();
    assert.deepEqual(info, { restantes: 0, porDia: 2, motivo: 'teto' }, 'quem chega depois já sabe que fechou');
    assert.ok(logs.some((l) => l.includes('[aviso]') && l.includes('teto de hoje')), 'o dono é avisado');
  } finally {
    Object.assign(LIMITES_DEMO, salvo);
  }
});

test('demo do site: com TURNSTILE_SECRET, sem o "não sou um robô" é recusada (sem gastar prova)', async () => {
  process.env.TURNSTILE_SECRET = 'segredo-de-teste';
  try {
    const base = await subirComLojas(abrirBanco(':memory:'));
    const r = await provarNaDemo(base, { id: 'robo', roupa: 'demo-jaqueta-jeans' });
    assert.equal(r.status, 403);
    assert.equal(r.corpo.erro, 'captcha');
  } finally {
    delete process.env.TURNSTILE_SECRET;
  }
});

test('aceite: a demo recusa sem a caixa marcada; cada prova registra data, versão do texto e canal, sem dado da pessoa', async () => {
  const lojas = abrirBanco(':memory:');
  lojas.criar({ id: 'loja-c', nome: 'Loja C', dominios: 'loja-c.com.br', plano: 'essencial' });
  const base = await subirComLojas(lojas);
  for (const aceite of ['', 'versao-inventada']) {
    const r = await provarNaDemo(base, { aceite, id: 'sem-aceite' });
    assert.equal(r.status, 400, `aceite "${aceite}"`);
    assert.equal(r.corpo.erro, 'aceite');
  }
  assert.equal(lojas.aceites().length, 0, 'recusada não registra');

  assert.equal((await provarNaDemo(base, { id: 'com-aceite' })).status, 200);
  assert.equal((await provarNaLoja(base, { loja: 'loja-c', origem: 'https://loja-c.com.br' })).status, 200);
  const registro = lojas.aceites();
  assert.deepEqual(registro.map((a) => [a.canal, a.versao]), [['demo', 'demo-2026-12-19'], ['loja-c', 'widget-2026-12-19']]);
  assert.match(registro[0].quando, /^\d{4}-\d{2}-\d{2}T/);
  assert.deepEqual(Object.keys(registro[0]).sort(), ['canal', 'prova', 'quando', 'versao'], 'nada além disso');
  assert.ok(logs.some((l) => l.includes(`[${registro[0].prova}]`)), 'o id da prova liga o registro ao log');
});

test('produção: o endereço do servidor leva ao site; a lojinha de teste não fica pública; o widget sim', async () => {
  const base = await subirComLojas(abrirBanco(':memory:'));
  const raiz = await fetch(`${base}/`, { redirect: 'manual' });
  assert.equal(raiz.status, 302);
  assert.equal(raiz.headers.get('location'), 'https://vestiia.com.br');
  assert.equal((await fetch(`${base}/index.html`)).status, 404, 'página de teste');
  assert.equal((await fetch(`${base}/assets/x.js`)).status, 404, 'arquivos da página de teste');
  const widget = await fetch(`${base}/widget/provador-widget.js`);
  assert.ok([200, 404].includes(widget.status), 'o widget é servido quando já foi compilado');
  if (widget.status === 200) {
    assert.match(widget.headers.get('content-type'), /javascript/);
    assert.match(widget.headers.get('cache-control'), /max-age=300\b/, 'atualização do widget chega às lojas em minutos');
  }
});

// Nuvemshop falsa: guarda o que o servidor pediu e responde como a de verdade.
function nuvemshopFalsa({ dominios = ['www.lojanova.com.br'], falhar = false } = {}) {
  const pedidos = [];
  const http = async (url, { metodo = 'GET', token, corpo } = {}) => {
    pedidos.push({ url, metodo, token, corpo });
    if (falhar) throw new Error('HTTP 400');
    if (url.endsWith('/apps/authorize/token')) return { access_token: 'tok-123', token_type: 'bearer', scope: 'write_scripts', user_id: '555' };
    if (url.endsWith('/555/store')) return { id: 555, name: { pt: 'Loja Nova' }, email: 'Dona@LojaNova.com.br', domains: dominios, original_domain: 'lojanova.lojavirtualnuvem.com.br' };
    if (url.endsWith('/555/webhooks')) return { id: 1, ...corpo };
    throw new Error('inesperado ' + url);
  };
  return { http, pedidos };
}
async function subirComNuvemshop(lojas, http) {
  const app = criarApp({ motor: { nome: 'falso', provedor: 'teste', ...motorOk }, lojas, exigirLoja: true, httpNuvemshop: http });
  const s = app.listen(0); servidores.push(s); await new Promise((r) => s.once('listening', r));
  return `http://127.0.0.1:${s.address().port}`;
}
function comChavesNuvemshop(fn) {
  return async () => {
    Object.assign(process.env, { NUVEMSHOP_APP_ID: '60194', NUVEMSHOP_CLIENT_SECRET: 'segredo-teste' });
    try { await fn(); } finally { delete process.env.NUVEMSHOP_APP_ID; delete process.env.NUVEMSHOP_CLIENT_SECRET; }
  };
}
const assinar = (corpo) => crypto.createHmac('sha256', 'segredo-teste').update(corpo).digest('hex');
async function avisoNuvemshop(base, rota, dados, assinatura) {
  const corpo = JSON.stringify(dados);
  return fetch(`${base}/nuvemshop/${rota}`, { method: 'POST', body: corpo, headers: { 'Content-Type': 'application/json', 'x-linkedstore-hmac-sha256': assinatura ?? assinar(corpo) } });
}

test('nuvemshop: instalar cadastra a loja no teste grátis, pede o aviso de desinstalação e não guarda a chave', comChavesNuvemshop(async () => {
  const lojas = abrirBanco(':memory:');
  const { http, pedidos } = nuvemshopFalsa();
  const base = await subirComNuvemshop(lojas, http);
  const r = await fetch(`${base}/nuvemshop/instalar?code=abc`, { redirect: 'manual' });
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('location'), 'https://vestiia.com.br/instalado.html?loja=ns-555');
  assert.equal(lojas.contato('ns-555').email, 'dona@lojanova.com.br', 'guarda o e-mail da loja para os avisos');
  assert.deepEqual(pedidos[0].corpo, { client_id: '60194', client_secret: 'segredo-teste', grant_type: 'authorization_code', code: 'abc' });
  assert.equal(pedidos[1].token, 'tok-123');
  assert.deepEqual(pedidos[2].corpo, { event: 'app/uninstalled', url: 'https://api.vestiia.com.br/nuvemshop/aviso' });

  const loja = lojas.buscar('ns-555');
  assert.equal(loja.nome, 'Loja Nova');
  assert.equal(loja.plano, 'teste');
  assert.deepEqual(loja.dominios, ['www.lojanova.com.br', 'lojanova.com.br', 'lojanova.lojavirtualnuvem.com.br']);
  assert.ok(!JSON.stringify(loja).includes('tok-123'), 'a chave da loja não é guardada');
  assert.ok(logs.some((l) => l.includes('[aviso]') && l.includes('Loja Nova instalou')), 'o dono é avisado');

  // o botão funciona no domínio da loja
  const disp = await (await fetch(`${base}/api/loja?loja=ns-555`, { headers: { Origin: 'https://lojanova.com.br' } })).json();
  assert.equal(disp.disponivel, true);
}));

test('nuvemshop: falha na instalação leva à página de erro; sem código também', comChavesNuvemshop(async () => {
  const lojas = abrirBanco(':memory:');
  const base = await subirComNuvemshop(lojas, nuvemshopFalsa({ falhar: true }).http);
  for (const q of ['?code=abc', '']) {
    const r = await fetch(`${base}/nuvemshop/instalar${q}`, { redirect: 'manual' });
    assert.equal(r.headers.get('location'), 'https://vestiia.com.br/instalado.html?erro=1');
  }
  assert.equal(lojas.listar().length, 0);
}));

test('nuvemshop: avisos assinados; desinstalar desativa, reinstalar reativa mantendo o plano; apagar dados remove a loja', comChavesNuvemshop(async () => {
  const lojas = abrirBanco(':memory:');
  const { http } = nuvemshopFalsa();
  const base = await subirComNuvemshop(lojas, http);
  await fetch(`${base}/nuvemshop/instalar?code=abc`, { redirect: 'manual' });
  lojas.atualizar('ns-555', { plano: 'essencial' });
  lojas.registrar('ns-555', 'provou', 'Camiseta');

  assert.equal((await avisoNuvemshop(base, 'aviso', { store_id: 555, event: 'app/uninstalled' }, 'assinatura-falsa')).status, 401, 'sem assinatura certa');
  assert.equal(lojas.buscar('ns-555').ativa, true);
  assert.equal((await avisoNuvemshop(base, 'aviso', { store_id: 555, event: 'app/uninstalled' })).status, 200);
  assert.equal(lojas.buscar('ns-555').ativa, false, 'desinstalou: o botão some');

  await fetch(`${base}/nuvemshop/instalar?code=xyz`, { redirect: 'manual' });
  assert.equal(lojas.buscar('ns-555').ativa, true, 'reinstalou');
  assert.equal(lojas.buscar('ns-555').plano, 'essencial', 'o plano continua');

  assert.equal((await avisoNuvemshop(base, 'privacidade', { store_id: 555, customer: { id: 1 } })).status, 200, 'pedido sobre cliente: nada guardado');
  assert.ok(lojas.buscar('ns-555'));
  assert.equal((await avisoNuvemshop(base, 'privacidade', { store_id: 555 })).status, 200);
  assert.equal(lojas.buscar('ns-555'), undefined, 'store/redact apaga a loja');
  assert.equal(lojas.relatorio({ id: 'ns-555', nome: 'x', plano: 'teste' }).provou, 0, 'e os números dela');
}));

// Turso falso: um SQLite em memória que responde no formato da API HTTP do Turso (/v2/pipeline).
async function tursoFalso({ falhas = 0 } = {}) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  const estado = { pedidos: 0, falhas, token: null };
  const conv = (v) => (v.type === 'null' ? null : v.type === 'integer' ? Number(v.value) : v.value);
  const enc = (v) => (v === null ? { type: 'null' } : typeof v === 'number' ? { type: 'integer', value: String(v) } : { type: 'text', value: String(v) });
  estado.http = async (url, { headers, body }) => {
    estado.pedidos++;
    estado.url = url; estado.token = headers.Authorization;
    if (estado.falhas > 0) { estado.falhas--; return new Response('erro', { status: 500 }); }
    const results = JSON.parse(body).requests.map((r) => {
      if (r.type !== 'execute') return { type: 'ok', response: { type: 'close' } };
      const st = db.prepare(r.stmt.sql);
      const args = r.stmt.args.map(conv);
      if (/^\s*select/i.test(r.stmt.sql)) {
        const linhas = st.all(...args);
        const cols = linhas[0] ? Object.keys(linhas[0]) : [];
        return { type: 'ok', response: { type: 'execute', result: { cols: cols.map((name) => ({ name })), rows: linhas.map((l) => cols.map((c) => enc(l[c]))) } } };
      }
      st.run(...args);
      return { type: 'ok', response: { type: 'execute', result: { cols: [], rows: [] } } };
    });
    return Response.json({ results });
  };
  return estado;
}

test('turso: o que foi gravado volta quando o servidor reinicia (lojas, provas do mês e aceites)', async () => {
  const { criarEspelho } = await import('../src/espelho.js');
  const turso = await tursoFalso();
  const espelho = () => criarEspelho({ url: 'libsql://talyo-teste.turso.io', token: 'tk', http: turso.http, esperar: async () => {} });
  const antes = abrirBanco(':memory:', espelho());
  await antes.carregar(); // cria as tabelas no Turso
  antes.criar({ id: 'ns-123', nome: 'Loja NS', dominios: 'lojans.com.br', plano: 'teste' });
  antes.registrar('ns-123', 'provou', 'Vestido');
  antes.registrar('ns-123', 'provou', 'Vestido');
  antes.registrarAceite('ns-123', 'widget-2026-12-19', 'abc123');
  antes.atualizar('ns-123', { plano: 'essencial' });
  await antes.esvaziar();
  assert.equal(turso.url, 'https://talyo-teste.turso.io/v2/pipeline');
  assert.equal(turso.token, 'Bearer tk');

  // "Reinício": banco local novo e vazio, carregado do Turso.
  const depois = abrirBanco(':memory:', espelho());
  const n = await depois.carregar();
  assert.deepEqual(n, { lojas: 1, eventos: 1, aceites: 1, assinaturas: 0, extras_cobrados: 0, ajustes: 0, contatos: 0, emails: 0, cadastros: 0 });
  const loja = depois.buscar('ns-123');
  assert.equal(loja.plano, 'essencial', 'mudança de plano guardada');
  assert.equal(depois.uso(loja).provas, 2, 'provas do mês continuam contadas');
  assert.equal(depois.aceites().length, 1);

  depois.apagar('ns-123');
  await depois.esvaziar();
  const terceiro = abrirBanco(':memory:', espelho());
  assert.deepEqual(await terceiro.carregar(), { lojas: 0, eventos: 0, aceites: 1, assinaturas: 0, extras_cobrados: 0, ajustes: 0, contatos: 0, emails: 0, cadastros: 0 }, 'apagar a loja some no Turso; aceite fica');
});

test('turso: falha de rede é tentada de novo, em ordem', async () => {
  const { criarEspelho } = await import('../src/espelho.js');
  const turso = await tursoFalso();
  const lojas = abrirBanco(':memory:', criarEspelho({ url: 'https://x.turso.io', token: 't', http: turso.http, esperar: async () => {} }));
  await lojas.carregar();
  turso.falhas = 2;
  lojas.criar({ id: 'loja-r', nome: 'R', dominios: 'r.com.br', plano: 'teste' });
  lojas.registrar('loja-r', 'provou', 'Camisa');
  await lojas.esvaziar();
  const outra = abrirBanco(':memory:', criarEspelho({ url: 'https://x.turso.io', token: 't', http: turso.http }));
  assert.deepEqual(await outra.carregar(), { lojas: 1, eventos: 1, aceites: 0, assinaturas: 0, extras_cobrados: 0, ajustes: 0, contatos: 0, emails: 0, cadastros: 0 });
});

// ---------- Lojas fora da Nuvemshop ----------

test('fora da Nuvemshop: a foto da peça pode vir do site da loja, de CDN de loja ou dos ajustes; nunca de outro lugar', async () => {
  const { urlPermitida } = await import('../src/roupaExterna.js');
  const extras = ['minhaloja.com.br', 'img.cdnproprio.net'];
  assert.ok(urlPermitida('https://minhaloja.com.br/wp-content/uploads/2026/12/vestido.jpg', extras), 'site da loja');
  assert.ok(urlPermitida('https://www.minhaloja.com.br/cdn/shop/files/x.jpg', extras), 'subdomínio da loja');
  assert.ok(urlPermitida('https://img.cdnproprio.net/a.webp', extras), 'domínio dos ajustes');
  assert.ok(urlPermitida('https://cdn.shopify.com/s/files/1/a.jpg'), 'Shopify');
  assert.ok(urlPermitida('https://lojax.vteximg.com.br/arquivos/ids/1-1200-1200/a.jpg'), 'VTEX');
  assert.ok(urlPermitida('https://images.tcdn.com.br/img/a.jpg'), 'Tray');
  assert.ok(urlPermitida('https://cdn.awsli.com.br/a.jpg'), 'Loja Integrada');
  assert.equal(urlPermitida('https://outraloja.com.br/a.jpg', extras), null, 'site de outra loja');
  assert.equal(urlPermitida('https://minhaloja.com.br.evil.io/a.jpg', extras), null, 'domínio parecido');
  assert.equal(urlPermitida('https://10.0.0.5/a.jpg', ['10.0.0.5']), null, 'IP nunca');
  assert.equal(urlPermitida('https://localhost/a.jpg', ['localhost']), null, 'rede interna nunca');
  assert.equal(urlPermitida('https://minhaloja.com.br:8443/a.jpg', extras), null, 'porta');
});

test('fora da Nuvemshop: prova com a foto do próprio site da loja; outra loja não usa esse domínio', async () => {
  const lojas = abrirBanco(':memory:');
  lojas.criar({ id: 'loja-woo', nome: 'Loja Woo', dominios: 'lojawoo.com.br', plano: 'essencial' });
  lojas.criar({ id: 'loja-out', nome: 'Outra', dominios: 'outra.com.br', plano: 'essencial' });
  const base = await subirComLojas(lojas);
  const fetchOriginal = globalThis.fetch;
  const peca = await sharp({ create: { width: 500, height: 800, channels: 3, background: '#553333' } }).jpeg().toBuffer();
  globalThis.fetch = (url, op) => String(url).startsWith('https://lojawoo.com.br/')
    ? Promise.resolve(new Response(peca, { headers: { 'content-type': 'image/jpeg' } }))
    : fetchOriginal(url, op);
  const provarCom = async (loja, origem) => {
    const form = new FormData();
    form.append('roupaUrl', 'https://lojawoo.com.br/wp-content/uploads/2026/12/vestido-floral.jpg');
    form.append('tipo', 'overall'); form.append('nome', 'Vestido Floral');
    form.append('aceite', 'widget-2026-12-19');
    form.append('foto', new Blob([await fotoBoa()], { type: 'image/jpeg' }), 'f.jpg');
    return (await fetchOriginal(`${base}/api/provar`, { method: 'POST', body: form, headers: { 'X-Visitante': `w${++visitante}`, 'X-Loja': loja, Origin: origem } })).status;
  };
  try {
    assert.equal(await provarCom('loja-woo', 'https://www.lojawoo.com.br'), 200);
    assert.equal(await provarCom('loja-out', 'https://outra.com.br'), 400, 'a foto de outra loja é recusada');
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});

test('ajustes da loja: validados, vindos da variável LOJAS, entregues ao widget sem os domínios de imagem', async () => {
  const lojas = abrirBanco(':memory:');
  lojas.sincronizar([{ id: 'loja-sp', nome: 'Site Próprio', dominios: 'siteproprio.com.br', plano: 'start',
    ajustes: { foto: '.galeria img', comprar: '#comprar', imagens: 'https://img.siteproprio.net/' } }]);
  assert.deepEqual(lojas.ajustes('loja-sp'), { foto: '.galeria img', comprar: '#comprar', imagens: ['img.siteproprio.net'] });
  assert.throws(() => lojas.salvarAjustes('loja-sp', { script: 'alert(1)' }), /campo desconhecido/);
  assert.throws(() => lojas.salvarAjustes('loja-sp', { tipo: 'sapato' }), /tipo/);
  assert.throws(() => lojas.salvarAjustes('loja-sp', { foto: '' }), /seletor/);

  const base = await subirComLojas(lojas);
  const r = await (await fetch(`${base}/api/loja?loja=loja-sp`, { headers: { Origin: 'https://siteproprio.com.br' } })).json();
  assert.deepEqual(r, { nome: 'Site Próprio', disponivel: true, ajustes: { foto: '.galeria img', comprar: '#comprar' } });

  lojas.sincronizar([{ id: 'loja-sp', dominios: 'siteproprio.com.br', plano: 'start', ajustes: {} }]);
  assert.deepEqual(lojas.ajustes('loja-sp'), {}, 'ajustes vazios apagam');
  lojas.salvarAjustes('loja-sp', { foto: 'img' });
  lojas.apagar('loja-sp');
  assert.deepEqual(lojas.ajustes('loja-sp'), {}, 'apagar a loja apaga os ajustes');
});

test('LOJAS no reinício não desfaz a assinatura paga: o plano assinado continua', () => {
  const lojas = abrirBanco(':memory:');
  const lista = [{ id: 'loja-pg', nome: 'Paga', dominios: 'paga.com.br', plano: 'teste' }];
  lojas.sincronizar(lista);
  lojas.salvarAssinatura({ loja: 'loja-pg', cliente: 'cus_1', assinatura: 'sub_1', plano: 'essencial', forma: 'pix', situacao: 'em_dia', pago_ate: '2027-01-27' });
  lojas.atualizar('loja-pg', { plano: 'essencial' });
  lojas.sincronizar(lista); // reinício do servidor
  assert.equal(lojas.buscar('loja-pg').plano, 'essencial');
  lojas.salvarAssinatura({ loja: 'loja-pg', cliente: 'cus_1', assinatura: 'sub_1', plano: 'essencial', forma: 'pix', situacao: 'cancelada', pago_ate: '2027-01-27' });
  lojas.sincronizar(lista);
  assert.equal(lojas.buscar('loja-pg').plano, 'teste', 'cancelada: volta a valer a lista');
});
