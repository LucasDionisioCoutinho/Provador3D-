// Cobrança pelo Asaas com um Asaas falso: nada sai deste computador.
// Rode com: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { criarApp } from '../src/app.js';
import { abrirBanco } from '../src/lojas.js';
import { documentoValido, somarMes, tokenValido, tratarAviso, cobrarExtras, ErroAsaas } from '../src/asaas.js';

const TOKEN = 'token-de-teste-com-mais-de-32-caracteres-123';
const servidores = [];
const logOriginal = console.log;
before(() => { console.log = () => {}; process.env.ASAAS_WEBHOOK_TOKEN = TOKEN; });
after(() => { console.log = logOriginal; servidores.forEach((s) => s.close()); delete process.env.ASAAS_WEBHOOK_TOKEN; });

/** Asaas de mentira: guarda as chamadas e responde como o de verdade. */
function asaasFalso() {
  const chamadas = [];
  const pagamentos = new Map();
  let n = 0;
  return {
    ativo: true, chamadas, pagamentos,
    async chamar(caminho, { metodo = 'GET', corpo } = {}) {
      chamadas.push({ metodo, caminho, corpo });
      if (metodo === 'POST' && caminho === '/customers') return { id: `cus_${++n}` };
      if (metodo === 'POST' && caminho === '/subscriptions') return { id: `sub_${++n}` };
      if (metodo === 'DELETE') return { deleted: true };
      if (/^\/subscriptions\/.+\/payments$/.test(caminho)) return { data: [{ id: 'pay_1', invoiceUrl: 'https://www.asaas.com/i/fatura1' }] };
      if (caminho.startsWith('/payments?')) return { data: [] };
      if (metodo === 'POST' && caminho === '/payments') return { id: `pay_extra_${++n}` };
      if (caminho.startsWith('/payments/')) {
        const p = pagamentos.get(decodeURIComponent(caminho.slice(10)));
        if (!p) throw new ErroAsaas(404, 'não encontrado');
        return p;
      }
      throw new Error(`chamada inesperada: ${metodo} ${caminho}`);
    },
  };
}

async function subir(asaas, lojas) {
  const s = criarApp({ motor: { nome: 'falso', provedor: 'teste', provar: async () => Buffer.alloc(0) }, lojas, asaas }).listen(0);
  servidores.push(s);
  await new Promise((r) => s.once('listening', r));
  return `http://127.0.0.1:${s.address().port}`;
}
const post = (base, caminho, corpo, headers = {}) => fetch(base + caminho, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(corpo) });
const pedido = (extra = {}) => ({ plano: 'essencial', forma: 'pix', nome: 'Loja Teste Ltda', documento: '529.982.247-25', email: 'dono@lojateste.com.br', site: 'https://www.lojateste.com.br/produtos', ...extra });

test('CPF e CNPJ: confere os dígitos', () => {
  assert.equal(documentoValido('529.982.247-25'), '52998224725');
  assert.equal(documentoValido('11.222.333/0001-81'), '11222333000181');
  assert.equal(documentoValido('529.982.247-24'), null);
  assert.equal(documentoValido('111.111.111-11'), null);
  assert.equal(documentoValido('123'), null);
});

test('somar um mês respeita o fim do mês', () => {
  assert.equal(somarMes('2026-12-23'), '2027-01-23');
  assert.equal(somarMes('2027-01-31'), '2027-02-28');
  assert.equal(somarMes('2026-11-30'), '2026-12-30');
});

test('token do aviso: só o certo passa', () => {
  assert.equal(tokenValido(TOKEN), true);
  assert.equal(tokenValido('outro'), false);
  assert.equal(tokenValido(''), false);
});

