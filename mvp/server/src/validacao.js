// Validação da foto no servidor. Repete as regras do front (nunca confiar só no navegador)
// e acrescenta checagens que dependem de decodificar a imagem.
import sharp from 'sharp';

export const LIMITE_BYTES = 5 * 1024 * 1024;
const LADO_MAXIMO = Number(process.env.FOTO_MAX_PX || 1536);
const LADO_MINIMO = 400; // px no menor lado
const BRILHO_MINIMO = 55; // média de luminância 0-255
const BRILHO_MAXIMO = 235;

export class ErroFoto extends Error {
  constructor(codigo, mensagem, status = 422) { super(mensagem); this.codigo = codigo; this.status = status; }
}

export function tipoPelosBytes(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  return null;
}

/**
 * Confere a foto e devolve um JPEG normalizado (girado pelo EXIF, sem metadados como GPS,
 * no máximo FOTO_MAX_PX, padrão 1536 px: o FASHN gera em 864x1296) para mandar ao motor.
 */
export async function validarFoto(buf) {
  if (!buf?.length) throw new ErroFoto('sem_foto', 'Envie uma foto.', 400);
  if (buf.length > LIMITE_BYTES) throw new ErroFoto('grande_demais', 'A foto passa de 5 MB. Envie uma foto menor.', 413);
  if (!tipoPelosBytes(buf)) throw new ErroFoto('formato', 'Formato não aceito. Envie uma foto JPG ou PNG.', 415);

  let img, meta;
  try {
    img = sharp(buf, { failOn: 'error' }).rotate();
    meta = await img.metadata();
  } catch {
    throw new ErroFoto('corrompida', 'Não conseguimos abrir esta foto. Tente outra.', 415);
  }
  const lados = meta.orientation >= 5 ? [meta.height, meta.width] : [meta.width, meta.height];
  if (Math.min(...lados) < LADO_MINIMO)
    throw new ErroFoto('pequena', `A foto tem resolução baixa demais (mínimo ${LADO_MINIMO} px no menor lado).`);

  const { channels } = await img.clone().resize(256, 256, { fit: 'inside' }).grayscale().stats();
  const brilho = channels[0].mean;
  if (brilho < BRILHO_MINIMO) throw new ErroFoto('escura', 'A foto está escura demais. Tire outra num lugar bem iluminado.');
  if (brilho > BRILHO_MAXIMO) throw new ErroFoto('clara', 'A foto está clara demais (estourada). Tire outra sem luz direta na câmera.');

  return img.resize(LADO_MAXIMO, LADO_MAXIMO, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 90 }).toBuffer();
}
