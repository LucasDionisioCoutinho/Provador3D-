import express from 'express';
import multer from 'multer';
import sharp from 'sharp';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { escolherMotor } from '../motores/index.js';
import { ErroMotor } from '../motores/erros.js';
import { validarFoto, ErroFoto, LIMITE_BYTES } from './validacao.js';
import * as limite from './limite.js';
import { criarFila, FilaCheia } from './fila.js';
import { baixarRoupa, urlPermitida, tipoValido, ErroRoupa } from './roupaExterna.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLICO = path.join(RAIZ, 'public');
const catalogo = JSON.parse(fs.readFileSync(path.join(RAIZ, 'catalogo.json'), 'utf8'));

// Log sem imagem e sem IP: só rota, status, tempo e tipo de erro.
const log = (...a) => console.log(new Date().toISOString(), ...a);

/** Cria o app. `opcoes.motor` permite trocar o motor em testes. */
export function criarApp(opcoes = {}) {
  const motor = opcoes.motor || escolherMotor(opcoes.nomeMotor);
  const TIMEOUT_MS = Number(opcoes.timeoutMs ?? process.env.TIMEOUT_MS ?? 60000);
  const fila = criarFila({
    concorrencia: Number(opcoes.concorrencia ?? process.env.FILA_CONCORRENCIA ?? 1),
    maximo: Number(opcoes.filaMax ?? process.env.FILA_MAX ?? 5),
  });
  const origens = (process.env.ORIGENS_PERMITIDAS || '*').split(',').map((s) => s.trim());
  const cacheRoupas = new Map();

  const app = express();
  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY) app.set('trust proxy', process.env.TRUST_PROXY);

  // CORS: o widget roda no domínio da loja e chama esta API.
  app.use((req, res, next) => {
    const origem = req.get('Origin');
    if (origem && (origens.includes('*') || origens.includes(origem))) {
      res.set('Access-Control-Allow-Origin', origens.includes('*') ? '*' : origem);
      res.set('Vary', 'Origin');
      res.set('Access-Control-Allow-Headers', 'Content-Type, X-Visitante');
      res.set('Access-Control-Expose-Headers', 'X-Provas-Restantes, X-Motor, X-Tempo-Ms');
      // Chrome: um site público (a loja) chamando um servidor local/da rede pede esta permissão.
      if (req.get('Access-Control-Request-Private-Network')) res.set('Access-Control-Allow-Private-Network', 'true');
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  app.get('/api/catalogo', (req, res) => res.json(catalogo.map(({ id, nome, imagem, tipo, preco }) => ({ id, nome, imagem, tipo, preco }))));
  app.get('/api/saude', (req, res) => res.json({ ok: true, motor: motor.nome, provedor: motor.provedor, fila: fila.tamanho, rodando: fila.ocupados }));
  app.get('/api/limite', (req, res) => res.json({ restantes: limite.restantes(limite.chaves(req)), porDia: limite.LIMITES.POR_VISITANTE }));
  app.use('/roupas', express.static(path.join(PUBLICO, 'roupas'), { maxAge: '1h' }));

  // A foto fica só na memória (memoryStorage): nunca vai para o disco.
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: LIMITE_BYTES, files: 1, fields: 5 } });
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

  app.post('/api/provar', receberFoto, async (req, res) => {
    const inicio = Date.now();
    const id = crypto.randomUUID().slice(0, 8);
    const k = limite.chaves(req);
    let foto = null, pronta = null, reservou = false;
    const responder = (status, corpo) => {
      res.set('X-Provas-Restantes', String(limite.restantes(k)));
      log(`[${id}] POST /api/provar ${status} ${Date.now() - inicio}ms${corpo?.erro ? ' erro=' + corpo.erro : ''}`);
      return res.status(status).json(corpo);
    };

    try {
      // A peça vem do catálogo (id) ou direto da página da loja (URL da foto + tipo).
      const externa = !!req.body?.roupaUrl;
      const item = externa
        ? (urlPermitida(req.body.roupaUrl) && tipoValido(req.body.tipo) ? { id: 'loja', tipo: req.body.tipo, fotoPeca: 'auto' } : null)
        : catalogo.find((r) => r.id === req.body?.roupa);
      if (!item) return responder(400, { erro: 'roupa', mensagem: externa ? 'Esta peça não pode ser provada aqui.' : 'Escolha uma peça do catálogo.' });

      foto = await validarFoto(req.file?.buffer);
      const roupa = externa ? await baixarRoupa(req.body.roupaUrl) : await imagemDaRoupa(item);

      if (!limite.reservar(k))
        return responder(429, { erro: 'limite', mensagem: `Você já fez ${limite.LIMITES.POR_VISITANTE} provas hoje. Volte amanhã para provar mais!` });
      reservou = true;

      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(new Error('timeout')), TIMEOUT_MS);
      try {
        pronta = await fila.entrar(() => motor.provar(foto, roupa, { tipo: item.tipo, fotoPeca: item.fotoPeca, signal: ctrl.signal }), ctrl.signal);
      } finally {
        clearTimeout(timer);
      }

      pronta = await sharp(pronta).jpeg({ quality: 90 }).toBuffer();
      res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store', 'X-Motor': motor.nome, 'X-Tempo-Ms': String(Date.now() - inicio), 'X-Provas-Restantes': String(limite.restantes(k)) });
      log(`[${id}] POST /api/provar 200 ${Date.now() - inicio}ms motor=${motor.nome}`);
      const enviada = pronta;
      res.on('finish', () => enviada.fill(0));
      return res.send(enviada);
    } catch (e) {
      if (e instanceof ErroFoto) return responder(e.status, { erro: e.codigo, mensagem: e.message });
      if (e instanceof ErroRoupa) return responder(e.status, { erro: 'roupa', mensagem: e.message });
      if (reservou) limite.devolver(k); // falha do motor não gasta prova da cliente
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

  // Serve a página de demonstração já compilada, se existir.
  const site = path.join(RAIZ, '..', 'web', 'dist');
  if (fs.existsSync(site)) app.use(express.static(site));

  return app;
}
