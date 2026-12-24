// Limite de provas por visitante por dia, só em memória.
// Chave do visitante = id aleatório que o widget guarda no navegador (cabeçalho X-Visitante).
// Como esse id pode ser apagado, há também um teto por IP, mais alto, para barrar abuso.
// Nada é gravado em disco; IP e id viram um hash com sal que muda todo dia.
import crypto from 'node:crypto';

const POR_VISITANTE = Number(process.env.LIMITE_DIARIO || 10);
const POR_IP = Number(process.env.LIMITE_DIARIO_IP || 30);
// Demonstração do site (vestiia.com.br): quem paga é a Vestiia, então o limite é bem menor,
// e há um teto do dia somando todo mundo.
export const LIMITES_DEMO = {
  POR_VISITANTE: Number(process.env.DEMO_LIMITE || 2),
  POR_IP: Number(process.env.DEMO_LIMITE_IP || 4),
  TETO_DIA: Number(process.env.DEMO_TETO_DIA || 40),
};

let dia = '';
let sal = '';
let contagem = new Map();

function hoje() {
  const d = new Date().toISOString().slice(0, 10);
  if (d !== dia) { dia = d; sal = crypto.randomBytes(16).toString('hex'); contagem = new Map(); }
}
const hash = (s) => crypto.createHash('sha256').update(sal + s).digest('hex').slice(0, 16);

/**
 * Chaves do limite. Com várias lojas, cada loja tem sua própria contagem por cliente.
 * `limites` troca os números (a demonstração usa LIMITES_DEMO, que também tem o teto do dia).
 */
export function chaves(req, loja = '', limites = LIMITES) {
  hoje();
  const visitante = String(req.get('X-Visitante') || '').slice(0, 64);
  const k = { v: 'v:' + hash(loja + '|' + (visitante || req.ip)), ip: 'i:' + hash(loja + '|' + req.ip), lim: limites };
  if (limites.TETO_DIA) k.g = 'g:' + loja;
  return k;
}

const usadas = (c) => contagem.get(c) || 0;
const contas = (k) => [k.v, k.ip, k.g].filter(Boolean);

/** Provas que a pessoa ainda pode fazer hoje (0 também quando o teto do dia acabou). */
export function restantes(k) {
  hoje();
  const lim = k.lim || LIMITES;
  const sobra = [lim.POR_VISITANTE - usadas(k.v), lim.POR_IP - usadas(k.ip)];
  if (k.g) sobra.push(lim.TETO_DIA - usadas(k.g));
  return Math.max(0, Math.min(...sobra));
}

/** O que acabou: 'teto' (o do dia, de todo mundo) ou 'pessoa'. null se ainda pode. */
export function motivo(k) {
  if (restantes(k) > 0) return null;
  return k.g && usadas(k.g) >= k.lim.TETO_DIA ? 'teto' : 'pessoa';
}

/** Reserva uma prova. Devolve false se o limite acabou. */
export function reservar(k) {
  if (restantes(k) <= 0) return false;
  for (const c of contas(k)) contagem.set(c, usadas(c) + 1);
  return true;
}

/** Devolve a prova quando a falha não foi culpa da cliente (motor lotado, fora do ar, timeout). */
export function devolver(k) {
  for (const c of contas(k)) contagem.set(c, Math.max(0, (contagem.get(c) || 1) - 1));
}

export const LIMITES = { POR_VISITANTE, POR_IP };
