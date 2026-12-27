// Lê a peça da página de produto de qualquer loja (Nuvemshop, Shopify, WooCommerce, Tray,
// Loja Integrada, VTEX, site próprio...) e acha onde pôr o botão e como comprar.
// Não precisa de acesso à loja: usa só o que a própria página pública mostra.
//
// Camadas, da mais confiável para a última saída (vale a primeira que achar a peça):
//   1. Etiqueta da Vestiia no tema: um elemento com data-vestiia-foto (e data-vestiia-nome,
//      data-vestiia-tipo opcionais). Também marca o lugar do botão: data-vestiia-botao.
//   2. Ajustes da loja no cadastro (seletores CSS de foto, nome, "Comprar" e lugar do botão).
//   3. Nuvemshop (objeto LS.product, com fotos de cada variação).
//   4. Cartão de produto do Google (JSON-LD ou microdata schema.org/Product).
//   5. Prévia de compartilhamento (og:image + og:title), só se a página se disser produto.
// O botão só aparece se a página for de produto, a peça for roupa que dá para provar (pelo
// nome: calçado, acessório e infantil ficam de fora) e houver um lugar para ele.
import * as ns from './nuvemshop.js';

export const tipoPeloNome = ns.tipoPeloNome;
const TIPOS = ['upper', 'lower', 'overall'];
const sem = (t) => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const limpar = (t) => String(t || '').replace(/\s+/g, ' ').trim();

