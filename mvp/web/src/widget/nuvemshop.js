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
    'kit', 'conjunto',
    'shoe', 'sneaker', 'boot', 'sandal', 'slipper', 'sock', 'bag', 'backpack', 'hat', 'cap', 'beanie', 'belt', 'sunglasses',
    'watch', 'wallet', 'glove', 'scarf', 'bottle']],
  ['overall', ['vestido', 'macacao', 'macaquinho', 'dress', 'jumpsuit', 'romper', 'overall']],
  ['lower', ['bermuda', 'short', 'shorts', 'calca', 'jogger', 'legging', 'saia', 'sunga', 'pant', 'pants', 'trouser', 'jean', 'jeans', 'skirt']],
  ['upper', ['camisa', 'camiseta', 'regata', 'blusa', 'polo', 'jaqueta', 'moletom', 'casaco', 'corta-vento', 'corta vento',
    'agasalho', 'cropped', 'top', 'colete', 'camisete', 't-shirt', 'tshirt', 'sueter', 'cardigan', 'jersey', 'blusao', 'anorak',
    'shirt', 'tee', 'blouse', 'hoodie', 'sweatshirt', 'sweater', 'jacket', 'coat', 'tank', 'vest', 'pullover', 'polo']],
];

// Peça infantil fica fora em qualquer posição do nome: não pedimos foto de criança.
const INFANTIL = ['infantil', 'kids', 'kid', 'juvenil', 'baby', 'bebe', 'menino', 'menina', 'boy', 'boys', 'girl', 'girls', 'toddler'];

/** 'upper' | 'lower' | 'overall' | null (não é roupa que dá para provar). Exportada para teste. */
export function tipoPeloNome(nome) {
  const n = ` ${sem(nome).replace(/[^a-z0-9-]+/g, ' ')} `;
  if (INFANTIL.some((p) => n.includes(` ${p} `))) return null;
  let melhor = null;
  for (const [tipo, lista] of PALAVRAS) {
    for (const p of lista) {
      let i = n.indexOf(` ${p} `);
      if (i < 0) i = n.indexOf(` ${p}s `); // plural: "calcas", "camisetas", "hoodies"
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

// Bloco do produto com as variações (o mesmo que tem o "Comprar").
function blocoDoProduto(doc) {
  return doc.querySelector('[data-store="product-buy-button"]')?.closest('[data-variants]') || null;
}
function variacoesDo(bloco) {
  try { const v = JSON.parse(bloco.dataset.variants); return Array.isArray(v) ? v : []; } catch { return []; }
}
const PARECE_TAMANHO = /^(pp|p|m|g|gg|xg|xgg|eg|egg|g[1-5]|u|unico|xs|s|l|xl|xxl|\d{1,2})$/;

/**
 * Os tamanhos que a própria página oferece, para a cliente escolher no resultado da prova.
 * Usa o seletor de variação com rótulo "Tamanho" (ou, sem rótulo, o que tiver jeito de tamanho).
 * Um tamanho fica indisponível se nenhuma variação com ele (e as outras escolhas atuais, como a
 * cor) tiver estoque. Devolve null se o produto não tiver tamanho.
 * @returns {{ rotulo: string, indice: string, opcoes: { valor: string, disponivel: boolean }[] } | null}
 */
export function tamanhosDaPagina(doc = document) {
  const bloco = blocoDoProduto(doc);
  if (!bloco) return null;
  const selects = [...bloco.querySelectorAll('select[name^="variation["]')];
  const rotuloDe = (s) => (s.id && doc.querySelector(`label[for="${s.id}"]`)?.textContent.trim()) || '';
  const escolhido = selects.find((s) => /tamanho|tam\b|size|talle|numera/i.test(sem(rotuloDe(s))))
    || (selects.length === 1 && [...selects[0].options].every((o) => PARECE_TAMANHO.test(sem(o.value).trim())) ? selects[0] : null);
  if (!escolhido) return null;
  const indice = escolhido.name.match(/\[(\d+)\]/)?.[1];
  if (indice == null) return null;
  const variacoes = variacoesDo(bloco);
  const outras = {};
  for (const s of selects) {
    const i = s.name.match(/\[(\d+)\]/)?.[1];
    if (s !== escolhido && i != null) outras[`option${i}`] = s.value;
  }
  const opcoes = [...escolhido.options].filter((o) => o.value).map((o) => ({
    valor: o.value,
    disponivel: !variacoes.length || variacoes.some((v) => v[`option${indice}`] === o.value && v.available !== false
      && Object.entries(outras).every(([k, val]) => v[k] === val)),
  }));
  return opcoes.length ? { rotulo: rotuloDe(escolhido).replace(/[:\s]+$/, '') || 'Tamanho', indice, opcoes } : null;
}

/**
 * Põe o produto no carrinho pela própria página da loja: marca o tamanho (pelo botão do tema,
 * ou pelo seletor) e clica no "Comprar" do tema. Assim carrinho, estoque e preço são os da loja.
 * @returns {Promise<boolean>} false se não achou o "Comprar".
 */
export async function comprarNaPagina(tamanho, doc = document) {
  const comprar = doc.querySelector('[data-store="product-buy-button"]');
  if (!comprar) return false;
  const t = tamanho && tamanhosDaPagina(doc);
  if (t) {
    const bloco = blocoDoProduto(doc);
    const botaoTema = [...bloco.querySelectorAll(`[data-variation-id="${t.indice}"][data-option]`)]
      .find((b) => b.dataset.option === tamanho && b.tagName !== 'OPTION');
    if (botaoTema) botaoTema.click();
    const s = bloco.querySelector(`select[name="variation[${t.indice}]"]`);
    if (s && s.value !== tamanho) {
      s.value = tamanho;
      s.dispatchEvent(new Event('change', { bubbles: true }));
    }
    await new Promise((r) => setTimeout(r, 350)); // o tema atualiza preço e estoque da variação
  }
  comprar.click();
  return true;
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