test('assinar: acha a loja pelo site, cria cliente e assinatura Pix e devolve a fatura', async () => {
  const lojas = abrirBanco(':memory:');
  lojas.criar({ id: 'loja-t', nome: 'Loja T', dominios: 'lojateste.com.br', plano: 'teste' });
  const asaas = asaasFalso();
  const base = await subir(asaas, lojas);

  const r = await post(base, '/api/assinar', pedido());
  assert.equal(r.status, 200);
  assert.equal((await r.json()).url, 'https://www.asaas.com/i/fatura1');
  const cliente = asaas.chamadas.find((c) => c.caminho === '/customers').corpo;
  assert.deepEqual(cliente, { name: 'Loja Teste Ltda', cpfCnpj: '52998224725', email: 'dono@lojateste.com.br', externalReference: 'loja-t' });
  const sub = asaas.chamadas.find((c) => c.caminho === '/subscriptions').corpo;
  assert.equal(sub.billingType, 'PIX');
  assert.equal(sub.value, 149.9);
  assert.equal(sub.cycle, 'MONTHLY');
  assert.equal(sub.pixAutomaticAuthorizationMode, 'OPTIONAL');
  // Antes do pagamento, nada muda na loja.
  assert.equal(lojas.buscar('loja-t').plano, 'teste');
  assert.equal(lojas.assinatura('loja-t').situacao, 'aguardando');

  // Tentar de novo (ex.: trocou para cartão) apaga a assinatura não paga e cria outra.
  const r2 = await post(base, '/api/assinar', pedido({ forma: 'cartao', loja: 'loja-t', site: '' }));
  assert.equal(r2.status, 200);
  assert.ok(asaas.chamadas.some((c) => c.metodo === 'DELETE' && c.caminho === '/subscriptions/sub_2'), 'a assinatura não paga (sub_2) foi apagada');
  assert.equal(asaas.chamadas.filter((c) => c.caminho === '/subscriptions').at(-1).corpo.billingType, 'CREDIT_CARD');
  assert.equal(asaas.chamadas.filter((c) => c.caminho === '/subscriptions').at(-1).corpo.pixAutomaticAuthorizationMode, undefined);
});

test('assinar: recusa dado errado, loja desconhecida e loja já em dia', async () => {
  const lojas = abrirBanco(':memory:');
  lojas.criar({ id: 'loja-u', nome: 'Loja U', dominios: 'lojau.com.br', plano: 'teste' });
  const asaas = asaasFalso();
  const base = await subir(asaas, lojas);
  const status = async (corpo) => (await post(base, '/api/assinar', corpo)).status;

  assert.equal(await status(pedido({ plano: 'avancado', site: 'lojau.com.br' })), 400, 'Avançado é sob consulta');
  assert.equal(await status(pedido({ forma: 'boleto', site: 'lojau.com.br' })), 400, 'sem boleto');
  assert.equal(await status(pedido({ documento: '123.456.789-00', site: 'lojau.com.br' })), 400);
  assert.equal(await status(pedido({ email: 'sem-arroba', site: 'lojau.com.br' })), 400);
  assert.equal(await status(pedido({ site: 'outraloja.com.br' })), 404);
  assert.equal(asaas.chamadas.length, 0, 'nada chegou ao Asaas');

  lojas.salvarAssinatura({ loja: 'loja-u', cliente: 'cus_x', assinatura: 'sub_x', plano: 'start', forma: 'pix', situacao: 'em_dia', pago_ate: '2099-01-01' });
  assert.equal(await status(pedido({ site: 'lojau.com.br' })), 409);
});

test('assinar sem chave do Asaas: avisa que não está disponível', async () => {
  const base = await subir({ ativo: false }, abrirBanco(':memory:'));
  assert.equal((await post(base, '/api/assinar', pedido())).status, 503);
});

test('aviso: sem o token certo, 401 e nada muda', async () => {
  const lojas = abrirBanco(':memory:');
  const base = await subir(asaasFalso(), lojas);
  assert.equal((await post(base, '/asaas/aviso', { event: 'PAYMENT_CONFIRMED', payment: { id: 'pay_1' } })).status, 401);
  assert.equal((await post(base, '/asaas/aviso', { event: 'PAYMENT_CONFIRMED', payment: { id: 'pay_1' } }, { 'asaas-access-token': 'errado' })).status, 401);
});

