// Cobrança própria da Vestiia pelo Asaas (asaas.com): Pix (com Pix Automático) ou cartão, sem boleto.
//
// Como funciona:
// 1. A loja escolhe o plano em vestiia.com.br/assinar.html e manda nome, CPF/CNPJ e e-mail.
//    POST /api/assinar cria o cliente e a assinatura mensal no Asaas e devolve o link da 1ª fatura.
// 2. O Asaas avisa os pagamentos em POST /asaas/aviso. Antes de mudar qualquer coisa, o servidor
//    confere o pagamento direto no Asaas (aviso falso não libera plano).
//    Pago: a loja passa para o plano assinado, coberta até um mês depois do vencimento pago.
//    Atrasado ou cancelado: depois do período pago + CARENCIA_DIAS, o botão sai do site (lojas.js).
// 3. Uma vez por mês, as provas extras do mês anterior (lojas com "extra") viram uma cobrança Pix.
//
// Aqui só ficam os códigos do Asaas (cliente e assinatura). Nome, CPF/CNPJ, e-mail e dados de
// pagamento da loja ficam no Asaas; cartão e Pix são digitados na página do Asaas, nunca aqui.
//
// Variáveis: ASAAS_API_KEY (Asaas > Integrações > Chaves de API; secreta), ASAAS_URL (padrão:
// produção; sandbox: https://api-sandbox.asaas.com/v3), ASAAS_WEBHOOK_TOKEN (o "token de
// autenticação" do webhook, 32+ caracteres, inventado por você; secreto) e ASAAS_PIX_AUTOMATICO
// (opcional | obrigatorio | desligado; padrão opcional).
import crypto from 'node:crypto';
import express from 'express';
import { PLANOS } from './planos.js';
import { origemDaLoja } from './lojas.js';
import { enviarAviso } from './avisos.js';
import { ehHumano } from './humano.js';

const AGENTE = 'Vestiia/1.0 (contato@vestiia.com.br)'; // o Asaas exige User-Agent em contas novas
export const PLANOS_ASSINAVEIS = ['start', 'essencial', 'profissional']; // Avançado: sob consulta
const PAGO = ['CONFIRMED', 'RECEIVED', 'RECEIVED_IN_CASH'];

