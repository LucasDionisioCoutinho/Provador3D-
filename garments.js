// Catálogo: fotos reais da loja, com o fundo removido (PNG transparente).
// As "âncoras" dizem, em pixels da imagem da peça, onde ficam as articulações do corpo:
//   top/bottom: ponto médio entre os ombros/quadris/joelhos que a peça deve cobrir
//   refWidth: distância entre as duas articulações de cima (ex.: ombro a ombro) no tamanho certo
// SUPOSIÇÃO: âncoras medidas a olho nestas duas fotos. Numa loja real seriam marcadas
// uma vez no cadastro de cada produto (ou calculadas por um modelo de pontos-chave de roupa).

export const SIZES = ['P', 'M', 'G', 'GG'];

export const CATALOG = [
  {
    id: 'camiseta-branca', name: 'Camiseta branca NY', price: 149.9, img: 'produtos/camiseta.png',
    description: 'white short sleeve crew neck t-shirt, regular fit, straight even hem ending at the waist, small navy NY logo on the chest',
    slot: 'top', category: 'tops',
    fit: { from: 'shoulders', to: 'hips', top: [259, 85], bottom: [259, 560], refWidth: 255 },
  },
  {
    id: 'bermuda-preta', name: 'Bermuda cargo preta', price: 129.9, img: 'produtos/bermuda.png',
    description: 'black cargo shorts with elastic waistband',
    slot: 'bottom', category: 'bottoms',
    fit: { from: 'hips', to: 'knees', top: [332, 93], bottom: [332, 558], refWidth: 230 },
  },
];

// Estimativa de tamanho pela altura e peso.
// SUPOSIÇÃO: tabela genérica unissex. Deve ser trocada pela tabela de medidas da loja.
export function sizeFromBody(heightCm, weightKg) {
  if (!heightCm || !weightKg) return null;
  const score = weightKg - (heightCm - 170) * 0.5;
  return score < 62 ? 'P' : score < 75 ? 'M' : score < 88 ? 'G' : 'GG';
}

// Como a peça veste conforme a diferença entre o tamanho da peça e o da pessoa.
// d < 0: peça menor que a pessoa (aperta); d > 0: maior (folga).
export function fitFor(d) {
  const table = {
    '-3': { label: 'Muito apertada', tone: 'bad', w: 0.9, h: 0.88, strain: 1 },
    '-2': { label: 'Muito apertada', tone: 'bad', w: 0.93, h: 0.92, strain: 0.8 },
    '-1': { label: 'Apertada', tone: 'warn', w: 0.97, h: 0.96, strain: 0.45 },
    '0': { label: 'Caimento ideal', tone: 'ok', w: 1, h: 1, strain: 0 },
    '1': { label: 'Folgada', tone: 'warn', w: 1.1, h: 1.06, strain: 0 },
    '2': { label: 'Bem larga', tone: 'bad', w: 1.2, h: 1.12, strain: 0 },
    '3': { label: 'Muito larga', tone: 'bad', w: 1.3, h: 1.18, strain: 0 },
  };
  return table[String(Math.max(-3, Math.min(3, d)))];
}
