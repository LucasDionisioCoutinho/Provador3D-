// Cadastro pelo site da Vestiia (vestiia.com.br/criar-conta.html), para lojas de qualquer
// plataforma, sem precisar falar com ninguém:
// 1. POST /api/cadastro: nome, site e e-mail (com o "não sou um robô"). Nada é criado ainda:
//    chega um e-mail com o link de confirmação (válido por 48 horas).
// 2. POST /api/cadastro/confirmar: o link confirma o e-mail, a loja é criada no plano 'teste'
//    (7 dias ou 30 provas) e a página mostra o código para colar no site.
// 3. GET /api/cadastro/situacao?loja=: a página de instalação pergunta se o código já apareceu no
//    site da loja e quanto falta do teste.
//
// Cada prova do teste custa para a Vestiia, então: teste só depois de confirmar o e-mail, um teste
// por site e por e-mail, e-mail descartável recusado, poucos pedidos por conexão. O botão só
// funciona no site cadastrado (origemDaLoja): cadastrar o site de outra pessoa não serve para nada.
import crypto from 'node:crypto';
import express from 'express';
import { normalizarDominios, origemDaLoja, fimDoTeste } from './lojas.js';
import { emailValido, emailConfirmarCadastro } from './email.js';
import { enviarAviso } from './avisos.js';
import { ehHumano } from './humano.js';

const log = (...a) => console.log(new Date().toISOString(), ...a);
const VALIDADE_LINK = 48 * 3600e3;
const resumo = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

// Endereços que não são de uma loja só: cadastrar um deles liberaria o botão em todas as lojas
// da plataforma (origemDaLoja aceita subdomínios). A loja informa o endereço dela, não o da plataforma.
const DOMINIOS_DE_PLATAFORMA = new Set([
  'vestiia.com.br', 'myshopify.com', 'shopify.com', 'lojavirtualnuvem.com.br', 'nuvemshop.com.br', 'mitiendanube.com', 'tiendanube.com',
  'wixsite.com', 'wix.com', 'vercel.app', 'netlify.app', 'github.io', 'pages.dev', 'blogspot.com', 'wordpress.com', 'wpcomstaging.com',
  'myvtex.com', 'vtexcommercestable.com.br', 'vteximg.com.br', 'tray.com.br', 'commercesuite.com.br', 'lojaintegrada.com.br',
  'yampi.io', 'yampi.me', 'dooca.store', 'bagy.com.br', 'magazord.com.br', 'webnode.page', 'webnode.com.br', 'squarespace.com',
  'google.com', 'instagram.com', 'facebook.com', 'shopee.com.br', 'mercadolivre.com.br', 'linktr.ee', 'wa.me', 'whatsapp.com',
  'onrender.com', 'herokuapp.com', 'firebaseapp.com', 'web.app', 'azurewebsites.net', 'cloudfront.net',
]);
// Terminações que sozinhas não são um site (com.br, net.br...): "com.br" passaria no formato de domínio.
const SEGUNDO_NIVEL_BR = new Set(['com', 'net', 'org', 'art', 'blog', 'app', 'shop', 'ind', 'eco', 'emp', 'adv', 'tur', 'log', 'dev', 'wiki', 'seg', 'tec', 'inf', 'gov', 'edu', 'nom', 'srv', 'med', 'eng', 'arq', 'des', 'tv', 'radio']);
// E-mails descartáveis mais comuns (o teste é por e-mail confirmado: estes serviços burlariam isso).
const EMAILS_DESCARTAVEIS = new Set([
  'mailinator.com', 'yopmail.com', 'yopmail.net', 'guerrillamail.com', 'guerrillamail.net', 'sharklasers.com', 'grr.la', '10minutemail.com',
  '10minutemail.net', 'temp-mail.org', 'tempmail.com', 'tempmail.net', 'tempmail.dev', 'tempmailo.com', 'temp-mail.io', 'tempr.email',
  'trashmail.com', 'trashmail.de', 'getnada.com', 'nada.email', 'dispostable.com', 'maildrop.cc', 'mohmal.com', 'emailondeck.com',
  'throwawaymail.com', 'fakeinbox.com', 'mintemail.com', 'discard.email', 'moakt.com', 'burnermail.io', 'mailnesia.com', 'mytemp.email',
  'tempinbox.com', 'spamgourmet.com', 'mailcatch.com', 'inboxkitten.com', 'emailfake.com', 'fakemail.net', 'luxusmail.org', 'minuteinbox.com',
  'mail.tm', 'mail.gw', 'tmpmail.org', 'tmpmail.net', 'dropmail.me', 'cs.email', 'tmail.ws', 'linshiyouxiang.net', '1secmail.com', '1secmail.org',
]);

