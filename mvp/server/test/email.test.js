// E-mails para lojistas (email.js) com a Resend simulada: nada sai de verdade.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { abrirBanco } from '../src/lojas.js';
import { criarEmail, rotinaEmails, ErroEmail, emailRelatorio } from '../src/email.js';

const DIA = 24 * 3600e3;

function emailFalso({ falha } = {}) {
  const enviados = [];
  return {
    ativo: true,
    enviados,
    async enviar(m) {
      if (falha) throw falha;
      enviados.push(m);
      return `em_${enviados.length}`;
    },
  };
}

function lojaCom(plano = 'teste', { email = 'dona@loja.com.br', id = 'loja-e' } = {}) {
  const lojas = abrirBanco(':memory:');
  const loja = lojas.criar({ id, nome: 'Loja <E>', dominios: 'loja.com.br', plano });
  if (email) lojas.salvarContato(id, email, 'nuvemshop');
  return { lojas, loja, criada: new Date(loja.criada_em) };
}

test('boas-vindas: uma vez só, para loja nova com e-mail; nome da loja escapado no HTML', async () => {
  const { lojas, criada } = lojaCom('teste');
  const email = emailFalso();
  const r = await rotinaEmails({ lojas, email, agora: new Date(criada.getTime() + 60e3) });
  assert.deepEqual(r.map((x) => x.tipo), ['boas_vindas']);
  assert.equal(email.enviados[0].para, 'dona@loja.com.br');
  assert.match(email.enviados[0].html, /Loja &lt;E&gt;/);
  assert.doesNotMatch(email.enviados[0].html, /Loja <E>/);
  assert.match(email.enviados[0].html, /assinar\.html\?loja=loja-e/);
  assert.equal(email.enviados[0].chaveUnica, 'loja-e:boas_vindas:');
  assert.deepEqual(await rotinaEmails({ lojas, email, agora: new Date(criada.getTime() + 120e3) }), [], 'não repete');
});

test('boas-vindas: loja cadastrada há mais de 3 dias não recebe', async () => {
  const { lojas, criada } = lojaCom('start');
  const email = emailFalso();
  assert.deepEqual(await rotinaEmails({ lojas, email, agora: new Date(criada.getTime() + 4 * DIA) }), []);
});

test('teste grátis: avisa no último dia e quando acaba, uma vez cada', async () => {
  const { lojas, criada } = lojaCom('teste');
  const email = emailFalso();
  const em = (dias) => rotinaEmails({ lojas, email, agora: new Date(criada.getTime() + dias * DIA) });
  assert.deepEqual((await em(0.01)).map((x) => x.tipo), ['boas_vindas']);
  assert.deepEqual(await em(3), [], 'no meio do teste, nada');
  assert.deepEqual((await em(6)).map((x) => x.tipo), ['teste_acabando']);
  assert.match(email.enviados.at(-1).assunto, /acabando/);
  assert.deepEqual(await em(6.5), [], 'não repete');
  assert.deepEqual((await em(7.2)).map((x) => x.tipo), ['teste_acabou']);
  assert.match(email.enviados.at(-1).html, /saiu do site/);
  assert.deepEqual(await em(8), [], 'não repete');
});

test('teste grátis: avisa quando faltam 5 provas e quando as 30 acabam, antes dos 7 dias', async () => {
  const { lojas, criada } = lojaCom('teste');
  const email = emailFalso();
  const agora = new Date(criada.getTime() + 2 * DIA);
  lojas.registrarEmail('loja-e', 'boas_vindas');
  for (let i = 0; i < 25; i++) lojas.registrar('loja-e', 'provou', 'Vestido', new Date(criada.getTime() + DIA));
  assert.deepEqual((await rotinaEmails({ lojas, email, agora })).map((x) => x.tipo), ['teste_acabando']);
  assert.match(email.enviados[0].html, /25 das 30 provas/);
  for (let i = 0; i < 5; i++) lojas.registrar('loja-e', 'provou', 'Vestido', new Date(criada.getTime() + DIA));
  assert.deepEqual((await rotinaEmails({ lojas, email, agora })).map((x) => x.tipo), ['teste_acabou']);
});

