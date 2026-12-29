import express from 'express';
import multer from 'multer';
import sharp from 'sharp';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { escolherMotor, escolherMotorReserva } from '../motores/index.js';
import { ErroMotor } from '../motores/erros.js';
import { validarFoto, ErroFoto, LIMITE_BYTES } from './validacao.js';
import * as limite from './limite.js';
import { criarFila, FilaCheia } from './fila.js';
import { baixarRoupa, urlPermitida, tipoValido, ErroRoupa } from './roupaExterna.js';
import { fundoMudou } from './conferirFundo.js';
import { abrirBanco, origemDaLoja } from './lojas.js';
import { conferirAviso, enviarAviso } from './avisos.js';
import { ehHumano } from './humano.js';
import { aceiteValido } from './aceite.js';
import { rotasNuvemshop } from './nuvemshop.js';
import { rotasAsaas, criarAsaas } from './asaas.js';
import { rotasCadastro } from './cadastro.js';
import { criarEmail } from './email.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLICO = path.join(RAIZ, 'public');
const catalogo = JSON.parse(fs.readFileSync(path.join(RAIZ, 'catalogo.json'), 'utf8'));

// Log sem imagem e sem IP: só rota, status, tempo e tipo de erro.
const log = (...a) => console.log(new Date().toISOString(), ...a);

/**
 * Recorte da foto da peça mandado pelo widget: "topo,base" em frações da altura (ex.: "0.21,0.93"),
 * para tirar o rosto e os pés da modelo da loja. Valores fora do razoável são ignorados.
 */
function lerRecorte(texto) {
  const [topo, base] = String(texto || '').split(',').map(Number);
  if (![topo, base].every(Number.isFinite)) return null;
  if (topo < 0 || topo > 0.45 || base < 0.55 || base > 1 || base - topo < 0.4) return null;
  return { topo, base };
}
async function recortar(jpeg, { topo, base }) {
  const { width, height } = await sharp(jpeg).metadata();
  const top = Math.round(height * topo);
  return sharp(jpeg).extract({ left: 0, top, width, height: Math.round(height * base) - top }).jpeg({ quality: 92 }).toBuffer();
}

