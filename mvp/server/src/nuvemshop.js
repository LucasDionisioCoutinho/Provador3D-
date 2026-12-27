// Aplicativo da Nuvemshop: instalação com um clique, desinstalação e os avisos de privacidade.
//
// Instalação: a Nuvemshop manda o lojista para /nuvemshop/instalar?code=...; o servidor troca o
// código pela chave da loja, lê nome e domínios e cadastra a loja no teste grátis. A chave da loja
// não é guardada: só é usada ali para ler a loja e pedir o aviso de desinstalação.
// O botão entra na loja pelo script do app (cadastrado no portal de parceiros com "instalação
// automática"; o arquivo é mvp/nuvemshop/carregador.js), que carrega o widget com a loja "ns-<id>".
//
// Variáveis: NUVEMSHOP_APP_ID, NUVEMSHOP_CLIENT_SECRET (painel do app no portal de parceiros),
// API_URL (endereço público deste servidor) e SITE_URL (site da Vestiia).
import crypto from 'node:crypto';
import express from 'express';
import { enviarAviso } from './avisos.js';

const URL_TOKEN = 'https://www.tiendanube.com/apps/authorize/token';
const URL_API = 'https://api.tiendanube.com/2025-03';
const AGENTE = 'Vestiia (contato@vestiia.com.br)'; // a Nuvemshop pede nome do app e e-mail do parceiro

const log = (...a) => console.log(new Date().toISOString(), ...a);
export const idDaLoja = (storeId) => `ns-${String(storeId).replace(/\D/g, '')}`;

/** A assinatura do aviso (HMAC-SHA256 do corpo, com o Client Secret) confere? */
export function assinaturaValida(corpo, assinatura, segredo) {
  if (!segredo || !assinatura || !Buffer.isBuffer(corpo)) return false;
  const esperada = crypto.createHmac('sha256', segredo).update(corpo).digest('hex');
  const a = Buffer.from(esperada), b = Buffer.from(String(assinatura).trim().toLowerCase());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Dados da loja na Nuvemshop -> cadastro da Vestiia. */
export function lojaDaNuvemshop(dados) {
  const nome = typeof dados.name === 'object' && dados.name
    ? dados.name.pt || Object.values(dados.name).find(Boolean)
    : dados.name;
  // Com "www.loja.com.br", vale também "loja.com.br" (a cliente pode entrar pelos dois).
  const dominios = [...(Array.isArray(dados.domains) ? dados.domains : []), dados.original_domain]
    .filter(Boolean).flatMap((d) => (/^www\./i.test(d) ? [d, d.slice(4)] : [d]));
  return { id: idDaLoja(dados.id), nome: String(nome || `Loja ${dados.id}`).slice(0, 80), dominios };
}

async function chamar(url, { metodo = 'GET', token, corpo } = {}) {
  const headers = { 'User-Agent': AGENTE, 'Content-Type': 'application/json' };
  // A documentação nova usa "Authorization"; a antiga, "Authentication". Mandamos os dois.
  if (token) { headers.Authorization = `Bearer ${token}`; headers.Authentication = `bearer ${token}`; }
  const r = await fetch(url, { method: metodo, headers, body: corpo && JSON.stringify(corpo), signal: AbortSignal.timeout(15000) });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`HTTP ${r.status} em ${url.replace(/\/\d+\//, '/<loja>/')}: ${JSON.stringify(json).slice(0, 200)}`);
  return json;
}

/**
 * Rotas do app. `lojas` é o cadastro (lojas.js); `http` troca o fetch nos testes.
 */
