// Cadastro pelo site (criar-conta.html) com um "Resend" falso: nenhum e-mail sai deste computador.
// Rode com: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { criarApp } from '../src/app.js';
import { abrirBanco } from '../src/lojas.js';
import { dominioDoSite, codigoParaLoja, emailDescartavel } from '../src/cadastro.js';
import { emailBoasVindas, rotinaEmails } from '../src/email.js';

const servidores = [];
const logOriginal = console.log;
before(() => { console.log = () => {}; });
after(() => { console.log = logOriginal; servidores.forEach((s) => s.close()); });

/** E-mail de mentira: guarda o que seria enviado. */
function emailFalso({ falhar = false } = {}) {
  const enviados = [];
  return {
    ativo: true, enviados,
    async enviar(m) { if (falhar) throw new Error('fora do ar'); enviados.push(m); return `id-${enviados.length}`; },
  };
}

async function subir({ email = emailFalso(), lojas = abrirBanco(':memory:') } = {}) {
  const app = criarApp({ motor: { nome: 'falso', provedor: 'teste', provar: async () => Buffer.alloc(0) }, motorReserva: null, lojas, email, exigirLoja: true });
  const s = app.listen(0);
  servidores.push(s);
  await new Promise((r) => s.once('listening', r));
  return { base: `http://127.0.0.1:${s.address().port}`, email, lojas };
}

