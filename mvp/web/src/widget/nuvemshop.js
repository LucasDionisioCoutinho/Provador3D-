// Lê a peça da página de produto de uma loja Nuvemshop e decide se dá para provar.
// Não precisa de acesso à loja: usa só o que a própria página pública mostra
// (o objeto LS.product, as fotos de cada variação, a foto og:image e o botão "Comprar").

const sem = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

// Palavras do nome do produto. Vale a primeira que aparece ("Calça Moletom" é calça;
// "Moletom Canguru" é parte de cima).
const PALAVRAS = [
  // fora do provador: calçados e acessórios
  ['fora', ['tenis', 'chuteira', 'meia', 'meiao', 'bone', 'bola', 'mochila', 'bolsa', 'chinelo', 'sandalia', 'luva', 'caneleira',
    'garrafa', 'squeeze', 'carteira', 'cinto', 'oculos', 'relogio', 'touca', 'gorro', 'necessaire', 'pochete', 'viseira',
    'kit', 'conjunto']],
  ['overall', ['vestido', 'macacao', 'macaquinho']],
  ['lower', ['bermuda', 'short', 'shorts', 'calca', 'jogger', 'legging', 'saia', 'sunga']],
  ['upper', ['camisa', 'camiseta', 'regata', 'blusa', 'polo', 'jaqueta', 'moletom', 'casaco', 'corta-vento', 'corta vento',
    'agasalho', 'cropped', 'top', 'colete', 'camisete', 't-shirt', 'tshirt', 'sueter', 'cardigan', 'jersey', 'blusao', 'anorak']],
];

// Peça infantil fica fora em qualquer posição do nome: não pedimos foto de criança.
const INFANTIL = ['infantil', 'kids', 'kid', 'juvenil', 'baby', 'bebe', 'menino', 'menina'];

/** 'upper' | 'lower' | 'overall' | null (não é roupa que dá para provar). Exportada para teste. */
export function tipoPeloNome(nome) {
  const n = ` ${sem(nome).replace(/[^a-z0-9-]+/g, ' ')} `;
  if (INFANTIL.some((p) => n.includes(` ${p} `))) return null;
  let melhor = null;
  for (const [tipo, lista] of PALAVRAS) {
    for (const p of lista) {
      const i = n.indexOf(` ${p} `);
      if (i >= 0 && (!melhor || i < melhor.i)) melhor = { i, tipo };
    }
  }
  return melhor && melhor.tipo !== 'fora' ? melhor.tipo : null;
}

/** Troca o tamanho da imagem do CDN da Nuvemshop por 1024 px e força HTTPS. Exportada para teste. */
export function fotoGrande(url) {
  if (!url) return null;
  return url.replace(/^http:/, 'https:').replace(/-\d+-\d+\.(webp|jpe?g|png)(\?.*)?$/i, '-1024-1024.$1');
}

/**
 * Foto da variação escolhida (cor/tamanho) no bloco do produto, ou null. Muitas lojas usam
 * como primeira foto uma de todas as cores juntas; a da variação mostra só a peça certa.
 */
export function fotoDaVariacao(doc = document) {
  const bloco = doc.querySelector('[data-store="product-buy-button"]')?.closest('[data-variants]');
  if (!bloco) return null;
  let variacoes;
  try { variacoes = JSON.parse(bloco.dataset.variants); } catch { return null; }
  if (!Array.isArray(variacoes)) return null;
  const escolhas = {};
  for (const s of bloco.querySelectorAll('select[name^="variation["]')) {
    const i = s.name.match(/\[(\d+)\]/)?.[1];
    if (i != null) escolhas[`option${i}`] = s.value;
  }
  const v = variacoes.find((x) => Object.entries(escolhas).every(([k, valor]) => x[k] === valor));
  return v?.image_url ? fotoGrande(v.image_url.replace(/^\/\//, 'https://')) : null;
}

/** A peça desta página, ou null se não for página de produto de roupa. */
export function pecaDaPagina(doc = document, win = window) {
  const nome = win.LS?.product?.name;
  if (!nome) return null;
  const tipo = tipoPeloNome(nome);
  if (!tipo) return null;
  const og = doc.querySelector('meta[property="og:image"]')?.content;
  const url = fotoDaVariacao(doc) || fotoGrande(og);
  if (!url) return null;
  return { id: `nuvemshop-${win.LS.product.id}`, nome, tipo, url, imagem: url };
}

/**
 * Onde pôr o botão: logo abaixo do bloco do "Comprar". Em vários temas o "Comprar" fica numa
 * linha junto com a quantidade (".product-actions"); dentro dessa linha o nosso botão esticaria
 * e passaria por cima do resto, então ele vai depois da linha inteira.
 */
export function lugarDoBotao(doc = document) {
  const comprar = doc.querySelector('[data-store="product-buy-button"]');
  if (!comprar) return null;
  return comprar.closest('.buy-button-container')
    || comprar.closest('.product-actions')
    || comprar.closest('[data-block-type="product-buy-button"]')
    || comprar;
}