export function rotasNuvemshop({ lojas, http = chamar }) {
  const rotas = express.Router();
  const segredo = () => process.env.NUVEMSHOP_CLIENT_SECRET;
  const site = () => process.env.SITE_URL || 'https://vestiia.com.br';
  const api = () => process.env.API_URL || 'https://api.vestiia.com.br';

  rotas.get('/instalar', async (req, res) => {
    const codigo = String(req.query.code || '').slice(0, 200);
    if (!codigo || !process.env.NUVEMSHOP_APP_ID || !segredo()) return res.redirect(302, `${site()}/instalado.html?erro=1`);
    try {
      const t = await http(URL_TOKEN, {
        metodo: 'POST',
        corpo: { client_id: process.env.NUVEMSHOP_APP_ID, client_secret: segredo(), grant_type: 'authorization_code', code: codigo },
      });
      const storeId = String(t.user_id || t.store_id || '').replace(/\D/g, '');
      if (!t.access_token || !storeId) throw new Error('resposta sem chave ou sem loja');
      const dados = await http(`${URL_API}/${storeId}/store`, { token: t.access_token });
      const nova = lojaDaNuvemshop({ ...dados, id: storeId });

      const existe = lojas.buscar(nova.id);
      // Reinstalação: mantém plano e contagem; só reativa e atualiza nome e domínios.
      if (existe) lojas.atualizar(nova.id, { nome: nova.nome, dominios: nova.dominios, ativa: true });
      else lojas.criar({ ...nova, plano: 'teste' });
      // E-mail da conta da loja na Nuvemshop: para os avisos do teste e o relatório do mês (email.js).
      lojas.salvarContato(nova.id, dados.email, 'nuvemshop');

      // Aviso quando a loja desinstalar (a Nuvemshop apaga esse pedido sozinha na desinstalação).
      await http(`${URL_API}/${storeId}/webhooks`, { metodo: 'POST', token: t.access_token, corpo: { event: 'app/uninstalled', url: `${api()}/nuvemshop/aviso` } })
        .catch((e) => log(`[nuvemshop] aviso de desinstalação não criado para ${nova.id}: ${e.message}`));

      log(`[nuvemshop] ${existe ? 'reinstalou' : 'instalou'}: ${nova.id} (${nova.dominios.join(', ')})`);
      enviarAviso(`${nova.nome} ${existe ? 'reinstalou' : 'instalou'} o provador pela Nuvemshop (${nova.dominios[0] || nova.id}).${existe ? '' : ' Teste grátis (7 dias ou 30 provas) começou.'}`, 'Nova loja na Nuvemshop');
      return res.redirect(302, `${site()}/instalado.html?loja=${encodeURIComponent(nova.id)}`);
    } catch (e) {
      log(`[nuvemshop] instalação falhou: ${String(e.message).slice(0, 300)}`);
      return res.redirect(302, `${site()}/instalado.html?erro=1`);
    }
  });

  // Avisos assinados da Nuvemshop: desinstalou, suspendeu, voltou.
  const corpoCru = express.raw({ type: '*/*', limit: '200kb' });
  function lerAviso(req) {
    if (!assinaturaValida(req.body, req.get('x-linkedstore-hmac-sha256'), segredo())) return null;
    try { return JSON.parse(req.body.toString('utf8')); } catch { return null; }
  }

  rotas.post('/aviso', corpoCru, (req, res) => {
    const aviso = lerAviso(req);
    if (!aviso) return res.sendStatus(401);
    const id = idDaLoja(aviso.store_id);
    const loja = lojas.buscar(id);
    if (loja && ['app/uninstalled', 'app/suspended', 'app/resumed'].includes(aviso.event)) {
      const ativa = aviso.event === 'app/resumed';
      lojas.atualizar(id, { ativa });
      log(`[nuvemshop] ${aviso.event}: ${id}`);
      if (aviso.event === 'app/uninstalled') enviarAviso(`${loja.nome} desinstalou o provador (${id}).`, 'Loja saiu');
    }
    res.sendStatus(200); // responder rápido: a Nuvemshop espera no máximo 3 s
  });

  // Privacidade (LGPD), exigidos pela Nuvemshop. Não guardamos nada de clientes da loja (nem foto,
  // nem nome, nem e-mail), então pedidos sobre clientes não têm o que apagar ou entregar.
  // store/redact (a loja pediu para apagar tudo, depois de desinstalar): apaga a loja e seus números.
  rotas.post('/privacidade', corpoCru, (req, res) => {
    const aviso = lerAviso(req);
    if (!aviso) return res.sendStatus(401);
    const id = idDaLoja(aviso.store_id);
    if (!aviso.customer && lojas.buscar(id)) {
      lojas.apagar(id);
      log(`[nuvemshop] store/redact: ${id} apagada`);
    } else log(`[nuvemshop] pedido de privacidade de cliente (${id}): nada guardado`);
    res.sendStatus(200);
  });

  return rotas;
}