/** "https://www.MinhaLoja.com.br/produtos" -> "minhaloja.com.br" (ou null se não for um site de loja). */
export function dominioDoSite(texto) {
  const [d] = normalizarDominios(String(texto || '').slice(0, 200));
  if (!d || d.length > 100) return null;
  const dominio = d.replace(/^www\./, '');
  const partes = dominio.split('.');
  if (partes.length < 2 || partes.some((p) => !p || p.startsWith('-') || p.endsWith('-'))) return null;
  if (/^\d+$/.test(partes.at(-1))) return null; // endereço IP
  if (/^(localhost|.*\.local|.*\.internal|.*\.test|.*\.example|.*\.invalid)$/.test(dominio)) return null;
  if (DOMINIOS_DE_PLATAFORMA.has(dominio)) return null;
  if (partes.length === 2 && partes[1] === 'br' && SEGUNDO_NIVEL_BR.has(partes[0])) return null;
  return dominio;
}

export const emailDescartavel = (email) => EMAILS_DESCARTAVEIS.has(String(email).split('@')[1]?.toLowerCase());

/** Loja na Nuvemshop pelo endereço provisório (minhaloja.lojavirtualnuvem.com.br). */
export const ehNuvemshop = (dominio) => /\.(lojavirtualnuvem\.com\.br|nuvemshop\.com\.br|mitiendanube\.com)$/.test(dominio);

/** Código da loja a partir do site: "minhaloja.com.br" -> "minhaloja-com-br" (com -2, -3... se já existir). */
export function codigoParaLoja(dominio, existe) {
  let base = dominio.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 34).replace(/-+$/, '');
  if (!/^[a-z0-9]/.test(base) || base.length < 2) base = `loja-${base}`.slice(0, 34);
  if (/^ns-/.test(base)) base = `v-${base}`.slice(0, 34); // ns-123 é o formato das lojas da Nuvemshop
  let id = base;
  for (let n = 2; existe(id); n++) id = `${base}-${n}`;
  return id;
}

/**
 * Rotas do cadastro. `email` vem de criarEmail (email.js); `site` é o endereço do site da Vestiia.
 */
