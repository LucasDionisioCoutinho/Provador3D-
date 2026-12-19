// Motor E: Nano Banana 3 (IA de imagem do Google) no fal.ai, comandado por texto.
// Nos testes de dez/2026 (Be Moon) acertou o que o FASHN e o FLUX (já removido) erravam: gola alta com zíper
// fechado, peça curta sobre calça comprida (some a calça antiga), canelado, rosto e cenário.
// O texto diz o que trocar e o que manter; dois cuidados vieram desses testes:
//  - "incluindo o calçado" fazia ela inventar um tênis da cor da peça: o calçado é da cliente;
//  - as unhas vermelhas da modelo da loja passavam para a cliente: mãos e unhas são da cliente;
//  - no look completo ela trazia a bolsa da modelo da loja: só a roupa vem da foto da loja.
// Custo: ~US$ 0,05 por imagem em 1K (cobrado por token; 2K custa ~50% a mais). Mesma FAL_KEY.
import sharp from 'sharp';
import { chamarFal, dataUri } from './fal.js';

const URL_FAL = process.env.NANOBANANA_URL || 'https://fal.run/google/nano-banana-3/edit';
const RESOLUCAO = process.env.NANOBANANA_RESOLUCAO || '1K';

// O que trocar, pelo tipo da peça. Peça inteira: o look da foto da loja (como a loja montou).
// Parte de cima ou de baixo: só essa peça; o resto da roupa da cliente fica.
// NANOBANANA_LOOK=completo troca o look inteiro da foto da loja em qualquer tipo de peça.
const TROCA = {
  overall: 'the complete outfit worn in image 2',
  upper: 'only the top (upper-body garment) worn in image 2; keep the clothing on the lower body from image 1',
  lower: 'only the bottom garment (trousers, shorts or skirt) worn in image 2; keep the top from image 1',
};

export function textoDoPedido(nomePeca, tipo) {
  const peca = nomePeca ? ` The product is "${String(nomePeca).slice(0, 120)}".` : '';
  const troca = process.env.NANOBANANA_LOOK === 'completo' ? TROCA.overall : TROCA[tipo] || TROCA.overall;
  return [
    `Image 1 is a photo of a customer. Image 2 is a store product photo.${peca}`,
    `Dress the customer from image 1 in ${troca}.`,
    'Reproduce the garment exactly as in image 2: same pieces, cut, length, neckline, collar, zipper and closures, sleeves, color, print and fabric texture. Do not redesign it.',
    'Remove the clothing from image 1 that the new garment replaces, so no part of it shows (for example, long trousers under a short garment).',
    'Keep everything else from image 1 exactly the same: face, hair, glasses, makeup, skin, body shape and proportions, pose, hands and nails, jewelry and anything the person holds or carries, their shoes, and the background, framing and lighting.',
    'Do not copy the face, hair, body, hands, nails or shoes of the model in image 2, and do not add any bag, jewelry, hat or other accessory from image 2: take only the clothing.',
    'Output one photorealistic photo of the customer.',
  ].join('\n');
}

// Proporções aceitas pelo modelo; escolhe a mais próxima da foto da cliente.
const PROPORCOES = { '1:1': 1, '5:4': 5 / 4, '4:5': 4 / 5, '4:3': 4 / 3, '3:4': 3 / 4, '3:2': 3 / 2, '2:3': 2 / 3, '16:9': 16 / 9, '9:16': 9 / 16 };
export async function proporcao(jpeg) {
  const { width: w, height: h } = await sharp(jpeg).metadata();
  if (!w || !h) return 'auto';
  return Object.entries(PROPORCOES).sort((a, b) => Math.abs(Math.log(a[1] / (w / h))) - Math.abs(Math.log(b[1] / (w / h))))[0][0];
}

/**
 * @param {Buffer} fotoPessoa JPEG já normalizado
 * @param {Buffer} fotoRoupa  JPEG da peça (vestida numa modelo ou em fundo liso)
 * @param {{nome?: string, tipo?: 'upper'|'lower'|'overall', seed?: number, signal?: AbortSignal}} opcoes
 * @returns {Promise<Buffer>} imagem pronta
 */
export async function provar(fotoPessoa, fotoRoupa, { nome, tipo, seed = 42, signal } = {}) {
  return chamarFal(URL_FAL, {
    prompt: textoDoPedido(nome, tipo),
    // A ordem importa: o texto chama a cliente de "image 1" e a peça de "image 2".
    image_urls: [dataUri(fotoPessoa), dataUri(fotoRoupa)],
    num_images: 1,
    seed,
    // Mesma proporção da foto da cliente ("auto" poderia seguir a foto da peça e cortar a cliente).
    aspect_ratio: await proporcao(fotoPessoa),
    resolution: RESOLUCAO,
    output_format: 'jpeg',
    safety_tolerance: '4',
    limit_generations: true,
    sync_mode: true, // a imagem volta direto e não fica no histórico do fal
  }, signal);
}

export const nome = 'Nano Banana 3';
export const provedor = 'Google (Nano Banana 3), via fal.ai';
// Pode mexer no cenário: o app confere o fundo e tenta de novo (conferirFundo.js).
export const confereFundo = true;