const post = async (base, caminho, corpo) => {
  const r = await fetch(`${base}${caminho}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  return { status: r.status, corpo: await r.json() };
};
const tokenDoEmail = (m) => /confirmar=([A-Za-z0-9_-]+)/.exec(m.html)[1];
const dados = (extra = {}) => ({ nome: 'Loja Bela', site: 'https://www.LojaBela.com.br/produtos/vestido', email: 'Dona@LojaBela.com.br', captcha: 'x', ...extra });

test('endereço do site: tira https, www e caminho; recusa plataforma, IP e terminação sozinha', () => {
  assert.equal(dominioDoSite('https://www.LojaBela.com.br/produtos/x'), 'lojabela.com.br');
  assert.equal(dominioDoSite('minhaloja.myshopify.com'), 'minhaloja.myshopify.com');
  assert.equal(dominioDoSite('loja.lojavirtualnuvem.com.br'), 'loja.lojavirtualnuvem.com.br');
  for (const ruim of ['myshopify.com', 'www.myshopify.com', 'lojavirtualnuvem.com.br', 'com.br', 'net.br', '192.168.0.1', 'localhost', 'loja.local', 'vestiia.com.br', '', 'nada', 'instagram.com/minhaloja']) {
    assert.equal(dominioDoSite(ruim), null, ruim);
  }
  assert.equal(emailDescartavel('a@mailinator.com'), true);
  assert.equal(emailDescartavel('a@gmail.com'), false);
});

test('código da loja: vem do site, sem repetir e sem parecer loja da Nuvemshop', () => {
  assert.equal(codigoParaLoja('lojabela.com.br', () => false), 'lojabela-com-br');
  const usados = new Set(['lojabela-com-br', 'lojabela-com-br-2']);
  assert.equal(codigoParaLoja('lojabela.com.br', (x) => usados.has(x)), 'lojabela-com-br-3');
  assert.equal(codigoParaLoja('ns-1.com', () => false), 'v-ns-1-com');
  assert.match(codigoParaLoja('uma-loja-com-um-nome-enorme-demais-mesmo.com.br', () => false), /^[a-z0-9][a-z0-9-]{1,39}$/);
});

test('cadastro: manda o link, nada é criado antes de confirmar; confirmar cria a loja no teste', async () => {
  const { base, email, lojas } = await subir();
  const r = await post(base, '/api/cadastro', dados());
  assert.equal(r.status, 200);
  assert.equal(r.corpo.email, 'dona@lojabela.com.br');
  assert.equal(email.enviados.length, 1);
  assert.equal(email.enviados[0].para, 'dona@lojabela.com.br');
  assert.match(email.enviados[0].html, /criar-conta\.html\?confirmar=/);
  assert.equal(lojas.listar().length, 0, 'sem confirmar, sem loja');

  const token = tokenDoEmail(email.enviados[0]);
  // No banco fica só o resumo do código, nunca o código.
  assert.equal(lojas.cadastro(token), null);

  const c = await post(base, '/api/cadastro/confirmar', { token });
  assert.equal(c.status, 200);
  assert.equal(c.corpo.loja, 'lojabela-com-br');
  const loja = lojas.buscar('lojabela-com-br');
  assert.equal(loja.plano, 'teste');
  assert.deepEqual(loja.dominios, ['lojabela.com.br']);
  assert.equal(loja.nome, 'Loja Bela');
  assert.equal(lojas.contato(loja.id).email, 'dona@lojabela.com.br');

  // Clicar de novo no link leva para a mesma loja, sem criar outra.
  const de_novo = await post(base, '/api/cadastro/confirmar', { token });
  assert.equal(de_novo.status, 200);
  assert.equal(de_novo.corpo.loja, 'lojabela-com-br');
  assert.equal(lojas.listar().length, 1);
});

test('cadastro: o botão funciona no site cadastrado (e no www) e a página vê quando o código entrou no ar', async () => {
  const { base, email } = await subir();
  await post(base, '/api/cadastro', dados());
  const { corpo } = await post(base, '/api/cadastro/confirmar', { token: tokenDoEmail(email.enviados[0]) });

  let s = await (await fetch(`${base}/api/cadastro/situacao?loja=${corpo.loja}`)).json();
  assert.equal(s.instalado, false);
  assert.equal(s.teste.limite, 30);
  assert.equal(s.teste.restantes, 30);
  assert.equal(s.email, undefined, 'a situação não mostra o e-mail');

  const outro = await (await fetch(`${base}/api/loja?loja=${corpo.loja}`, { headers: { Origin: 'https://outrosite.com.br' } })).json();
  assert.equal(outro.disponivel, false, 'em outro site, nada');
  const noSite = await (await fetch(`${base}/api/loja?loja=${corpo.loja}`, { headers: { Origin: 'https://www.lojabela.com.br' } })).json();
  assert.equal(noSite.disponivel, true);

  s = await (await fetch(`${base}/api/cadastro/situacao?loja=${corpo.loja}`)).json();
  assert.equal(s.instalado, true);
  assert.equal((await fetch(`${base}/api/cadastro/situacao?loja=nao-existe`)).status, 404);
});

test('cadastro: um teste por site e por e-mail; e-mail descartável e plataforma recusados', async () => {
  const { base, email, lojas } = await subir();
  lojas.criar({ id: 'ns-555', nome: 'Já instalada', dominios: 'jainstalada.com.br', plano: 'piloto' });
  lojas.salvarContato('ns-555', 'dono@jainstalada.com.br', 'nuvemshop');

  const site = await post(base, '/api/cadastro', dados({ site: 'loja.jainstalada.com.br' }));
  assert.equal(site.status, 409);
  assert.equal(site.corpo.campo, 'site');
  const mail = await post(base, '/api/cadastro', dados({ email: 'DONO@jainstalada.com.br' }));
  assert.equal(mail.status, 409);
  assert.equal(mail.corpo.campo, 'email');
  const desc = await post(base, '/api/cadastro', dados({ email: 'x@yopmail.com' }));
  assert.equal(desc.status, 400);
  const plat = await post(base, '/api/cadastro', dados({ site: 'myshopify.com' }));
  assert.equal(plat.status, 400);
  assert.equal(email.enviados.length, 0);

  // Depois de confirmado, o mesmo site não ganha outro teste.
  await post(base, '/api/cadastro', dados());
  await post(base, '/api/cadastro/confirmar', { token: tokenDoEmail(email.enviados[0]) });
  const de_novo = await post(base, '/api/cadastro', dados({ email: 'outra@gmail.com' }));
  assert.equal(de_novo.status, 409);
});

test('cadastro: link errado, vencido ou de site que outra pessoa confirmou antes', async () => {
  const { base, email, lojas } = await subir();
  assert.equal((await post(base, '/api/cadastro/confirmar', { token: 'curto' })).status, 400);
  assert.equal((await post(base, '/api/cadastro/confirmar', { token: 'a'.repeat(32) })).status, 404);

  // Duas pessoas pedem o mesmo site com e-mails diferentes: vale quem confirmar primeiro.
  await post(base, '/api/cadastro', dados({ email: 'a@gmail.com' }));
  await post(base, '/api/cadastro', dados({ email: 'b@gmail.com' }));
  const [ta, tb] = email.enviados.map(tokenDoEmail);
  // O 2º pedido do mesmo site troca o 1º (só o último link vale).
  assert.equal((await post(base, '/api/cadastro/confirmar', { token: ta })).status, 404);
  assert.equal((await post(base, '/api/cadastro/confirmar', { token: tb })).status, 200);

  // Link de mais de 48 horas.
  const velho = new Date(Date.now() - 49 * 3600e3);
  await post(base, '/api/cadastro', dados({ site: 'outraloja.com.br', email: 'c@gmail.com' }));
  const tc = tokenDoEmail(email.enviados.at(-1));
  const c = lojas.listar().length;
  // Grava o mesmo pedido de novo com a data de 49 horas atrás (troca o pendente do mesmo e-mail).
  lojas.salvarCadastro({ token: crypto.createHash('sha256').update(tc).digest('hex'), nome: 'X', dominio: 'outraloja.com.br', email: 'c@gmail.com' }, velho);
  assert.equal((await post(base, '/api/cadastro/confirmar', { token: tc })).status, 410);
  assert.equal(lojas.listar().length, c);
});

test('cadastro: sem e-mail configurado ou com falha no envio, avisa e não cria nada', async () => {
  const fora = await subir({ email: { ativo: false } });
  assert.equal((await post(fora.base, '/api/cadastro', dados())).status, 503);
  const falha = await subir({ email: emailFalso({ falhar: true }) });
  const r = await post(falha.base, '/api/cadastro', dados());
  assert.equal(r.status, 502);
  assert.equal(falha.lojas.pendenteRecente('dona@lojabela.com.br', 'lojabela.com.br'), null);
});

test('cadastro: limite de pedidos por conexão; clique duplo não manda dois e-mails', async () => {
  const { base, email } = await subir();
  await post(base, '/api/cadastro', dados());
  await post(base, '/api/cadastro', dados());
  assert.equal(email.enviados.length, 1, 'mesmo pedido em menos de 2 minutos: um e-mail só');
  let ultimo;
  for (let i = 0; i < 5; i++) ultimo = await post(base, '/api/cadastro', dados({ site: `loja${i}.com.br`, email: `l${i}@gmail.com` }));
  assert.equal(ultimo.status, 429);
});

test('boas-vindas: loja do site recebe o passo a passo de instalação; da Nuvemshop, não', async () => {
  const lojas = abrirBanco(':memory:');
  const site = lojas.criar({ id: 'lojabela-com-br', nome: 'Loja Bela', dominios: 'lojabela.com.br', plano: 'teste' });
  const ns = lojas.criar({ id: 'ns-9', nome: 'Loja NS', dominios: 'ns.com.br', plano: 'teste' });
  const piloto = lojas.criar({ id: 'ns-10', nome: 'Piloto', dominios: 'piloto.com.br', plano: 'piloto' });
  assert.match(emailBoasVindas(site).html, /instalar\.html\?loja=lojabela-com-br/);
  assert.doesNotMatch(emailBoasVindas(ns).html, /instalar\.html/);
  assert.match(emailBoasVindas(ns).html, /7 dias grátis/);
  assert.doesNotMatch(emailBoasVindas(piloto).html, /grátis|assinar/i, 'piloto não fala de teste nem de assinar');

  // A rotina manda as boas-vindas da loja do site uma vez.
  lojas.salvarContato(site.id, 'dona@lojabela.com.br', 'cadastro');
  const email = emailFalso();
  await rotinaEmails({ lojas, email });
  await rotinaEmails({ lojas, email });
  assert.equal(email.enviados.filter((m) => m.para === 'dona@lojabela.com.br').length, 1);
});
