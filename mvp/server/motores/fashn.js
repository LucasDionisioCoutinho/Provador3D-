// Motor C: FASHN v1.6 no fal.ai. Modelo de difusão feito para provador de e-commerce:
// mantém rosto, corpo, pose e fundo da cliente e preserva estampa, logo e texto da peça.
// Aceita a peça em fundo liso OU vestida num modelo (garment_photo_type: auto), o que
// serve para lojas que só têm foto de produto com modelo.
// Custo: ~US$ 0,075 por imagem (dez/2026). Chave em https://fal.ai/dashboard/keys
import { ErroMotor } from './erros.js';

const URL_FAL = process.env.FASHN_URL || 'https://fal.run/fal-ai/fashn/tryon/v1.6';
// performance (~5 s), balanced (~8 s) ou quality (~12-17 s). Para parecer real, quality.
const MODO = process.env.FASHN_MODO || 'quality';
const CATEGORIA = { upper: 'tops', lower: 'bottoms', overall: 'one-pieces' };

/**
 * @param {Buffer} fotoPessoa JPEG já normalizado
 * @param {Buffer} fotoRoupa  JPEG da peça (fundo liso ou vestida num modelo)
 * @param {{tipo?: 'upper'|'lower'|'overall', fotoPeca?: 'auto'|'model'|'flat-lay', signal?: AbortSignal}} opcoes
 * @returns {Promise<Buffer>} imagem pronta
 */
export async function provar(fotoPessoa, fotoRoupa, { tipo, fotoPeca = 'auto', signal } = {}) {
  const chave = process.env.FAL_KEY;
  if (!chave) throw new ErroMotor('config', 'O provador não está configurado.', 'FAL_KEY ausente');

  const corpo = {
    model_image: `data:image/jpeg;base64,${fotoPessoa.toString('base64')}`,
    garment_image: `data:image/jpeg;base64,${fotoRoupa.toString('base64')}`,
    category: CATEGORIA[tipo] || 'auto',
    mode: MODO,
    garment_photo_type: fotoPeca,
    // true (padrão) = a peça pode ser mais larga/comprida que a roupa da foto. Testado em
    // dez/2026: desligar (FASHN_SEGMENTACAO_LIVRE=0) não evitou invenções e piorou o rosto.
    segmentation_free: process.env.FASHN_SEGMENTACAO_LIVRE !== '0',
    moderation_level: 'conservative',
    num_samples: 1,
    seed: 42, // mesmo pedido, mesmo resultado
    output_format: 'jpeg',
    sync_mode: true, // a imagem volta direto e não fica no histórico do fal
  };

  let r;
  try {
    r = await fetch(URL_FAL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Key ${chave}` },
      body: JSON.stringify(corpo),
      signal,
    });
  } catch (e) {
    if (signal?.aborted) throw signal.reason;
    throw new ErroMotor('indisponivel', 'O provador está fora do ar agora. Tente de novo mais tarde.', e.message);
  }
  corpo.model_image = corpo.garment_image = null; // solta as imagens em base64

  const json = await r.json().catch(() => ({}));
  const msg = JSON.stringify(json?.detail ?? json?.error ?? json).slice(0, 300);
  if (r.status === 401 || r.status === 403)
    throw new ErroMotor('config', 'O provador não está configurado.', `chave recusada (${r.status}): confira FAL_KEY. ${msg}`);
  if (r.status === 402 || /balance|billing|credit|exhausted/i.test(msg))
    throw new ErroMotor('config', 'O provador não está configurado.', `sem saldo no fal.ai: ${msg}`);
  if (r.status === 429 || r.status === 503)
    throw new ErroMotor('lotado', 'O provador está com muita procura agora. Tente de novo em alguns minutos.', msg);
  if (r.status === 422 || r.status === 400) {
    if (/pose|person|human|body|detect/i.test(msg))
      throw new ErroMotor('recusado', 'Não encontramos uma pessoa bem visível na foto. Envie uma foto de frente, do quadril para cima ou de corpo inteiro.', msg);
    if (/nsfw|moderat|safety|content/i.test(msg))
      throw new ErroMotor('recusado', 'O provador recusou esta foto. Tente uma foto de frente, com roupa, em lugar claro.', msg);
    throw new ErroMotor('falha', 'Não conseguimos gerar a imagem. Tente outra foto ou outra peça.', `HTTP ${r.status} ${msg}`);
  }
  if (!r.ok) throw new ErroMotor('falha', 'Não conseguimos gerar a imagem. Tente outra foto ou outra peça.', `HTTP ${r.status} ${msg}`);

  const url = json.images?.[0]?.url;
  if (!url) throw new ErroMotor('falha', 'O motor não devolveu imagem.', msg);
  if (url.startsWith('data:')) return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');

  // Se o fal devolver uma URL em vez de data URI, baixa a imagem.
  const img = await fetch(url, { signal }).catch((e) => {
    if (signal?.aborted) throw signal.reason;
    throw new ErroMotor('falha', 'Não conseguimos baixar a imagem pronta.', e.message);
  });
  if (!img.ok) throw new ErroMotor('falha', 'Não conseguimos baixar a imagem pronta.', `HTTP ${img.status}`);
  return Buffer.from(await img.arrayBuffer());
}

export const nome = `FASHN v1.6 (${MODO})`;
export const provedor = 'FASHN AI, via fal.ai';