test('aviso de pagamento: confere no Asaas, ativa o plano e cobre um mês; aviso falso não libera', async () => {
  const lojas = abrirBanco(':memory:');
  lojas.criar({ id: 'loja-v', nome: 'Loja V', dominios: 'lojav.com.br', plano: 'teste' });
  lojas.salvarAssinatura({ loja: 'loja-v', cliente: 'cus_v', assinatura: 'sub_v', plano: 'profissional', forma: 'pix', situacao: 'aguardando' });
  const asaas = asaasFalso();
  const base = await subir(asaas, lojas);
  const avisar = (corpo) => post(base, '/asaas/aviso', corpo, { 'asaas-access-token': TOKEN });

  // O aviso diz "pago", mas no Asaas a cobrança está pendente: nada muda.
  asaas.pagamentos.set('pay_v1', { id: 'pay_v1', status: 'PENDING', subscription: 'sub_v', dueDate: '2026-12-23' });
  assert.equal((await avisar({ id: 'evt_1', event: 'PAYMENT_CONFIRMED', payment: { id: 'pay_v1', subscription: 'sub_v' } })).status, 200);
  assert.equal(lojas.buscar('loja-v').plano, 'teste');

  asaas.pagamentos.set('pay_v1', { id: 'pay_v1', status: 'CONFIRMED', subscription: 'sub_v', dueDate: '2026-12-23' });
  assert.equal((await avisar({ id: 'evt_2', event: 'PAYMENT_CONFIRMED', payment: { id: 'pay_v1', subscription: 'sub_v' } })).status, 200);
  // Repetido (o Asaas pode mandar duas vezes) e o RECEIVED depois: mesmo resultado.
  await avisar({ id: 'evt_2', event: 'PAYMENT_CONFIRMED', payment: { id: 'pay_v1', subscription: 'sub_v' } });
  await avisar({ id: 'evt_3', event: 'PAYMENT_RECEIVED', payment: { id: 'pay_v1', subscription: 'sub_v' } });
  assert.equal(lojas.buscar('loja-v').plano, 'profissional');
  assert.equal(lojas.assinatura('loja-v').situacao, 'em_dia');
  assert.equal(lojas.assinatura('loja-v').pago_ate, '2027-01-23');

  // Pagamento que o Asaas não conhece: responde 200 (não adianta repetir) e não muda nada.
  assert.equal((await avisar({ event: 'PAYMENT_CONFIRMED', payment: { id: 'pay_inventado' } })).status, 200);
});

test('atraso e cancelamento: o botão fica até o fim do período pago + carência, depois sai', async () => {
  const lojas = abrirBanco(':memory:');
  const loja = lojas.criar({ id: 'loja-w', nome: 'Loja W', dominios: 'lojaw.com.br', plano: 'start' });
  lojas.salvarAssinatura({ loja: 'loja-w', cliente: 'cus_w', assinatura: 'sub_w', plano: 'start', forma: 'cartao', situacao: 'em_dia', pago_ate: '2027-01-23' });
  const asaas = asaasFalso();

  await tratarAviso({ lojas, asaas }, { event: 'PAYMENT_OVERDUE', payment: { id: 'pay_w2', subscription: 'sub_w' } });
  assert.equal(lojas.assinatura('loja-w').situacao, 'atrasada');
  assert.equal(lojas.uso(loja, new Date('2027-01-25T12:00:00-03:00')).disponivel, true, 'ainda na carência');
  assert.equal(lojas.uso(loja, new Date('2027-01-29T12:00:00-03:00')).disponivel, false, 'carência acabou');

  // Pagou atrasado: volta.
  asaas.pagamentos.set('pay_w2', { id: 'pay_w2', status: 'RECEIVED', subscription: 'sub_w', dueDate: '2027-01-23' });
  await tratarAviso({ lojas, asaas }, { event: 'PAYMENT_RECEIVED', payment: { id: 'pay_w2', subscription: 'sub_w' } });
  assert.equal(lojas.assinatura('loja-w').pago_ate, '2027-02-23');
  assert.equal(lojas.uso(loja, new Date('2027-01-29T12:00:00-03:00')).disponivel, true);

  await tratarAviso({ lojas, asaas }, { event: 'SUBSCRIPTION_DELETED', subscription: { id: 'sub_w' } });
  assert.equal(lojas.assinatura('loja-w').situacao, 'cancelada');
  assert.equal(lojas.uso(loja, new Date('2027-02-20T12:00:00-03:00')).disponivel, true, 'pagou até 23/02');
  assert.equal(lojas.uso(loja, new Date('2027-03-01T12:00:00-03:00')).disponivel, false);
});

test('loja sem assinatura (teste grátis, piloto, combinada à parte) não é afetada', () => {
  const lojas = abrirBanco(':memory:');
  const loja = lojas.criar({ id: 'loja-x', nome: 'Loja X', dominios: 'lojax.com.br', plano: 'piloto' });
  assert.equal(lojas.uso(loja, new Date('2030-01-01')).disponivel, true);
});

