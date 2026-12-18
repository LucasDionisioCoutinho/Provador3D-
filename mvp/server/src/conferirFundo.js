// Confere se a IA manteve o cenário da foto da cliente. Alguns modelos (o FLUX, por exemplo)
// às vezes trocam o fundo pelo da foto da loja ou colam pedaços da modelo da loja. Nesses casos
// a borda da imagem (topo e laterais, onde normalmente só há cenário) muda muito.
import sharp from 'sharp';

const LARGURA = 48;
// Diferença média (0 a 255) acima da qual consideramos que o cenário foi trocado.
// Calibrado em dez/2026 com 11 resultados reais: cenário mantido deu de 1,6 a 7,5; trocado, 55 e 59.
export const LIMITE_FUNDO = Number(process.env.LIMITE_FUNDO || 22);

async function miniatura(imagem, altura) {
  return sharp(imagem).rotate().resize(LARGURA, altura, { fit: 'fill' }).removeAlpha().raw().toBuffer();
}

/** Diferença média das bordas (topo 15% e laterais 12%) entre a foto original e o resultado. */
export async function diferencaDoFundo(original, resultado) {
  const { width: w, height: h } = await sharp(original).rotate().metadata();
  const altura = Math.max(8, Math.round((LARGURA * h) / w));
  const [a, b] = await Promise.all([miniatura(original, altura), miniatura(resultado, altura)]);
  const topo = Math.round(altura * 0.15), lateral = Math.round(LARGURA * 0.12);
  let soma = 0, n = 0;
  for (let y = 0; y < altura; y++) {
    for (let x = 0; x < LARGURA; x++) {
      if (y >= topo && x >= lateral && x < LARGURA - lateral) continue; // miolo: onde a pessoa está
      const i = (y * LARGURA + x) * 3;
      soma += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
      n += 3;
    }
  }
  return soma / n;
}

export async function fundoMudou(original, resultado) {
  return (await diferencaDoFundo(original, resultado)) > LIMITE_FUNDO;
}