test('relatório: do dia 1 ao 5, do mês anterior, só para loja que teve o botão no ar', async () => {
  const { lojas } = lojaCom('essencial');
  lojas.registrarEmail('loja-e', 'boas_vindas');
  const outra = lojas.criar({ id: 'loja-q', nome: 'Quieta', dominios: 'quieta.com.br', plano: 'start' });
  lojas.salvarContato(outra.id, 'q@quieta.com.br', 'assinatura');
  lojas.registrarEmail('loja-q', 'boas_vindas');
  const noMes = new Date('2027-03-15T15:00:00Z');
  for (let i = 0; i < 40; i++) lojas.registrar('loja-e', 'botao', 'Vestido Floral', noMes);
  for (let i = 0; i < 12; i++) lojas.registrar('loja-e', 'abriu', 'Vestido Floral', noMes);
  for (let i = 0; i < 8; i++) lojas.registrar('loja-e', 'provou', 'Vestido Floral', noMes);
  for (let i = 0; i < 3; i++) lojas.registrar('loja-e', 'provou', 'Calça <Reta>', noMes);
  lojas.registrar('loja-e', 'comprou_apos_prova', 'Vestido Floral', noMes);
  const email = emailFalso();

  assert.deepEqual(await rotinaEmails({ lojas, email, agora: new Date('2027-03-28T15:00:00Z') }), [], 'fora do começo do mês');
  const r = await rotinaEmails({ lojas, email, agora: new Date('2027-04-02T15:00:00Z') });
  assert.deepEqual(r, [{ loja: 'loja-e', tipo: 'relatorio', chave: '2027-03' }], 'loja sem botão no ar não recebe');
  const m = email.enviados[0];
  assert.match(m.assunto, /março de 2027/);
  assert.match(m.html, />40</);
  assert.match(m.html, /Vestido Floral \(8\)/);
  assert.match(m.html, /Calça &lt;Reta&gt; \(3\)/);
  assert.match(m.html, /11 de 200 provas no mês/);
  assert.match(m.texto, /Provas: 11/);
  assert.deepEqual(await rotinaEmails({ lojas, email, agora: new Date('2027-04-03T15:00:00Z') }), [], 'um por mês');
});

test('relatório: na virada do ano, o mês anterior é dezembro (horário de Brasília)', async () => {
  const { lojas } = lojaCom('start');
  lojas.registrarEmail('loja-e', 'boas_vindas');
  lojas.registrar('loja-e', 'botao', 'Blusa', new Date('2027-12-20T15:00:00Z'));
  const email = emailFalso();
  // 01/01 às 01h UTC ainda é 31/12 em Brasília: nada. Às 12h UTC já é 01/01: relatório de dezembro.
  assert.deepEqual(await rotinaEmails({ lojas, email, agora: new Date('2028-01-01T01:00:00Z') }), []);
  const r = await rotinaEmails({ lojas, email, agora: new Date('2028-01-01T12:00:00Z') });
  assert.deepEqual(r.map((x) => x.chave), ['2027-12']);
});

test('sem e-mail, loja desativada ou envio desligado: nada sai', async () => {
  const sem = lojaCom('start', { email: null });
  assert.deepEqual(await rotinaEmails({ lojas: sem.lojas, email: emailFalso(), agora: new Date(sem.criada.getTime() + 60e3) }), []);
  const off = lojaCom('start');
  off.lojas.atualizar('loja-e', { ativa: false });
  assert.deepEqual(await rotinaEmails({ lojas: off.lojas, email: emailFalso(), agora: new Date(off.criada.getTime() + 60e3) }), []);
  const desligado = lojaCom('start');
  assert.deepEqual(await rotinaEmails({ lojas: desligado.lojas, email: { ativo: false }, agora: new Date() }), []);
});

test('falha: endereço recusado (4xx) não é tentado de novo; erro temporário (5xx, 429) é', async () => {
  const a = lojaCom('start');
  const agora = new Date(a.criada.getTime() + 60e3);
  assert.deepEqual(await rotinaEmails({ lojas: a.lojas, email: emailFalso({ falha: new ErroEmail(422, 'invalid to') }), agora }), []);
  assert.equal(a.lojas.emailEnviado('loja-e', 'boas_vindas'), true, 'marcado como erro');
  const b = lojaCom('start');
  const agoraB = new Date(b.criada.getTime() + 60e3);
  await rotinaEmails({ lojas: b.lojas, email: emailFalso({ falha: new ErroEmail(503, 'fora do ar') }), agora: agoraB });
  assert.equal(b.lojas.emailEnviado('loja-e', 'boas_vindas'), false, 'tenta de novo depois');
  const email = emailFalso();
  assert.deepEqual((await rotinaEmails({ lojas: b.lojas, email, agora: agoraB })).map((x) => x.tipo), ['boas_vindas']);
});

