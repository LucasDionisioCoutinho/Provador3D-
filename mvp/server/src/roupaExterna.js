// Foto da peça vinda direto da página da loja (Nuvemshop, Shopify, WooCommerce...), sem catálogo manual.
// Por segurança, só baixa de domínios liberados, só HTTPS, sem seguir redirecionamentos,
// com limite de tamanho e de tempo: ninguém consegue usar o provador para buscar outra coisa.
import sharp from 'sharp';

const LIMITE_BYTES = 8 * 1024 * 1024;
const TIMEOUT_MS = 10000;
const TIPOS = new Set(['upper', 'lower', 'overall']);
const cache = new Map(); // url -> Buffer (JPEG pronto para o motor)
const CACHE_MAX = 200;

export class ErroRoupa extends Error {
  constructor(mensagem, status = 400) { super(mensagem); this.status = status; }
}

// CDNs de imagem das plataformas de loja mais usadas no Brasil (e seus subdomínios). Além
// deles, vale o próprio site da loja (os domínios do cadastro) e os domínios em ajustes.imagens.
export const CDNS_DE_LOJA = [
  'mitiendanube.com', 'nuvemshop.com.br', // Nuvemshop
  'cdn.shopify.com', 'shopifycdn.com', // Shopify (lojas novas também servem pelo próprio domínio, /cdn/shop/)
  'vteximg.com.br', 'vtexassets.com', 'vtexcommercestable.com.br', // VTEX
  'tcdn.com.br', // Tray
  'awsli.com.br', // Loja Integrada
  'wixstatic.com', // Wix
  'wp.com', // WordPress/WooCommerce com o CDN do Jetpack
  'yampi.me', 'yampi.io', // Yampi
  'dooca.store', 'bagypro.com', // Bagy
  'magazord.com.br', // Magazord
  'res.cloudinary.com', 'imgix.net', // CDNs de imagem usados por sites próprios
];

/** Domínios de imagem aceitos (e seus subdomínios): IMAGENS_PERMITIDAS substitui a lista padrão. */
function dominiosPermitidos() {
  const env = process.env.IMAGENS_PERMITIDAS;
  return (env ? env.split(',') : CDNS_DE_LOJA).map((s) => s.trim().toLowerCase()).filter(Boolean);
}

/**
 * A URL pode ser baixada? Só HTTPS, sem usuário, senha ou porta, e de um domínio liberado:
 * os CDNs de loja ou `extras` (o site da loja que pediu a prova e os domínios dos ajustes dela).
 */
export function urlPermitida(texto, extras = []) {
  let url;
  try { url = new URL(texto); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  if (/^[\d.]+$|^\[|^localhost$|\.local$|\.internal$/.test(host)) return null; // nada de IP ou rede interna
  return [...dominiosPermitidos(), ...extras].some((d) => host === d || host.endsWith('.' + d)) ? url : null;
}

export function tipoValido(tipo) {
  return TIPOS.has(tipo) ? tipo : null;
}

/** Baixa a foto da peça e devolve um JPEG em fundo branco, no máximo 1536 px. */
export async function baixarRoupa(texto, extras = []) {
  const url = urlPermitida(texto, extras);
  if (!url) throw new ErroRoupa('Esta peça não pode ser provada aqui.');
  const chave = url.href;
  if (cache.has(chave)) return cache.get(chave);

  let r;
  try {
    r = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new ErroRoupa('Não conseguimos carregar a foto desta peça. Tente de novo.', 502);
  }
  if (!r.ok) throw new ErroRoupa('Não conseguimos carregar a foto desta peça. Tente de novo.', 502);
  if (!/^image\//.test(r.headers.get('content-type') || '')) throw new ErroRoupa('A foto desta peça não é uma imagem válida.', 502);
  if (Number(r.headers.get('content-length') || 0) > LIMITE_BYTES) throw new ErroRoupa('A foto desta peça é grande demais.', 502);

  const partes = [];
  let total = 0;
  for await (const parte of r.body) {
    total += parte.length;
    if (total > LIMITE_BYTES) throw new ErroRoupa('A foto desta peça é grande demais.', 502);
    partes.push(parte);
  }
  let jpeg;
  try {
    jpeg = await sharp(Buffer.concat(partes)).flatten({ background: '#ffffff' })
      .resize(1536, 1536, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 92 }).toBuffer();
  } catch {
    throw new ErroRoupa('A foto desta peça não é uma imagem válida.', 502);
  }
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(chave, jpeg);
  return jpeg;
}
