// Limite de provas por visitante por dia, só em memória.
// Chave do visitante = id aleatório que o widget guarda no navegador (cabeçalho X-Visitante).
// Como esse id pode ser apagado, há também um teto por IP, mais alto, para barrar abuso.
// Nada é gravado em disco; IP e id viram um hash com sal que muda todo dia.
import crypto from 'node:crypto';

const POR_VISITANTE = Number(process.env.LIMITE_DIARIO || 5);
const POR_IP = Number(process.env.LIMITE_DIARIO_IP || 30);

let dia = '';
let sal = '';
let contagem = new Map();

function hoje() {
  const d = new Date().toISOString().slice(0, 10);
  if (d !== dia) { dia = d; sal = crypto.randomBytes(16).toString('hex'); contagem = new Map(); }
}
const hash = (s) => crypto.createHash('sha256').update(sal + s).digest('hex').slice(0, 16);

/** Chaves do limite. Com várias lojas, cada loja tem sua própria contagem por cliente. */
export function chaves(req, loja = '') {
  hoje();
  const visitante = String(req.get('X-Visitante') || '').slice(0, 64);
  return { v: 'v:' + hash(loja + '|' + (visitante || req.ip)), ip: 'i:' + hash(loja + '|' + req.ip) };
}

export function restantes(k) {
  hoje();
  return Math.max(0, Math.min(POR_VISITANTE - (contagem.get(k.v) || 0), POR_IP - (contagem.get(k.ip) || 0)));
}

/** Reserva uma prova. Devolve false se o limite acabou. */
export function reservar(k) {
  if (restantes(k) <= 0) return false;
  contagem.set(k.v, (contagem.get(k.v) || 0) + 1);
  contagem.set(k.ip, (contagem.get(k.ip) || 0) + 1);
  return true;
}

/** Devolve a prova quando a falha não foi culpa da cliente (motor lotado, fora do ar, timeout). */
export function devolver(k) {
  for (const c of [k.v, k.ip]) contagem.set(c, Math.max(0, (contagem.get(c) || 1) - 1));
}

export const LIMITES = { POR_VISITANTE, POR_IP };
