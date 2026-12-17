// Motor de teste: não usa IA. Cola a peça sobre o peito da foto, para desenvolver e testar
// a tela sem gastar cota. Use MOTOR=teste.
import sharp from 'sharp';

export async function provar(fotoPessoa, fotoRoupa, { signal } = {}) {
  await new Promise((ok) => setTimeout(ok, Number(process.env.TESTE_ATRASO_MS || 800)));
  signal?.throwIfAborted();
  const { width, height } = await sharp(fotoPessoa).metadata();
  const peca = await sharp(fotoRoupa).resize(Math.round(width * 0.45)).png().toBuffer();
  const faixa = Buffer.from(`<svg width="${width}" height="40"><rect width="100%" height="100%" fill="#0f766e"/><text x="12" y="27" font-size="20" fill="#fff" font-family="sans-serif">MODO DE TESTE (sem IA)</text></svg>`);
  return sharp(fotoPessoa)
    .composite([{ input: peca, top: Math.round(height * 0.22), left: Math.round(width * 0.275), blend: 'multiply' }, { input: faixa, top: 0, left: 0 }])
    .jpeg().toBuffer();
}

export const nome = 'Teste (sem IA)';
export const provedor = 'nenhum: modo de teste';