/** Cria o app. `opcoes.motor` e `opcoes.motorReserva` permitem trocar os motores em testes. */
export function criarApp(opcoes = {}) {
  const motor = opcoes.motor || escolherMotor(opcoes.nomeMotor);
  // Se o motor da prova falhar, tenta uma vez neste (null: sem reserva).
  const motorReserva = 'motorReserva' in opcoes ? opcoes.motorReserva : escolherMotorReserva(motor);
  const TIMEOUT_MS = Number(opcoes.timeoutMs ?? process.env.TIMEOUT_MS ?? 60000);
  const fila = criarFila({
    concorrencia: Number(opcoes.concorrencia ?? process.env.FILA_CONCORRENCIA ?? 8),
    maximo: Number(opcoes.filaMax ?? process.env.FILA_MAX ?? 40),
  });
  const origens = (process.env.ORIGENS_PERMITIDAS || '*').split(',').map((s) => s.trim());
  const cacheRoupas = new Map();
  // Lojas clientes (lojas.js). Com EXIGIR_LOJA=1 (produção), toda chamada precisa do código de
  // uma loja ativa, vinda do domínio dela. Sem isso (desenvolvimento), a demonstração funciona solta.
  const lojas = opcoes.lojas || abrirBanco(opcoes.banco);
  const exigirLoja = opcoes.exigirLoja ?? process.env.EXIGIR_LOJA === '1';
  // Demonstração do site da Vestiia: só peças do catálogo marcadas "demo", só a partir do site.
  const siteDemo = { dominios: (opcoes.demoOrigens ?? process.env.DEMO_ORIGENS ?? 'vestiia.com.br').split(',').map((d) => d.trim()).filter(Boolean) };
  const origemDemo = (origem) => origemDaLoja(siteDemo, origem)
    || (!exigirLoja && (!origem || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origem)));

  /**
   * Descobre a loja do pedido (cabeçalho X-Loja, ?loja= ou campo "loja") e confere se o pedido
   * veio do site dela. Devolve { loja } (null no modo demonstração) ou { erro: [status, corpo] }.
   */
  function lojaDoPedido(req, idCorpo) {
    const id = String(req.get('X-Loja') || req.query.loja || idCorpo || '').slice(0, 40);
    const recusa = { erro: [403, { erro: 'loja', mensagem: 'O provador não está disponível neste site.' }] };
    if (!id) return exigirLoja ? recusa : { loja: null };
    const loja = lojas.buscar(id);
    if (!loja || !loja.ativa) return recusa;
    // O código da loja é público (está no HTML dela): o que impede outro site de usar a cota
    // é a origem. Navegadores não deixam a página forjar o cabeçalho Origin.
    if (!origemDaLoja(loja, req.get('Origin'))) return recusa;
    return { loja };
  }

  const app = express();
  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY) app.set('trust proxy', process.env.TRUST_PROXY);

  // CORS: o widget roda no domínio da loja e chama esta API.
  app.use((req, res, next) => {
    const origem = req.get('Origin');
    if (origem && (origens.includes('*') || origens.includes(origem))) {
      res.set('Access-Control-Allow-Origin', origens.includes('*') ? '*' : origem);
      res.set('Vary', 'Origin');
      res.set('Access-Control-Allow-Headers', 'Content-Type, X-Visitante, X-Loja');
      res.set('Access-Control-Expose-Headers', 'X-Provas-Restantes, X-Motor, X-Tempo-Ms');
      // Chrome: um site público (a loja) chamando um servidor local/da rede pede esta permissão.
      if (req.get('Access-Control-Request-Private-Network')) res.set('Access-Control-Allow-Private-Network', 'true');
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  app.get('/api/catalogo', (req, res) => res.json(catalogo.filter((r) => !r.demo).map(({ id, nome, imagem, tipo, preco }) => ({ id, nome, imagem, tipo, preco }))));
  app.get('/api/saude', (req, res) => res.json({ ok: true, motor: motor.nome, reserva: motorReserva?.nome || null, provedor: [...new Set([motor, motorReserva].filter(Boolean).map((m) => m.provedor))].join(' e '), fila: fila.tamanho, rodando: fila.ocupados }));
  app.get('/api/limite', (req, res) => {
    const { loja } = lojaDoPedido(req);
    res.json({ restantes: limite.restantes(limite.chaves(req, loja?.id)), porDia: limite.LIMITES.POR_VISITANTE });
  });

  // A demonstração do site pergunta quantas provas a pessoa ainda tem hoje.
  app.get('/api/demo', (req, res) => {
    if (!origemDemo(req.get('Origin'))) return res.status(403).json({ erro: 'loja' });
    const k = limite.chaves(req, 'demo', limite.LIMITES_DEMO);
    res.json({ restantes: limite.restantes(k), porDia: limite.LIMITES_DEMO.POR_VISITANTE, motivo: limite.motivo(k) });
  });

  // O widget pergunta se mostra o botão: loja ativa, no site certo e com provas no mês.
  app.get('/api/loja', (req, res) => {
    const r = lojaDoPedido(req);
    if (r.erro || !r.loja) return res.json({ disponivel: !r.erro && !exigirLoja });
    // Ajustes (seletores CSS) só para sites que a leitura automática não entende; os domínios de
    // imagem ficam aqui no servidor.
    lojas.marcarVisto(r.loja.id); // loja criada pelo site: a página de instalação mostra que o código já está no ar
    const { imagens, ...ajustes } = lojas.ajustes(r.loja.id);
    res.json({ nome: r.loja.nome, disponivel: lojas.uso(r.loja).disponivel, ...(Object.keys(ajustes).length ? { ajustes } : {}) });
  });

  // Números para o relatório da loja (contadores por dia, sem dados da cliente). O widget manda
  // com navigator.sendBeacon (texto JSON). "provou" e "falhou" o próprio servidor registra.
  app.post('/api/evento', express.text({ limit: '2kb', type: '*/*' }), (req, res) => {
    let corpo = {};
    try { corpo = JSON.parse(req.body || '{}'); } catch { return res.sendStatus(400); }
    if (!['botao', 'abriu', 'comprou_apos_prova'].includes(corpo.tipo)) return res.sendStatus(400);
    const { loja, erro } = lojaDoPedido(req, corpo.loja);
    if (erro) return res.sendStatus(erro[0]);
    if (loja) lojas.registrar(loja.id, corpo.tipo, String(corpo.peca || ''));
    res.sendStatus(204);
  });
  // Aplicativo da Nuvemshop (instalação com um clique, desinstalação, privacidade).
  app.use('/nuvemshop', rotasNuvemshop({ lojas, http: opcoes.httpNuvemshop }));
  // Assinatura paga pelo Asaas (página assinar.html do site) e avisos de pagamento.
  app.use(rotasAsaas({ lojas, asaas: opcoes.asaas || criarAsaas() }));
  // Cadastro pelo site (criar-conta.html): lojas de qualquer plataforma, com teste grátis.
  app.use(rotasCadastro({ lojas, email: opcoes.email || criarEmail() }));
  app.use('/roupas', express.static(path.join(PUBLICO, 'roupas'), { maxAge: '1h' }));

  // A foto fica só na memória (memoryStorage): nunca vai para o disco.
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: LIMITE_BYTES, files: 1, fields: 6 } });
  const receberFoto = (req, res, next) => upload.single('foto')(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ erro: 'grande_demais', mensagem: 'A foto passa de 5 MB. Envie uma foto menor.' });
    return res.status(400).json({ erro: 'pedido_invalido', mensagem: 'Pedido inválido. Envie uma foto e escolha uma peça.' });
  });

  async function imagemDaRoupa(item) {
    if (!cacheRoupas.has(item.id)) {
      const arquivo = path.join(PUBLICO, item.imagem.replace(/^\//, ''));
      // fundo transparente vira branco liso, que é o que os motores esperam
      cacheRoupas.set(item.id, await sharp(arquivo).flatten({ background: '#ffffff' }).resize(1536, 1536, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 92 }).toBuffer());
    }
    return cacheRoupas.get(item.id);
  }

  app.post(['/api/provar', '/api/demo/provar'], receberFoto, async (req, res) => {
    const demo = req.path === '/api/demo/provar';
    const inicio = Date.now();
    const id = crypto.randomUUID().slice(0, 8);
    let k = limite.chaves(req);
    let foto = null, pronta = null, reservou = false, loja = null, nomePeca = '';
    const responder = (status, corpo) => {
      res.set('X-Provas-Restantes', String(limite.restantes(k)));
      log(`[${id}] POST ${req.path} ${status} ${Date.now() - inicio}ms${corpo?.erro ? ' erro=' + corpo.erro : ''}`);
      return res.status(status).json(corpo);
    };

    try {
      // A peça vem do catálogo (id) ou direto da página da loja (URL da foto + tipo). A foto da
      // página só pode vir dos CDNs de loja, do site da loja que pediu ou dos domínios dos ajustes
      // dela (quem pediu ainda é conferido pela origem, logo abaixo).
      const externa = !demo && !!req.body?.roupaUrl;
      const lojaPedida = externa ? lojas.buscar(String(req.get('X-Loja') || req.query.loja || req.body?.loja || '').slice(0, 40)) : null;
      const imagensDaLoja = lojaPedida ? [...lojaPedida.dominios, ...(lojas.ajustes(lojaPedida.id).imagens || [])] : [];
      const item = demo
        ? catalogo.find((r) => r.demo && r.id === req.body?.roupa)
        : externa
        ? (urlPermitida(req.body.roupaUrl, imagensDaLoja) && tipoValido(req.body.tipo) ? { id: 'loja', tipo: req.body.tipo, fotoPeca: 'auto', nome: String(req.body.nome || '').slice(0, 200) } : null)
        : catalogo.find((r) => r.id === req.body?.roupa);
      if (!item) return responder(400, { erro: 'roupa', mensagem: externa ? 'Esta peça não pode ser provada aqui.' : 'Escolha uma peça do catálogo.' });
      nomePeca = item.nome || item.id;

      // A demo exige a caixa marcada; o widget das lojas manda a versão do aviso dele.
      const aceite = String(req.body?.aceite || '');
      if (demo && !aceiteValido(aceite))
        return responder(400, { erro: 'aceite', mensagem: 'Marque que concorda com o uso da foto para gerar a prova.' });
      if (demo) {
        if (!origemDemo(req.get('Origin'))) return responder(403, { erro: 'loja', mensagem: 'A demonstração só funciona no site da Vestiia.' });
        k = limite.chaves(req, 'demo', limite.LIMITES_DEMO);
        if (limite.motivo(k)) return responder(429, { erro: 'limite', mensagem: mensagemDemo(k) });
        if (!await ehHumano(req.body?.cf, req.ip))
          return responder(403, { erro: 'captcha', mensagem: 'Confirme que você não é um robô e tente de novo.' });
      }
      const r = demo ? { loja: null } : lojaDoPedido(req, req.body?.loja);
      if (r.erro) return responder(...r.erro);
      loja = r.loja;
      if (loja) {
        k = limite.chaves(req, loja.id);
        if (!lojas.uso(loja).disponivel)
          return responder(429, { erro: 'cota_loja', mensagem: 'O provador desta loja está indisponível no momento. Tente de novo mais tarde.' });
      }

      foto = await validarFoto(req.file?.buffer);
      let roupa = externa ? await baixarRoupa(req.body.roupaUrl, imagensDaLoja) : await imagemDaRoupa(item);
      let usado = motor;
      // Recorte da foto da peça (pontos medidos pelo widget): em calça e peça inteira, só tira os
      // pés da modelo, para a roupa chegar maior. O topo fica inteiro, para gola, alça e decote
      // chegarem como estão na loja.
      const medido = lerRecorte(req.body.recorte);
      const recorte = medido && item.tipo !== 'upper' && medido.base < 1 ? { topo: 0, base: medido.base } : null;
      if (recorte) roupa = await recortar(roupa, recorte);

      if (!limite.reservar(k))
        return responder(429, { erro: 'limite', mensagem: demo ? mensagemDemo(k) : `Você já fez ${limite.LIMITES.POR_VISITANTE} provas hoje. Volte amanhã para provar mais!` });
      reservou = true;
      if (aceiteValido(aceite)) {
        lojas.registrarAceite(demo ? 'demo' : loja?.id || 'sem-loja', aceite, id);
        log(`[${id}] aceite ${aceite}`);
      }

      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(new Error('timeout')), TIMEOUT_MS);
      try {
        const pedido = { tipo: item.tipo, fotoPeca: item.fotoPeca, nome: item.nome, signal: ctrl.signal };
        const tentar = async (m) => {
          let img = await m.provar(foto, roupa, { ...pedido, seed: 42 });
          // Alguns motores às vezes trocam o cenário da cliente pelo da foto da loja: confere e
          // tenta uma vez com outra semente. Se repetir, a cliente não vê a imagem errada.
          if (m.confereFundo && await fundoMudou(foto, img)) {
            log(`[${id}] cenário trocado pela IA; tentando de novo`);
            img = await m.provar(foto, roupa, { ...pedido, seed: 7 });
            if (await fundoMudou(foto, img))
              throw new ErroMotor('falha', 'Não conseguimos uma imagem boa com esta foto. Tente outra foto, de frente e com o corpo inteiro aparecendo.', 'cenário trocado nas 2 tentativas');
          }
          return img;
        };
        pronta = await fila.entrar(async () => {
          try {
            return await tentar(usado);
          } catch (e) {
            // Falha do motor (fora do ar, recusou, cenário trocado): uma tentativa no de reserva.
            if (!motorReserva || motorReserva === usado || ctrl.signal.aborted || !(e instanceof ErroMotor) || e.tipo === 'config') throw e;
            log(`[${id}] ${usado.nome} falhou (${e.tipo}: ${String(e.detalhe).slice(0, 120)}); usando a reserva ${motorReserva.nome}`);
            usado = motorReserva;
            return await tentar(usado);
          }
        }, ctrl.signal);
      } finally {
        clearTimeout(timer);
      }

      pronta = await sharp(pronta).jpeg({ quality: 90 }).toBuffer();
      if (loja) {
        lojas.registrar(loja.id, 'provou', nomePeca);
        conferirAviso(loja, lojas.uso(loja));
      }
      if (demo && limite.motivo(k) === 'teto') enviarAviso(`A demonstração do site chegou ao teto de hoje (${limite.LIMITES_DEMO.TETO_DIA} provas).`, 'Demo do site');
      res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store', 'X-Motor': usado.nome, 'X-Tempo-Ms': String(Date.now() - inicio), 'X-Provas-Restantes': String(limite.restantes(k)) });
      log(`[${id}] POST ${req.path} 200 ${Date.now() - inicio}ms motor=${usado.nome}${recorte ? ' recorte=' + recorte.topo + ',' + recorte.base : ''}`);
      const enviada = pronta;
      res.on('finish', () => enviada.fill(0));
      return res.send(enviada);
    } catch (e) {
      if (e instanceof ErroFoto) return responder(e.status, { erro: e.codigo, mensagem: e.message });
      if (e instanceof ErroRoupa) return responder(e.status, { erro: 'roupa', mensagem: e.message });
      if (reservou) limite.devolver(k); // falha do motor não gasta prova da cliente
      if (loja && reservou) lojas.registrar(loja.id, 'falhou', nomePeca);
      if (e instanceof FilaCheia)
        return responder(503, { erro: 'lotado', mensagem: 'O provador está lotado agora. Tente de novo em alguns minutos.' });
      if (e?.message === 'timeout')
        return responder(504, { erro: 'timeout', mensagem: 'O provador demorou mais de um minuto para responder. Tente de novo em alguns minutos.' });
      if (e instanceof ErroMotor) {
        log(`[${id}] motor ${e.tipo}: ${e.detalhe}`);
        const status = { lotado: 503, indisponivel: 503, recusado: 422, config: 500 }[e.tipo] || 502;
        return responder(status, { erro: e.tipo, mensagem: e.message });
      }
      log(`[${id}] erro inesperado: ${String(e?.message).slice(0, 200)}`);
      return responder(500, { erro: 'interno', mensagem: 'Algo deu errado do nosso lado. Tente de novo.' });
    } finally {
      // Apaga a foto da memória assim que a resposta sai (o buffer é zerado, não só largado).
      req.file?.buffer?.fill(0);
      foto?.fill(0);
      if (req.file) req.file.buffer = null;
    }
  });

  function mensagemDemo(k) {
    return limite.motivo(k) === 'teto'
      ? 'A demonstração já foi muito usada hoje e fechou por hoje. Use a foto de exemplo ou fale com a gente no WhatsApp.'
      : `Você já fez as ${k.lim.POR_VISITANTE} provas grátis de hoje. Para testar na sua loja, fale com a gente no WhatsApp.`;
  }

  // Arquivos do widget já compilados (web/dist). Em produção (EXIGIR_LOJA=1), só o que as lojas
  // usam: o widget e o modelo que analisa a foto da peça. A lojinha de teste do desenvolvimento
  // (index.html, com fotos de produtos de lojas) não fica pública: quem abre o endereço vai para o site.
  const compilado = path.join(RAIZ, '..', 'web', 'dist');
  if (exigirLoja) {
    // O widget fica só 5 min no cache do navegador (depois confere pelo ETag, sem baixar de novo
    // se não mudou): cada atualização chega às lojas em minutos. Os modelos de IA mudam pouco.
    app.use('/widget', express.static(path.join(compilado, 'widget'), { maxAge: '5m' }));
    app.use('/mediapipe', express.static(path.join(compilado, 'mediapipe'), { maxAge: '1h' }));
    const siteDaMarca = process.env.SITE_URL || 'https://vestiia.com.br';
    app.get('/', (req, res) => res.redirect(302, siteDaMarca));
  } else if (fs.existsSync(compilado)) app.use(express.static(compilado));

  return app;
}