/** URL absoluta em HTTPS (ou null). */
export function absoluta(u, base = document.baseURI) {
  if (!u) return null;
  try {
    const x = new URL(String(u).trim().replace(/^\/\//, 'https://'), base);
    if (!/^https?:$/.test(x.protocol)) return null;
    x.protocol = 'https:';
    return x.href;
  } catch { return null; }
}

/** Pede a foto maior aos CDNs que guardam o tamanho na URL. Exportada para teste. */
export function fotoGrande(url) {
  if (!url) return null;
  let u = url.replace(/^http:/, 'https:');
  if (/mitiendanube\.com|nuvemshop\.com\.br/.test(u)) return ns.fotoGrande(u);
  // Shopify: nome_600x.jpg, nome_600x800.jpg, nome_x600@2x.jpg; ?width=600
  if (/cdn\.shopify\.com|\/cdn\/shop\//.test(u)) {
    u = u.replace(/_(\d+x\d*|x\d+)(@\dx)?(?=\.[a-z]{3,4}(\?|$))/i, '');
    u = u.replace(/([?&])width=\d+/, '$1width=1200').replace(/([?&])height=\d+&?/, '$1');
  }
  // VTEX: /arquivos/ids/123-500-500/nome.jpg
  u = u.replace(/(\/arquivos\/ids\/\d+)-\d+-\d+(?=\/)/, '$1-1200-1200');
  // WordPress/WooCommerce: nome-300x300.jpg é a miniatura de nome.jpg
  if (/\/wp-content\/uploads\//.test(u)) u = u.replace(/-\d{2,4}x\d{2,4}(?=\.(jpe?g|png|webp)(\?|$))/i, '');
  return u;
}

// Endereço de uma imagem: <img> (src, srcset, data-src...), <meta content>, <a href> ou fundo CSS.
function fotoDoElemento(el, base) {
  if (!el) return null;
  const img = el.tagName === 'IMG' ? el : el.querySelector?.('img');
  if (img) {
    const srcset = img.getAttribute('srcset') || img.getAttribute('data-srcset') || '';
    const maior = srcset.split(',').map((p) => p.trim().split(/\s+/)).filter((p) => p[0])
      .sort((a, b) => (parseInt(b[1]) || 0) - (parseInt(a[1]) || 0))[0]?.[0];
    const src = img.getAttribute('data-zoom') || img.getAttribute('data-large_image') || img.getAttribute('data-src') || maior || img.currentSrc || img.getAttribute('src');
    if (src && !src.startsWith('data:')) return absoluta(src, base);
  }
  const direto = el.getAttribute?.('content') || el.getAttribute?.('href') || el.getAttribute?.('src');
  if (direto) return absoluta(direto, base);
  const fundo = el.ownerDocument?.defaultView?.getComputedStyle(el).backgroundImage || '';
  const m = /url\(["']?([^"')]+)/.exec(fundo);
  return m ? absoluta(m[1], base) : null;
}

const meta = (doc, nome) => doc.querySelector(`meta[property="${nome}"], meta[name="${nome}"]`)?.getAttribute('content') || '';
const consultar = (doc, seletor) => { if (!seletor) return null; try { return doc.querySelector(seletor); } catch { return null; } };

/** Produtos do cartão do Google (JSON-LD). Não entra em listas (página de categoria). */
export function produtosLd(doc = document) {
  const achados = [];
  const visitar = (n, fundo = 0) => {
    if (!n || typeof n !== 'object' || fundo > 6) return;
    if (Array.isArray(n)) { n.forEach((x) => visitar(x, fundo + 1)); return; }
    const tipos = [].concat(n['@type'] || []).map((t) => String(t).replace(/^.*[/#]/, ''));
    if (tipos.some((t) => /^(Product|ProductGroup|IndividualProduct|ProductModel)$/i.test(t))) achados.push(n);
    if (n['@graph']) visitar(n['@graph'], fundo + 1);
    if (n.mainEntity) visitar(n.mainEntity, fundo + 1);
  };
  for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
    try { visitar(JSON.parse(s.textContent)); } catch { /* bloco quebrado em algum tema: ignora */ }
  }
  return achados;
}
const imagemLd = (img) => (!img ? null : Array.isArray(img) ? imagemLd(img[0]) : typeof img === 'string' ? img : img.url || img.contentUrl || null);

function produtoMicrodata(doc) {
  const p = doc.querySelector('[itemtype$="schema.org/Product"], [itemtype$="schema.org/Product/"]');
  if (!p) return null;
  const nomeEl = p.querySelector('[itemprop="name"]');
  const nome = nomeEl?.getAttribute('content') || nomeEl?.textContent;
  return { nome: limpar(nome), foto: fotoDoElemento(p.querySelector('[itemprop="image"]'), doc.baseURI) };
}

const tipoDeclarado = (t) => (TIPOS.includes(t) ? t : null);
// Peça infantil, calçado ou acessório ficam fora mesmo com o tipo declarado.
function foraPeloNome(nome) {
  // tipoPeloNome devolve null tanto para "fora" quanto para "não sei"; aqui separa os dois.
  const n = ` ${sem(nome).replace(/[^a-z0-9-]+/g, ' ')} `;
  return /\s(infantil|kids?|juvenil|baby|bebe|menin[oa]s?|boys?|girls?|toddler|tenis|chuteiras?|meias?|bones?|bolsas?|mochilas?|chinelos?|sandalias?|oculos|relogios?|cintos?|carteiras?|shoes?|sneakers?|boots?|bags?|socks?|hats?|caps?)\s/.test(n);
}

// ---------- O "Comprar" da loja ----------

const SELETORES_COMPRAR = [
  '[data-store="product-buy-button"]', // Nuvemshop
  'form[action*="/cart/add"] [type="submit"][name="add"]', 'form[action*="/cart/add"] [type="submit"]', '.product-form__submit', // Shopify
  '.single_add_to_cart_button', // WooCommerce
  '#button-buy', '.botao-comprar', '.btn-comprar', '#botao-comprar', '.botao.principal.botao-comprar', // Tray, Loja Integrada
  '.buy-button', '.buy-in-page-button', '[class*="add-to-cart-button"]', // VTEX
  '#add-to-cart', '.add-to-cart', '[data-action="add-to-cart"]', 'button[name="add-to-cart"]', '[data-add-to-cart]',
];
const TEXTO_COMPRAR = /^(comprar( agora)?|adicionar( ao| à| a)? (carrinho|sacola)|add to (cart|bag)|colocar na sacola|eu quero|quero comprar|comprar produto)$/i;
const visivel = (el) => !!el && !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length) && getComputedStyle(el).visibility !== 'hidden';
// Fora do produto: cabeçalho, rodapé, menu, carrinho lateral e vitrines de outros produtos.
const FORA = 'header, footer, nav, [class*="cart-drawer"], [class*="minicart"], [class*="mini-cart"], [id*="cart-drawer"], [class*="related"], [class*="recommend"], [class*="upsell"], [class*="vitrine"], [class*="shelf"]';

export function acharComprar(doc = document, ajustes = {}) {
  const manual = consultar(doc, ajustes.comprar);
  if (manual) return manual;
  for (const s of SELETORES_COMPRAR) {
    const el = [...doc.querySelectorAll(s)].find((e) => visivel(e) && !e.closest(FORA));
    if (el) return el;
  }
  return [...doc.querySelectorAll('button, a, input[type="submit"], [role="button"]')]
    .find((e) => TEXTO_COMPRAR.test(limpar(e.value || e.textContent)) && visivel(e) && !e.closest(FORA)) || null;
}

// ---------- A peça da página ----------

/**
 * A peça desta página: { id, nome, tipo, url, imagem, camada } ou null se não for página de
 * produto de roupa que dá para provar. `ajustes` vem do cadastro da loja (servidor).
 */
export function pecaDaPagina(doc = document, win = window, ajustes = {}) {
  const base = doc.baseURI;
  const final = (camada, nome, foto, tipoForcado) => {
    nome = limpar(nome);
    const tipo = tipoDeclarado(tipoForcado) || tipoPeloNome(nome);
    const url = fotoGrande(absoluta(foto, base));
    if (!tipo || !url || (tipoForcado && foraPeloNome(nome))) return null;
    const id = `${camada}-${(win.location?.pathname || '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 80) || 'produto'}`;
    return { id, nome, tipo, url, imagem: url, camada };
  };
  const h1 = () => limpar(doc.querySelector('h1')?.textContent);

  // 1. Etiqueta da Vestiia no tema.
  const etiqueta = doc.querySelector('[data-vestiia-foto]');
  if (etiqueta) {
    return final('etiqueta', etiqueta.getAttribute('data-vestiia-nome') || h1() || meta(doc, 'og:title'),
      etiqueta.getAttribute('data-vestiia-foto'), etiqueta.getAttribute('data-vestiia-tipo'));
  }

  // 2. Ajustes da loja (seletores do cadastro). "produto" marca a página de produto.
  if (ajustes.foto && (!ajustes.produto || consultar(doc, ajustes.produto))) {
    const foto = fotoDoElemento(consultar(doc, ajustes.foto), base);
    const nome = limpar(consultar(doc, ajustes.nome)?.textContent) || h1() || meta(doc, 'og:title');
    if (foto) return final('ajustes', nome, foto, ajustes.tipo);
  }
  if (ajustes.produto && !consultar(doc, ajustes.produto)) return null;

  // 3. Nuvemshop: o objeto da página e a foto da variação escolhida.
  if (win.LS?.product?.name) {
    const p = ns.pecaDaPagina(doc, win);
    return p ? { ...p, camada: 'nuvemshop' } : null;
  }

  // 4. Cartão do Google. Mais de um produto diferente na página = vitrine, não produto.
  const ld = produtosLd(doc);
  const nomesLd = new Set(ld.map((p) => limpar(p.name)).filter(Boolean));
  if (ld.length && nomesLd.size === 1) {
    const p = ld[0];
    const foto = imagemLd(p.image) || imagemLd(p.hasVariant?.[0]?.image) || meta(doc, 'og:image');
    const r = final('google', p.name, foto, ajustes.tipo);
    if (r) return r;
  }
  const md = produtoMicrodata(doc);
  if (md?.nome && md.foto) {
    const r = final('google', md.nome, md.foto, ajustes.tipo);
    if (r) return r;
  }

  // 5. Prévia de compartilhamento, só se a página se diz produto.
  const tipoOg = sem(meta(doc, 'og:type'));
  const ehProduto = /product/.test(tipoOg) || !!meta(doc, 'product:price:amount') || !!meta(doc, 'og:price:amount');
  if (ehProduto && meta(doc, 'og:image')) {
    return final('compartilhamento', h1() || meta(doc, 'og:title'), meta(doc, 'og:image'), ajustes.tipo);
  }
  return null;
}

// ---------- Lugar do botão ----------

/** { el, como: 'depois' | 'dentro' } ou null. */
export function lugarDoBotao(doc = document, ajustes = {}) {
  const marcado = doc.querySelector('[data-vestiia-botao]');
  if (marcado) return { el: marcado, como: 'dentro' };
  const manual = consultar(doc, ajustes.lugar);
  if (manual) return { el: manual, como: 'depois' };
  if (doc.querySelector('[data-store="product-buy-button"]')) {
    const el = ns.lugarDoBotao(doc);
    return el ? { el, como: 'depois' } : null;
  }
  const comprar = acharComprar(doc, ajustes);
  if (!comprar) return null;
  // Formulário do produto pequeno (só variações, quantidade e "Comprar"): o botão vai embaixo dele.
  const form = comprar.closest('form');
  if (form && !form.querySelector('h1') && form.getBoundingClientRect().height < 700) return { el: form, como: 'depois' };
  // "Comprar" numa linha com a quantidade: dentro da linha o nosso botão esticaria; vai depois dela.
  let el = comprar;
  for (let i = 0; i < 2; i++) {
    const pai = el.parentElement;
    if (!pai || pai === doc.body) break;
    const estilo = getComputedStyle(pai);
    if (/flex/.test(estilo.display) && !/column/.test(estilo.flexDirection) && pai.children.length > 1) el = pai;
    else break;
  }
  return { el, como: 'depois' };
}

// ---------- Tamanhos e compra ----------

const PARECE_TAMANHO = /^(pp|p|m|g|gg|xg|xgg|eg|egg|g[1-5]|u|unico|tamanho unico|xs|s|l|xl|xxl|xxxl|\d{1,2})$/;
const ROTULO_TAMANHO = /tamanho|tam\b|size|talla|talle|numera/;

function rotuloDe(doc, el) {
  const porFor = el.id && doc.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent;
  const legenda = el.closest('fieldset')?.querySelector('legend')?.textContent;
  return limpar(porFor || legenda || el.getAttribute('aria-label') || '');
}

/**
 * Tamanhos que a página oferece (seletor ou botões de opção) para a cliente escolher no
 * resultado. Na Nuvemshop usa a leitura própria (com estoque por variação).
 */
export function tamanhosDaPagina(doc = document, ajustes = {}) {
  if (doc.querySelector('[data-store="product-buy-button"]')) return ns.tamanhosDaPagina(doc);
  const comprar = acharComprar(doc, ajustes);
  const area = consultar(doc, ajustes.areaProduto) || comprar?.closest('form') || comprar?.parentElement?.parentElement?.parentElement || doc;
  const ehTamanho = (texto, valores) => ROTULO_TAMANHO.test(sem(texto)) || (valores.length > 1 && valores.every((v) => PARECE_TAMANHO.test(sem(v).trim())));

  const s = consultar(doc, ajustes.tamanho) || [...area.querySelectorAll('select')].find((x) => {
    const valores = [...x.options].filter((o) => o.value).map((o) => limpar(o.textContent));
    return ehTamanho(`${x.name} ${x.id} ${rotuloDe(doc, x)}`, valores);
  });
  if (s?.tagName === 'SELECT') {
    const opcoes = [...s.options].filter((o) => o.value).map((o) => ({ valor: o.value, texto: limpar(o.textContent).replace(/\s*-\s*(esgotado|indispon\S*|sold out).*$/i, ''), disponivel: !o.disabled && !/esgotad|indispon|sold out/i.test(o.textContent) }));
    if (opcoes.length) return { rotulo: rotuloDe(doc, s).replace(/[:\s]+$/, '') || 'Tamanho', opcoes, campo: { tipo: 'select', el: s } };
  }

  const grupos = {};
  for (const r of area.querySelectorAll('input[type="radio"]')) (grupos[r.name] ||= []).push(r);
  for (const [nome, radios] of Object.entries(grupos)) {
    const valores = radios.map((r) => r.value);
    const rotulo = rotuloDe(doc, radios[0]);
    if (!ehTamanho(`${nome} ${rotulo}`, valores)) continue;
    const opcoes = radios.map((r) => {
      const lbl = (r.id && doc.querySelector(`label[for="${CSS.escape(r.id)}"]`)) || r.closest('label');
      return { valor: r.value, texto: limpar(lbl?.textContent) || r.value, disponivel: !r.disabled && !/disabled|sold|esgot|unavailable/i.test(`${r.className} ${lbl?.className || ''}`) };
    });
    const curto = rotulo.replace(/[:\s]+$/, '');
    return { rotulo: curto && curto.length <= 20 ? curto : 'Tamanho', opcoes, campo: { tipo: 'radio', radios } };
  }
  return null;
}

/** Marca o tamanho na página e clica no "Comprar" da loja. false se não achou o "Comprar". */
export async function comprarNaPagina(tamanho, doc = document, ajustes = {}) {
  if (doc.querySelector('[data-store="product-buy-button"]')) return ns.comprarNaPagina(tamanho, doc);
  const comprar = acharComprar(doc, ajustes);
  if (!comprar) return false;
  const t = tamanho && tamanhosDaPagina(doc, ajustes);
  if (t?.campo.tipo === 'select') {
    const s = t.campo.el;
    if (s.value !== tamanho) {
      s.value = tamanho;
      s.dispatchEvent(new Event('input', { bubbles: true }));
      s.dispatchEvent(new Event('change', { bubbles: true }));
    }
  } else if (t?.campo.tipo === 'radio') {
    const r = t.campo.radios.find((x) => x.value === tamanho);
    if (r && !r.checked) {
      const lbl = (r.id && doc.querySelector(`label[for="${CSS.escape(r.id)}"]`)) || r.closest('label');
      (lbl || r).click();
    }
  }
  if (t) await new Promise((r) => setTimeout(r, 400)); // o tema atualiza preço e estoque da variação
  comprar.click();
  return true;
}

/** O clique foi no "Comprar" da loja? (relatório: compra depois da prova) */
export function ehComprar(alvo, doc = document, ajustes = {}) {
  const comprar = acharComprar(doc, ajustes);
  return !!comprar && (comprar === alvo || comprar.contains(alvo));
}

/** O que o provador enxerga nesta página (para conferir uma loja antes de liberar). */
export function diagnostico(doc = document, win = window, ajustes = {}) {
  const peca = pecaDaPagina(doc, win, ajustes);
  const comprar = acharComprar(doc, ajustes);
  const lugar = lugarDoBotao(doc, ajustes);
  const t = tamanhosDaPagina(doc, ajustes);
  // getAttribute: num <form>, el.id e el.className podem ser campos do formulário com esse nome.
  const resumo = (el) => { if (!el) return null; const id = el.getAttribute('id'); const cl = (el.getAttribute('class') || '').trim(); return `<${el.tagName.toLowerCase()}${id ? `#${id}` : ''}${cl ? '.' + cl.split(/\s+/).slice(0, 3).join('.') : ''}> ${limpar(el.tagName === 'INPUT' ? el.value : el.textContent).slice(0, 40)}`; };
  return {
    peca,
    comprar: resumo(comprar),
    lugar: lugar && `${lugar.como} ${resumo(lugar.el)}`,
    tamanhos: t && { rotulo: t.rotulo, opcoes: t.opcoes.map((o) => `${o.texto || o.valor}${o.disponivel ? '' : ' (esgotado)'}`) },
    sinais: {
      nuvemshop: !!win.LS?.product, cartaoGoogle: produtosLd(doc).length, microdata: !!produtoMicrodata(doc),
      ogType: meta(doc, 'og:type') || null, ogImage: !!meta(doc, 'og:image'), etiqueta: !!doc.querySelector('[data-vestiia-foto]'),
    },
  };
}
