// Motor D: FLUX Virtual Try-On Pro no fal.ai. Usado para peças largas e compridas (pantalona,
// vestido, saia, macacão): nos testes de dez/2026 foi o único que manteve a perna larga e o
// comprimento até o chão; o FASHN "aperta" essas peças no contorno do corpo.
// Cuidados aprendidos nos testes:
//  - a foto da peça deve ter só a roupa: com o rosto/pés da modelo da loja, ele às vezes copia
//    o calçado ou cola a cabeça dela (o widget manda onde cortar; veja app.js);
//  - o texto precisa ser neutro: citar "óculos" ou "cinto" faz ele inventar ou tirar essas coisas;
//  - às vezes troca o cenário: o app confere o fundo e tenta de novo (conferirFundo.js).
// Custo: ~US$ 0,05 a 0,06 por imagem (cobrado por megapixel). Saída: até 1024 px de altura.
import sharp from 'sharp';
import { chamarFal, dataUri } from './fal.js';

const URL_FLUX = process.env.FLUX_URL || 'https://fal.run/fal-ai/flux-pro/v1/vto';

// Reduz para no máximo `mp` megapixels (limites do modelo: pessoa 2 MP, peça 1 MP).
async function ate(jpeg, mp) {
  const { width: w, height: h } = await sharp(jpeg).metadata();
  const escala = Math.min(1, Math.sqrt((mp * 1e6) / (w * h)));
  if (escala === 1) return jpeg;
  return sharp(jpeg).resize(Math.floor(w * escala), Math.floor(h * escala)).jpeg({ quality: 92 }).toBuffer();
}

export function textoDoPedido(nomePeca) {
  const peca = nomePeca ? `Garment: "${String(nomePeca).slice(0, 120)}". ` : '';
  return `${peca}Dress the person in exactly this garment, with the same cut, length, width and silhouette shown in the garment image: if the trousers or skirt are wide or long there, they stay wide or long. Change only the clothing: the person wears this garment instead of their current outfit. Everything else in the person photo stays exactly as it is: face, hair, body, pose, hands, anything they hold or carry, their shoes, the background, the floor and the lighting. Do not add or remove anything else.`;
}

/**
 * @param {Buffer} fotoPessoa JPEG já normalizado
 * @param {Buffer} fotoRoupa  JPEG da peça, de preferência só a roupa (sem rosto e pés da modelo)
 * @param {{nome?: string, seed?: number, signal?: AbortSignal}} opcoes
 */
export async function provar(fotoPessoa, fotoRoupa, { nome: nomePeca, seed = 42, signal } = {}) {
  const [pessoa, roupa] = await Promise.all([ate(fotoPessoa, 1.9), ate(fotoRoupa, 0.95)]);
  return chamarFal(URL_FLUX, {
    prompt: textoDoPedido(nomePeca),
    human_image_url: dataUri(pessoa),
    garment_image_url: dataUri(roupa),
    seed,
    output_format: 'jpeg',
    sync_mode: true, // a imagem volta direto e não fica no histórico do fal
    enable_safety_checker: true,
  }, signal);
}

export const nome = 'FLUX Try-On Pro';
export const provedor = 'FLUX (Black Forest Labs), via fal.ai';
// O app confere o cenário do resultado deste motor e tenta de novo se mudou.
export const confereFundo = true;