test('provas extras: uma cobrança Pix por loja e mês, só para quem tem "extra"', async () => {
  const lojas = abrirBanco(':memory:');
  const loja = lojas.criar({ id: 'loja-y', nome: 'Loja Y', dominios: 'lojay.com.br', plano: 'start', extra: true });
  lojas.criar({ id: 'loja-z', nome: 'Loja Z', dominios: 'lojaz.com.br', plano: 'start' });
  const nov = '2026-11-01T10:00:00.000Z';
  lojas.salvarAssinatura({ loja: 'loja-y', cliente: 'cus_y', assinatura: 'sub_y', plano: 'start', forma: 'pix', situacao: 'em_dia', pago_ate: '2026-12-30', criada_em: nov });
  lojas.salvarAssinatura({ loja: 'loja-z', cliente: 'cus_z', assinatura: 'sub_z', plano: 'start', forma: 'pix', situacao: 'em_dia', pago_ate: '2026-12-30', criada_em: nov });
  for (let i = 0; i < 84; i++) {
    lojas.registrar('loja-y', 'provou', 'vestido', new Date('2026-11-15T12:00:00Z'));
    lojas.registrar('loja-z', 'provou', 'vestido', new Date('2026-11-15T12:00:00Z'));
  }
  const asaas = asaasFalso();
  const agora = new Date('2026-12-02T12:00:00Z');

  const feitas = await cobrarExtras({ lojas, asaas, agora });
  assert.deepEqual(feitas, [{ loja: 'loja-y', mes: '2026-11', valor: 6 }]); // 4 extras x R$ 1,50
  const cobranca = asaas.chamadas.find((c) => c.metodo === 'POST' && c.caminho === '/payments').corpo;
  assert.equal(cobranca.customer, 'cus_y');
  assert.equal(cobranca.billingType, 'PIX');
  assert.equal(cobranca.externalReference, 'extras:loja-y:2026-11');

  // Rodar de novo não cobra outra vez.
  assert.deepEqual(await cobrarExtras({ lojas, asaas, agora }), []);
  assert.equal(asaas.chamadas.filter((c) => c.metodo === 'POST' && c.caminho === '/payments').length, 1);
  assert.equal(lojas.uso(loja, agora).disponivel, true);
});

test('conta sem Pix Automático liberado: tenta de novo com Pix comum; erro da conta não aparece para a loja', async () => {
  const lojas = abrirBanco(':memory:');
  lojas.criar({ id: 'loja-p', nome: 'Loja P', dominios: 'lojap.com.br', plano: 'teste' });
  const asaas = asaasFalso();
  const chamarOriginal = asaas.chamar;
  asaas.chamar = async (caminho, op = {}) => {
    if (caminho === '/subscriptions' && op.corpo?.pixAutomaticAuthorizationMode) {
      asaas.chamadas.push({ metodo: 'POST', caminho, corpo: op.corpo });
      throw new ErroAsaas(400, 'Sua conta não tem permissão para usar este recurso.');
    }
    return chamarOriginal(caminho, op);
  };
  const base = await subir(asaas, lojas);
  const r = await post(base, '/api/assinar', pedido({ site: 'lojap.com.br' }));
  assert.equal(r.status, 200);
  const tentativas = asaas.chamadas.filter((c) => c.caminho === '/subscriptions');
  assert.equal(tentativas.length, 2);
  assert.equal(tentativas[1].corpo.pixAutomaticAuthorizationMode, undefined);
  assert.equal(tentativas[1].corpo.billingType, 'PIX');

  // Cartão com erro de permissão: mensagem geral, sem o texto do Asaas.
  asaas.chamar = async (caminho, op = {}) => {
    if (caminho === '/subscriptions') throw new ErroAsaas(400, 'Sua conta não tem permissão para usar este recurso.');
    return chamarOriginal(caminho, op);
  };
  const r2 = await post(base, '/api/assinar', pedido({ site: 'lojap.com.br', forma: 'cartao' }));
  const corpo = await r2.json();
  assert.equal(r2.status, 502);
  assert.doesNotMatch(corpo.mensagem, /permiss/);
});