test('contato: e-mail inválido é ignorado; assinatura vale mais que o cadastro, que vale mais que a Nuvemshop', () => {
  const { lojas } = lojaCom('start', { email: null });
  assert.equal(lojas.salvarContato('loja-e', 'nao-e-email', 'nuvemshop'), null);
  assert.equal(lojas.salvarContato('outra', 'a@b.com.br', 'nuvemshop'), null, 'loja que não existe');
  lojas.salvarContato('loja-e', 'NS@Loja.com.br ', 'nuvemshop');
  assert.equal(lojas.contato('loja-e').email, 'ns@loja.com.br');
  lojas.salvarContato('loja-e', 'pagou@loja.com.br', 'assinatura');
  lojas.salvarContato('loja-e', 'ns2@loja.com.br', 'nuvemshop');
  lojas.salvarContato('loja-e', 'lista@loja.com.br', 'cadastro');
  assert.equal(lojas.contato('loja-e').email, 'pagou@loja.com.br');
  lojas.sincronizar([{ id: 'loja-f', nome: 'F', dominios: 'f.com.br', plano: 'start', email: 'f@f.com.br' }]);
  assert.equal(lojas.contato('loja-f').email, 'f@f.com.br', 'campo email da variável LOJAS');
  lojas.apagar('loja-f');
  assert.equal(lojas.contato('loja-f'), null, 'apagar a loja apaga o contato');
});

test('Resend: manda remetente, resposta, chave de idempotência; erro vira ErroEmail com o status', async () => {
  const pedidos = [];
  const http = async (url, op) => {
    pedidos.push({ url, op, corpo: JSON.parse(op.body) });
    return pedidos.length === 1 ? new Response(JSON.stringify({ id: 'abc' }), { status: 200 }) : new Response(JSON.stringify({ message: 'Invalid `to` field' }), { status: 422 });
  };
  const email = criarEmail({ chave: 're_teste', http });
  assert.equal(email.ativo, true);
  assert.equal(await email.enviar({ para: 'a@b.com.br', assunto: 'Oi', html: '<p>oi</p>', texto: 'oi', chaveUnica: 'k1' }), 'abc');
  assert.equal(pedidos[0].url, 'https://api.resend.com/emails');
  assert.equal(pedidos[0].op.headers.Authorization, 'Bearer re_teste');
  assert.equal(pedidos[0].op.headers['Idempotency-Key'], 'k1');
  assert.deepEqual(pedidos[0].corpo, { from: 'Vestiia <contato@vestiia.com.br>', to: ['a@b.com.br'], reply_to: 'contato@vestiia.com.br', subject: 'Oi', html: '<p>oi</p>', text: 'oi' });
  await assert.rejects(email.enviar({ para: 'x', assunto: 'a', html: 'b', texto: 'c' }), (e) => e instanceof ErroEmail && e.status === 422);
  assert.equal(criarEmail({ chave: '' }).ativo, false, 'sem chave, desligado');
});

test('relatório de loja em teste não fala em "provas no mês" do plano', () => {
  const { html } = emailRelatorio({ id: 'x', nome: 'X', plano: 'teste' }, { mes: '2027-03', plano: 'Teste grátis', limite: 30, botao: 5, abriu: 1, provou: 1, comprou_apos_prova: 0, taxaAbertura: 20, taxaCompraAposProva: 0, pecas: [] });
  assert.doesNotMatch(html, /provas no mês/);
});

test('avisos para o dono: por e-mail no contato@ (ou AVISO_EMAIL); "off" desliga; sem chave, só log', async () => {
  const { enviarAviso } = await import('../src/avisos.js');
  const email = emailFalso();
  enviarAviso('Loja <X> criou a conta pelo site.', 'Nova loja pelo site', { email });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(email.enviados.length, 1);
  assert.equal(email.enviados[0].para, 'contato@vestiia.com.br');
  assert.equal(email.enviados[0].assunto, 'Aviso Vestiia: Nova loja pelo site');
  assert.match(email.enviados[0].html, /Loja &lt;X&gt;/);
  process.env.AVISO_EMAIL = 'off';
  try { enviarAviso('nada', 'x', { email }); } finally { delete process.env.AVISO_EMAIL; }
  assert.equal(email.enviados.length, 1);
  enviarAviso('nada', 'x', { email: { ativo: false, enviar: () => assert.fail('não devia enviar') } });
});
