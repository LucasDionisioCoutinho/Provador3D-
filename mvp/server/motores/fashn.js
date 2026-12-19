// Motor C: FASHN v1.6 no fal.ai. Modelo de difusão feito para provador de e-commerce:
// mantém rosto, corpo, pose e fundo da cliente e preserva estampa, logo e texto da peça.
// Aceita a peça em fundo liso OU vestida num modelo (garment_photo_type: auto), o que
// serve para lojas que só têm foto de produto com modelo.
// Custo: ~US$ 0,075 por imagem (dez/2026). Chave em https://fal.ai/dashboard/keys
import { chamarFal, dataUri } from './fal.js';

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
  return chamarFal(URL_FAL, {
    model_image: dataUri(fotoPessoa),
    garment_image: dataUri(fotoRoupa),
    category: CATEGORIA[tipo] || 'auto',
    mode: MODO,
    garment_photo_type: fotoPeca,
    // true = veste por cima, sem apagar a roupa da foto; false = apaga a roupa antes.
    // Peça inteira usa false. Testes de dez/2026 (Be Moon, foto de calça jeans larga):
    // macacão longo saiu fiel com false; macaquinho com true deixou a calça jeans por baixo
    // (com false as pernas saíram certas). Meia-calça preta também sobrava com true.
    // Nas outras peças fica true: false piorou o rosto num teste com o macacão largo.
    // O decote em V aberto no macaquinho de zíper saiu com true e com false: não é esta opção.
    segmentation_free: process.env.FASHN_SEGMENTACAO_LIVRE ? process.env.FASHN_SEGMENTACAO_LIVRE !== '0' : tipo !== 'overall',
    moderation_level: 'conservative',
    num_samples: 1,
    seed: 42, // mesmo pedido, mesmo resultado
    output_format: 'jpeg',
    sync_mode: true, // a imagem volta direto e não fica no histórico do fal
  }, signal);
}

export const nome = `FASHN v1.6 (${MODO})`;
export const provedor = 'FASHN AI, via fal.ai';
