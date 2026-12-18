// Peças largas ou compridas (pantalona, vestido, saia, macacão...): o FASHN as "aperta" no
// contorno do corpo, então elas vão para o motor de peças largas (FLUX). Decide pelo tipo e
// pelo nome do produto, que a loja já cadastra.
const PALAVRAS = [
  'vestido', 'saia', 'macacao', 'macaquinho', 'jardineira', 'pantalona', 'pantacourt', 'wide', 'flare',
  'oversized', 'oversize', 'ampla', 'amplo', 'larga', 'largo', 'rodada', 'rodado', 'plissada', 'plissado',
  'kimono', 'quimono', 'bata', 'tunica', 'chemise', 'saida de praia', 'kaftan', 'cafta',
];
const normalizar = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
const REGEX = new RegExp(`\\b(${PALAVRAS.join('|')})s?\\b`);

/** @param {string} nome nome do produto  @param {'upper'|'lower'|'overall'} tipo */
export function pecaLarga(nome, tipo) {
  return tipo === 'overall' || REGEX.test(normalizar(nome));
}