export function rotasCadastro({ lojas, email, site = () => process.env.SITE_URL || 'https://vestiia.com.br' }) {
  const rotas = express.Router();
  // No máximo 5 pedidos de cadastro por conexão a cada hora (cada um manda um e-mail).
  const tentativas = new Map();
  const muitasTentativas = (ip, max = 5) => {
    const agora = Date.now(), lista = (tentativas.get(ip) || []).filter((t) => agora - t < 3600e3);
    lista.push(agora); tentativas.set(ip, lista);
    if (tentativas.size > 5000) tentativas.clear();
    return lista.length > max;
  };
  const siteJaCadastrado = (dominio) => lojas.listar().some((l) => origemDaLoja(l, `https://${dominio}`) || l.dominios.some((d) => d === dominio || d.endsWith('.' + dominio)));

  rotas.post('/api/cadastro', express.json({ limit: '4kb' }), async (req, res) => {
    const recusar = (status, mensagem, campo) => res.status(status).json({ erro: true, mensagem, ...(campo ? { campo } : {}) });
    if (!email.ativo) return recusar(503, 'O cadastro pelo site está fora do ar agora. Fale com a gente no WhatsApp que fazemos por você.');
    const b = req.body || {};
    const nome = String(b.nome || '').trim().replace(/\s+/g, ' ').slice(0, 80);
    const para = String(b.email || '').trim().toLowerCase().slice(0, 120);
    const dominio = dominioDoSite(b.site);

    if (nome.length < 2) return recusar(400, 'Informe o nome da loja.', 'nome');
    if (!dominio) return recusar(400, 'Confira o endereço do site da loja (ex.: minhaloja.com.br). Use o endereço da sua loja, não o da plataforma.', 'site');
    if (!emailValido(para)) return recusar(400, 'Confira o e-mail.', 'email');
    if (emailDescartavel(para)) return recusar(400, 'Use um e-mail que você acessa sempre: é por ele que chegam os avisos do teste e as faturas.', 'email');
    if (!(await ehHumano(b.captcha, req.ip))) return recusar(403, 'Confirme que você não é um robô e tente de novo.');
    if (muitasTentativas(req.ip)) return recusar(429, 'Muitas tentativas. Espere um pouco ou fale com a gente no WhatsApp.');
    if (siteJaCadastrado(dominio)) return recusar(409, 'Este site já tem cadastro na Vestiia. Se a loja é sua e você não recebeu os e-mails, fale com a gente no WhatsApp.', 'site');
    if (lojas.emailEmUso(para)) return recusar(409, 'Este e-mail já tem uma loja cadastrada na Vestiia. Para outra loja, use outro e-mail ou fale com a gente no WhatsApp.', 'email');

    // Pediu de novo em menos de 2 minutos (clique duplo, impaciência): não manda outro e-mail.
    const recente = lojas.pendenteRecente(para, dominio);
    if (recente && Date.now() - new Date(recente) < 2 * 60e3) return res.json({ ok: true, email: para });

    const token = crypto.randomBytes(24).toString('base64url');
    const link = `${site()}/criar-conta.html?confirmar=${token}`;
    try {
      const m = emailConfirmarCadastro({ nome, link });
      await email.enviar({ para, assunto: m.assunto, html: m.html, texto: m.texto });
    } catch (e) {
      log(`[cadastro] e-mail de confirmação não enviado: ${String(e.message).slice(0, 200)}`);
      return recusar(502, 'Não conseguimos enviar o e-mail de confirmação agora. Confira o endereço ou tente de novo em alguns minutos.', 'email');
    }
    lojas.salvarCadastro({ token: resumo(token), nome, dominio, email: para });
    log(`[cadastro] confirmação enviada (${dominio})`);
    res.json({ ok: true, email: para });
  });

  rotas.post('/api/cadastro/confirmar', express.json({ limit: '2kb' }), (req, res) => {
    const recusar = (status, mensagem) => res.status(status).json({ erro: true, mensagem });
    const token = String(req.body?.token || '').slice(0, 64);
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return recusar(400, 'Link de confirmação inválido. Copie o link inteiro do e-mail.');
    if (muitasTentativas(`c:${req.ip}`, 30)) return recusar(429, 'Muitas tentativas. Espere um pouco e tente de novo.');
    const c = lojas.cadastro(resumo(token));
    if (!c) return recusar(404, 'Este link não vale mais. Faça o cadastro de novo: leva 1 minuto.');
    // Link já usado: leva de novo para a página da loja (clicar duas vezes no e-mail não dá erro).
    if (c.loja) return lojas.buscar(c.loja) ? res.json({ ok: true, loja: c.loja }) : recusar(404, 'Esta loja não está mais cadastrada. Fale com a gente no WhatsApp.');
    if (Date.now() - new Date(c.criado_em) > VALIDADE_LINK) return recusar(410, 'O link venceu (vale por 48 horas). Faça o cadastro de novo: leva 1 minuto.');
    // Entre o pedido e a confirmação, outra pessoa pode ter cadastrado o mesmo site ou e-mail.
    if (siteJaCadastrado(c.dominio)) return recusar(409, 'Este site já tem cadastro na Vestiia. Se a loja é sua, fale com a gente no WhatsApp.');
    if (lojas.emailEmUso(c.email)) return recusar(409, 'Este e-mail já tem uma loja cadastrada na Vestiia. Fale com a gente no WhatsApp.');

    const id = codigoParaLoja(c.dominio, (x) => !!lojas.buscar(x));
    lojas.criar({ id, nome: c.nome, dominios: [c.dominio], plano: 'teste' });
    lojas.confirmarCadastro(c.token, id);
    lojas.salvarContato(id, c.email, 'cadastro');
    log(`[cadastro] loja criada pelo site: ${id}`);
    enviarAviso(`${c.nome} (${c.dominio}) criou a conta pelo site. Teste grátis começou (7 dias ou 30 provas).`, 'Nova loja pelo site');
    res.json({ ok: true, loja: id });
  });

  // Para a página de instalação: só lojas criadas pelo site, e sem dado de contato.
  rotas.get('/api/cadastro/situacao', (req, res) => {
    const id = String(req.query.loja || '').slice(0, 40);
    const c = lojas.cadastroDaLoja(id);
    const loja = c && lojas.buscar(id);
    if (!loja) return res.status(404).json({ erro: true, mensagem: 'Loja não encontrada.' });
    const uso = lojas.uso(loja);
    res.json({
      loja: loja.id, nome: loja.nome, dominio: loja.dominios[0], plano: loja.plano, nuvemshop: ehNuvemshop(loja.dominios[0]),
      instalado: !!c.visto_em, disponivel: uso.disponivel,
      ...(loja.plano === 'teste' ? { teste: { fim: uso.fimTeste || fimDoTeste(loja), provas: uso.provas, limite: uso.limite, restantes: uso.restantes } } : {}),
      assinatura: lojas.assinatura(loja.id)?.situacao || null,
    });
  });

  return rotas;
}