const log = (...a) => console.log(new Date().toISOString(), ...a);
// Datas no horário de Brasília (AAAA-MM-DD e AAAA-MM).
const brasilia = (d) => new Date(d.getTime() - 3 * 3600 * 1000).toISOString();
const diaDe = (d = new Date()) => brasilia(d).slice(0, 10);
const mesDe = (d = new Date()) => brasilia(d).slice(0, 7);
const somarDias = (dia, n) => { const d = new Date(`${dia}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
/** 2026-01-31 + 1 mês = 2026-02-28 (fim do mês quando o dia não existe). */
export function somarMes(dia) {
  const [a, m, d] = dia.split('-').map(Number);
  const fim = new Date(Date.UTC(a, m + 1, 0)).getUTCDate(); // último dia do mês seguinte
  return new Date(Date.UTC(a, m, Math.min(d, fim))).toISOString().slice(0, 10);
}
const mesAnterior = (mes) => { const [a, m] = mes.split('-').map(Number); return new Date(Date.UTC(a, m - 2, 1)).toISOString().slice(0, 7); };

export class ErroAsaas extends Error {
  constructor(status, mensagem) { super(mensagem); this.status = status; }
}

/** Fala com a API v3 do Asaas. `http` troca o fetch nos testes. */
export function criarAsaas({ chave = process.env.ASAAS_API_KEY, url = process.env.ASAAS_URL || 'https://api.asaas.com/v3', http = fetch } = {}) {
  return {
    ativo: !!chave,
    async chamar(caminho, { metodo = 'GET', corpo } = {}) {
      const r = await http(`${url}${caminho}`, {
        method: metodo,
        headers: { access_token: chave, 'User-Agent': AGENTE, 'Content-Type': 'application/json' },
        body: corpo && JSON.stringify(corpo),
        signal: AbortSignal.timeout(15000),
      });
      const json = await r.json().catch(() => ({}));
      if (!r.ok) throw new ErroAsaas(r.status, json?.errors?.[0]?.description || `HTTP ${r.status}`);
      return json;
    },
  };
}

/** CPF (11 dígitos) ou CNPJ (14) com dígitos verificadores certos. Devolve só os números, ou null. */
export function documentoValido(texto) {
  const n = String(texto || '').replace(/\D/g, '');
  if (!/^(\d{11}|\d{14})$/.test(n) || /^(\d)\1+$/.test(n)) return null;
  const soma = (pesos) => pesos.reduce((t, p, i) => t + Number(n[i]) * p, 0);
  if (n.length === 11) {
    const dv = (k) => ((soma(Array.from({ length: k }, (_, i) => k + 1 - i)) * 10) % 11) % 10;
    return dv(9) === Number(n[9]) && dv(10) === Number(n[10]) ? n : null;
  }
  const dv = (pesos) => { const r = soma(pesos) % 11; return r < 2 ? 0 : 11 - r; };
  const p1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2], p2 = [6, ...p1];
  return dv(p1) === Number(n[12]) && dv(p2) === Number(n[13]) ? n : null;
}

/** O token do aviso confere com ASAAS_WEBHOOK_TOKEN? (comparação em tempo constante) */
export function tokenValido(recebido, esperado = process.env.ASAAS_WEBHOOK_TOKEN) {
  if (!esperado || !recebido) return false;
  const h = (s) => crypto.createHash('sha256').update(String(s)).digest();
  return crypto.timingSafeEqual(h(recebido), h(esperado));
}

/**
 * Rotas: POST /api/assinar (site da Vestiia) e POST /asaas/aviso (webhook do Asaas).
 * `lojas` é o cadastro (lojas.js); `asaas` vem de criarAsaas.
 */
export function rotasAsaas({ lojas, asaas }) {
  const rotas = express.Router();
  const site = () => process.env.SITE_URL || 'https://vestiia.com.br';
  const pixAutomatico = () => ({ obrigatorio: 'REQUIRED', desligado: 'DISABLED' })[process.env.ASAAS_PIX_AUTOMATICO] || 'OPTIONAL';
  // No máximo 5 pedidos de assinatura por IP a cada hora (cada um cria cliente no Asaas).
  const tentativas = new Map();
  const muitasTentativas = (ip) => {
    const agora = Date.now(), lista = (tentativas.get(ip) || []).filter((t) => agora - t < 3600e3);
    lista.push(agora); tentativas.set(ip, lista);
    if (tentativas.size > 5000) tentativas.clear();
    return lista.length > 5;
  };

  rotas.post('/api/assinar', express.json({ limit: '4kb' }), async (req, res) => {
    const recusar = (status, mensagem) => res.status(status).json({ erro: true, mensagem });
    if (!asaas.ativo) return recusar(503, 'A assinatura online ainda não está disponível. Fale com a gente no WhatsApp.');
    const b = req.body || {};
    const plano = String(b.plano || '');
    const forma = String(b.forma || '');
    const nome = String(b.nome || '').trim().replace(/\s+/g, ' ').slice(0, 100);
    const email = String(b.email || '').trim().toLowerCase().slice(0, 120);
    const documento = documentoValido(b.documento);
    if (!PLANOS_ASSINAVEIS.includes(plano)) return recusar(400, 'Escolha um dos planos.');
    if (!['pix', 'cartao'].includes(forma)) return recusar(400, 'Escolha Pix ou cartão.');
    if (nome.length < 3) return recusar(400, 'Informe o nome ou a razão social.');
    if (!documento) return recusar(400, 'CPF ou CNPJ inválido. Confira os números.');
    if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(email)) return recusar(400, 'E-mail inválido.');
    if (!(await ehHumano(b.captcha, req.ip))) return recusar(403, 'Confirme que você não é um robô e tente de novo.');

    // A loja: pelo código (vem do link da página "instalado") ou pelo endereço do site.
    let loja = b.loja ? lojas.buscar(String(b.loja).slice(0, 40)) : null;
    if (!loja && b.site) {
      const endereco = 'https://' + String(b.site).trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').slice(0, 120);
      loja = lojas.listar().find((l) => origemDaLoja(l, endereco)) || null;
    }
    if (!loja) return recusar(404, 'Não encontramos a sua loja. Instale o app primeiro ou fale com a gente no WhatsApp.');

    const atual = lojas.assinatura(loja.id);
    if (atual && atual.situacao === 'em_dia') return recusar(409, 'A sua loja já tem um plano ativo. Para trocar de plano, fale com a gente no WhatsApp.');
    if (atual && atual.situacao === 'atrasada') return recusar(409, 'A sua loja tem uma mensalidade em aberto. A fatura foi enviada para o seu e-mail; se precisar, fale com a gente no WhatsApp.');
    if (muitasTentativas(req.ip)) return recusar(429, 'Muitas tentativas. Espere um pouco ou fale com a gente no WhatsApp.');

    try {
      // Tentativa anterior que não foi paga: a assinatura velha sai, para não gerar duas cobranças.
      if (atual && atual.situacao === 'aguardando') {
        await asaas.chamar(`/subscriptions/${atual.assinatura}`, { metodo: 'DELETE' })
          .catch((e) => log(`[asaas] assinatura antiga ${atual.assinatura} não removida: ${e.message}`));
      }
      const cliente = await asaas.chamar('/customers', { metodo: 'POST', corpo: { name: nome, cpfCnpj: documento, email, externalReference: loja.id } });
      const p = PLANOS[plano];
      const criarAssinatura = (comPixAutomatico) => asaas.chamar('/subscriptions', {
        metodo: 'POST',
        corpo: {
          customer: cliente.id,
          billingType: forma === 'pix' ? 'PIX' : 'CREDIT_CARD',
          value: p.preco,
          nextDueDate: diaDe(),
          cycle: 'MONTHLY',
          description: `Vestiia · Plano ${p.nome} (${p.provas} provas por mês)`,
          externalReference: loja.id,
          callback: { successUrl: `${site()}/assinar.html?ok=1`, autoRedirect: true },
          ...(comPixAutomatico ? { pixAutomaticAuthorizationMode: pixAutomatico() } : {}),
        },
      });
      let assinatura;
      try {
        assinatura = await criarAssinatura(forma === 'pix' && pixAutomatico() !== 'DISABLED');
      } catch (e) {
        // Conta ainda sem Pix Automático liberado: com ele opcional, segue com Pix comum (a fatura
        // de cada mês chega por e-mail). Com ele obrigatório (ASAAS_PIX_AUTOMATICO=obrigatorio), não.
        if (!(forma === 'pix' && pixAutomatico() === 'OPTIONAL' && e instanceof ErroAsaas && e.status === 400)) throw e;
        log(`[asaas] Pix Automático recusado (${e.message}); assinatura com Pix comum`);
        assinatura = await criarAssinatura(false);
      }
      lojas.salvarAssinatura({
        loja: loja.id, cliente: cliente.id, assinatura: assinatura.id, plano, forma,
        situacao: 'aguardando', pago_ate: atual?.pago_ate || '', criada_em: new Date().toISOString(),
      });
      lojas.salvarContato(loja.id, email, 'assinatura'); // avisos e relatório vão para quem assinou
      const url = await primeiraFatura(asaas, assinatura.id);
      log(`[asaas] assinatura criada: ${loja.id} (${plano}, ${forma})`);
      return res.json({ url });
    } catch (e) {
      log(`[asaas] assinatura de ${loja.id} falhou: ${String(e.message).slice(0, 300)}`);
      // Mensagens do Asaas sobre os dados preenchidos (CPF, e-mail) ajudam quem preenche; as da conta
      // da Vestiia (permissão, configuração) não: essas viram uma mensagem geral.
      if (e instanceof ErroAsaas && e.status === 400 && /cpf|cnpj|e-?mail|nome/i.test(e.message) && !/permiss/i.test(e.message)) return recusar(400, `Confira os dados: ${e.message}`);
      return recusar(502, 'Não foi possível criar a assinatura agora. Tente de novo em alguns minutos ou fale com a gente no WhatsApp.');
    }
  });

  // Avisos do Asaas. Só 200 conta como recebido; erro faz o Asaas tentar de novo (e, depois de
  // 15 falhas seguidas, pausar a fila), então 500 só quando vale a pena repetir (Asaas fora do ar).
  rotas.post('/asaas/aviso', express.json({ limit: '200kb' }), async (req, res) => {
    if (!tokenValido(req.get('asaas-access-token'))) return res.sendStatus(401);
    try {
      await tratarAviso({ lojas, asaas }, req.body || {});
      res.sendStatus(200);
    } catch (e) {
      log(`[asaas] aviso ${req.body?.event} não tratado: ${String(e.message).slice(0, 300)}`);
      res.sendStatus(e instanceof ErroAsaas && e.status === 404 ? 200 : 500);
    }
  });

  return rotas;
}

/** Link da primeira fatura da assinatura (o Asaas a gera junto com a assinatura). */
async function primeiraFatura(asaas, assinaturaId) {
  for (let i = 0; i < 3; i++) {
    const r = await asaas.chamar(`/subscriptions/${assinaturaId}/payments`);
    const url = r?.data?.[0]?.invoiceUrl;
    if (url) return url;
    await new Promise((ok) => setTimeout(ok, 800));
  }
  throw new Error('fatura da assinatura não encontrada');
}

/** Trata um aviso do Asaas. Pode chegar repetido: tudo aqui pode rodar duas vezes sem estragar. */
export async function tratarAviso({ lojas, asaas }, aviso) {
  const { event: evento, payment, subscription } = aviso;

  if (payment?.id && ['PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED'].includes(evento)) {
    // Confere no próprio Asaas: o que vale é o que está lá, não o que veio no aviso.
    const p = await asaas.chamar(`/payments/${encodeURIComponent(payment.id)}`);
    if (!PAGO.includes(p.status)) return;
    if (p.subscription) {
      const a = lojas.assinaturaPorId(p.subscription);
      if (!a) return log(`[asaas] pagamento ${p.id} de assinatura desconhecida`);
      const cobre = somarMes(String(p.dueDate || diaDe()).slice(0, 10));
      const primeira = a.situacao === 'aguardando';
      lojas.salvarAssinatura({ ...a, situacao: 'em_dia', pago_ate: a.pago_ate > cobre ? a.pago_ate : cobre });
      if (lojas.buscar(a.loja)) lojas.atualizar(a.loja, { plano: a.plano });
      if (primeira || a.situacao === 'atrasada') {
        const nome = lojas.buscar(a.loja)?.nome || a.loja;
        enviarAviso(primeira ? `${nome} assinou o plano ${PLANOS[a.plano]?.nome} (${a.forma}).` : `${nome} pagou a mensalidade atrasada.`, 'Pagamento recebido');
      }
      log(`[asaas] pago: ${a.loja} até ${cobre}`);
    } else if (String(p.externalReference || '').startsWith('extras:')) {
      log(`[asaas] provas extras pagas: ${p.externalReference}`);
    }
    return;
  }

  if (payment?.subscription && evento === 'PAYMENT_OVERDUE') {
    const a = lojas.assinaturaPorId(payment.subscription);
    if (a && a.situacao === 'em_dia') {
      lojas.salvarAssinatura({ ...a, situacao: 'atrasada' });
      enviarAviso(`${lojas.buscar(a.loja)?.nome || a.loja}: mensalidade venceu sem pagamento. O botão sai do site ${a.pago_ate ? `depois de ${a.pago_ate} + carência` : 'em breve'}.`, 'Pagamento atrasado');
    }
    return;
  }

  if (payment && ['PAYMENT_REFUNDED', 'PAYMENT_CHARGEBACK_REQUESTED'].includes(evento)) {
    enviarAviso(`Pagamento ${payment.id} (${payment.externalReference || payment.subscription || ''}): ${evento}. Confira no Asaas.`, 'Estorno no Asaas');
    return;
  }

  if (subscription?.id && ['SUBSCRIPTION_DELETED', 'SUBSCRIPTION_INACTIVATED'].includes(evento)) {
    const a = lojas.assinaturaPorId(subscription.id);
    if (a && a.situacao !== 'cancelada') {
      lojas.salvarAssinatura({ ...a, situacao: 'cancelada' });
      enviarAviso(`${lojas.buscar(a.loja)?.nome || a.loja} cancelou a assinatura${a.pago_ate ? `; o botão fica até ${a.pago_ate} + carência` : ''}.`, 'Assinatura cancelada');
    }
  }
}

/**
 * Cobra as provas extras do mês anterior (lojas com assinatura e "extra" ligado). Pode rodar
 * várias vezes: cada loja e mês vira uma cobrança só (confere no banco e no Asaas, pela referência).
 */
export async function cobrarExtras({ lojas, asaas, agora = new Date() }) {
  if (!asaas.ativo) return [];
  const mes = mesAnterior(mesDe(agora));
  const feitas = [];
  for (const a of lojas.assinaturas()) {
    if (!['em_dia', 'atrasada'].includes(a.situacao) || a.criada_em.slice(0, 7) > mes) continue;
    const loja = lojas.buscar(a.loja);
    if (!loja?.extra || lojas.extraCobrado(a.loja, mes)) continue;
    const { cobranca } = lojas.relatorio(loja, mes);
    if (cobranca.valorExtras <= 0) continue;
    const ref = `extras:${a.loja}:${mes}`;
    const existentes = await asaas.chamar(`/payments?externalReference=${encodeURIComponent(ref)}`);
    let id = existentes?.data?.find((p) => !p.deleted)?.id;
    if (!id) {
      const p = await asaas.chamar('/payments', {
        metodo: 'POST',
        corpo: {
          customer: a.cliente, billingType: 'PIX', value: cobranca.valorExtras, dueDate: somarDias(diaDe(agora), 5),
          description: `Vestiia · ${cobranca.extras} provas extras em ${mes} (R$ 1,50 cada)`, externalReference: ref,
        },
      });
      id = p.id;
      enviarAviso(`${loja.nome}: cobrança de ${cobranca.extras} provas extras de ${mes} (R$ ${cobranca.valorExtras.toFixed(2)}).`, 'Provas extras');
    }
    lojas.registrarExtra(a.loja, mes, id, cobranca.valorExtras);
    feitas.push({ loja: a.loja, mes, valor: cobranca.valorExtras });
  }
  return feitas;
}
