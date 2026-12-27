// Testa a leitura da página de produto em várias plataformas (Shopify, WooCommerce, Tray, site
// próprio...) com páginas de exemplo, num Chrome automático. Não chama o servidor nem a IA.
// Pré-requisito: npm run build (usa dist/widget/provador-widget.js).
// Uso: node test/plataformas.mjs
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';

const aqui = path.dirname(new URL(import.meta.url).pathname).replace(/^\/(\w:)/, '$1');
const widget = fs.readFileSync(path.join(aqui, '../dist/widget/provador-widget.js'), 'utf8');
const chrome = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].filter(Boolean).find((c) => fs.existsSync(c));

const pagina = (cabeca, corpo) => `<!doctype html><html><head><meta charset="utf-8">${cabeca}</head><body>${corpo}</body></html>`;
const ld = (obj) => `<script type="application/ld+json">${JSON.stringify(obj)}</script>`;

const CASOS = [
  {
    nome: 'Tag colada no <head>, antes do <body> existir',
    noHead: true,
    html: pagina('<meta property="og:type" content="product"><meta property="og:image" content="https://loja-teste.com.br/s.jpg"><script data-auto="off" src="https://loja-teste.com.br/widget.js"></script>',
      '<h1>Saia Plissada Verde</h1><div><button>Comprar</button></div>'),
    espera: { camada: 'compartilhamento', tipo: 'lower', url: 'https://loja-teste.com.br/s.jpg', lugar: /^depois <button>/ },
  },
  {
    nome: 'Shopify (cartão do Google, tamanhos em botões de opção)',
    html: pagina(ld({ '@context': 'https://schema.org', '@type': 'Product', name: 'Camiseta Básica Preta', image: ['https://cdn.shopify.com/s/files/1/0001/products/camiseta_600x.jpg?v=1'] }) + '<meta property="og:type" content="product">',
      `<header><a href="/cart">Carrinho</a></header><h1>Camiseta Básica Preta</h1>
       <form action="/cart/add" method="post"><fieldset><legend>Tamanho</legend>
         <input type="radio" name="Tamanho" id="t-p" value="P"><label for="t-p">P</label>
         <input type="radio" name="Tamanho" id="t-m" value="M"><label for="t-m">M</label>
         <input type="radio" name="Tamanho" id="t-g" value="G" disabled><label for="t-g">G</label></fieldset>
         <button type="submit" name="add" id="comprar">Adicionar ao carrinho</button></form>`),
    espera: { camada: 'google', tipo: 'upper', url: 'https://cdn.shopify.com/s/files/1/0001/products/camiseta.jpg?v=1', lugar: /^depois <form>/, tamanhos: ['P', 'M', 'G (esgotado)'] },
    compra: { tamanho: 'M', confere: () => document.getElementById('t-m').checked && window.__comprou === true },
  },
  {
    nome: 'WooCommerce (cartão em @graph, seletor de tamanho, miniatura 300x300)',
    html: pagina(ld({ '@context': 'https://schema.org', '@graph': [{ '@type': 'WebPage', name: 'x' }, { '@type': 'Product', name: 'Vestido Floral Midi', image: { '@type': 'ImageObject', url: 'https://lojawoo.com.br/wp-content/uploads/2026/12/vestido-300x300.jpg' } }] }),
      `<h1 class="product_title">Vestido Floral Midi</h1>
       <form class="variations_form cart"><label for="pa_tamanho">Tamanho</label>
         <select id="pa_tamanho" name="attribute_pa_tamanho"><option value="">Escolha uma opção</option><option value="p">P</option><option value="m">M</option></select>
         <div class="quantity"><input type="number" value="1"></div>
         <button type="submit" class="single_add_to_cart_button button alt">Comprar</button></form>`),
    espera: { camada: 'google', tipo: 'overall', url: 'https://lojawoo.com.br/wp-content/uploads/2026/12/vestido.jpg', lugar: /^depois <form/, tamanhos: ['P', 'M'] },
    compra: { tamanho: 'm', confere: () => document.getElementById('pa_tamanho').value === 'm' && window.__comprou === true },
  },
  {
    nome: 'Só prévia de compartilhamento (og:type product), "Comprar" numa linha com a quantidade',
    html: pagina('<meta property="og:type" content="product"><meta property="og:image" content="//img.lojaog.com.br/calca.jpg"><meta property="og:title" content="Calça Jeans Reta | Loja OG">',
      `<h1>Calça Jeans Reta</h1><div id="linha" style="display:flex;gap:8px"><input type="number" value="1"><a href="#" class="btn">Adicionar à sacola</a></div>`),
    espera: { camada: 'compartilhamento', tipo: 'lower', url: 'https://img.lojaog.com.br/calca.jpg', lugar: /^depois <div#linha>/, tamanhos: null },
  },
  {
    nome: 'Página de categoria (vários "Comprar", lista de produtos): sem botão',
    html: pagina('<meta property="og:type" content="website"><meta property="og:image" content="https://loja.com.br/banner.jpg">' + ld({ '@type': 'ItemList', itemListElement: [{ '@type': 'Product', name: 'Camiseta A' }, { '@type': 'Product', name: 'Camiseta B' }] }),
      '<h1>Camisetas</h1><div><button>Comprar</button></div><div><button>Comprar</button></div>'),
    espera: { peca: null },
  },
  {
    nome: 'Vários produtos no cartão (vitrine): sem botão',
    html: pagina(ld([{ '@type': 'Product', name: 'Blusa A', image: 'https://loja.com.br/a.jpg' }, { '@type': 'Product', name: 'Blusa B', image: 'https://loja.com.br/b.jpg' }]), '<button>Comprar</button>'),
    espera: { peca: null },
  },
  {
    nome: 'Calçado: sem botão',
    html: pagina(ld({ '@type': 'Product', name: 'Tênis de Corrida Azul', image: 'https://loja.com.br/t.jpg' }), '<h1>Tênis de Corrida Azul</h1><button>Comprar</button>'),
    espera: { peca: null },
  },
  {
    nome: 'Infantil: sem botão',
    html: pagina(ld({ '@type': 'Product', name: 'Camiseta Infantil Dino', image: 'https://loja.com.br/c.jpg' }), '<h1>Camiseta Infantil Dino</h1><button>Comprar</button>'),
    espera: { peca: null },
  },
  {
    nome: 'Etiqueta da Vestiia no tema (tipo declarado e lugar marcado)',
    html: pagina('', `<h1>Conjunto Moletom Cinza</h1><div data-vestiia-foto="/fotos/conjunto.jpg" data-vestiia-tipo="upper"></div><div id="aqui" data-vestiia-botao></div><button>Comprar</button>`),
    espera: { camada: 'etiqueta', tipo: 'upper', url: 'https://loja-teste.com.br/fotos/conjunto.jpg', lugar: /^dentro <div#aqui>/ },
  },
  {
    nome: 'Etiqueta com tipo declarado não libera calçado',
    html: pagina('', `<div data-vestiia-foto="/f.jpg" data-vestiia-nome="Tênis Casual" data-vestiia-tipo="upper"></div><div data-vestiia-botao></div>`),
    espera: { peca: null },
  },
  {
    nome: 'Site próprio sem cartão nem prévia: ajustes do cadastro',
    ajustes: { produto: '.pagina-produto', foto: '.foto-principal img', nome: '#nome-prod', comprar: '#btn-x', lugar: '#btn-x' },
    html: pagina('', `<div class="pagina-produto"><div class="foto-principal"><img data-src="/img/blusa-grande.jpg" src="/img/blusa-mini.jpg"></div>
       <span id="nome-prod">Blusa de Linho Off-White</span><span id="btn-x" role="button">Finalizar pedido</span></div>`),
    espera: { camada: 'ajustes', tipo: 'upper', url: 'https://loja-teste.com.br/img/blusa-grande.jpg', lugar: /^depois <span#btn-x>/ },
  },
  {
    nome: 'Ajustes com "produto": fora da página de produto não aparece',
    ajustes: { produto: '.pagina-produto', foto: '.foto-principal img' },
    html: pagina(ld({ '@type': 'Product', name: 'Camisa Social', image: 'https://loja.com.br/c.jpg' }), '<div class="foto-principal"><img src="/a.jpg"></div><button>Comprar</button>'),
    espera: { peca: null },
  },
  {
    nome: 'Nuvemshop continua como antes',
    html: pagina('<meta property="og:image" content="https://dcdn-us.mitiendanube.com/stores/1/products/vestido-640-0.webp"><script>window.LS={product:{id:77,name:"Vestido Longo Estampado"}}</script>',
      `<h1>Vestido Longo Estampado</h1><div data-variants="[]"><div class="product-actions"><input type="number"><input type="submit" data-store="product-buy-button" value="Comprar"></div></div>`),
    espera: { camada: 'nuvemshop', tipo: 'overall', url: 'https://dcdn-us.mitiendanube.com/stores/1/products/vestido-1024-1024.webp', lugar: /^depois <div\.product-actions>/ },
  },
];

const navegador = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
let falhas = 0;
try {
  for (const caso of CASOS) {
    const p = await navegador.newPage();
    await p.setRequestInterception(true);
    p.on('request', (r) => (r.url() === 'https://loja-teste.com.br/produto'
      ? r.respond({ status: 200, contentType: 'text/html', body: caso.html })
      : r.url() === 'https://loja-teste.com.br/widget.js'
      ? r.respond({ status: 200, contentType: 'application/javascript', body: widget })
      : r.respond({ status: 404, body: '' })));
    try {
      await p.goto('https://loja-teste.com.br/produto', { waitUntil: 'domcontentloaded' });
      // Registra o clique no "Comprar" da loja sem sair da página.
      await p.evaluate(() => document.addEventListener('click', (e) => {
        if (e.target.closest('button, a, [role="button"], input[type="submit"]') && !e.target.closest('.pv-gatilho')) { e.preventDefault(); window.__comprou = true; }
      }, true));
      if (!caso.noHead) await p.evaluate((codigo) => {
        const s = document.createElement('script');
        s.dataset.auto = 'off';
        s.textContent = codigo;
        document.head.appendChild(s);
      }, widget);
      await p.waitForFunction(() => window.Provador?.diagnostico, { timeout: 10000 });
      const d = await p.evaluate((ajustes) => window.Provador.diagnostico({ ajustes, mostrar: true }), caso.ajustes || {});
      const e = caso.espera;
      if ('peca' in e) {
        assert.equal(d.peca, null, 'não devia achar peça');
        assert.equal(await p.$('.pv-gatilho'), null, 'não devia pôr o botão');
      } else {
        assert.ok(d.peca, 'devia achar a peça');
        assert.equal(d.peca.camada, e.camada);
        assert.equal(d.peca.tipo, e.tipo);
        assert.equal(d.peca.url, e.url);
        assert.match(d.lugar || '', e.lugar);
        if ('tamanhos' in e) assert.deepEqual(d.tamanhos?.opcoes || null, e.tamanhos);
        assert.ok(await p.$('.pv-gatilho'), 'botão "Provar em mim" na página');
        if (caso.compra) {
          const ok = await p.evaluate((t) => window.Provador.diagnostico({ comprar: t }), caso.compra.tamanho);
          assert.equal(ok, true, 'achou o "Comprar"');
          assert.equal(await p.evaluate(caso.compra.confere), true, 'marcou o tamanho e clicou no "Comprar"');
        }
      }
      console.log(`ok  ${caso.nome}`);
    } catch (err) {
      falhas++;
      console.log(`ERRO ${caso.nome}\n     ${err.message.split('\n').join('\n     ')}`);
    } finally {
      await p.close();
    }
  }
} finally {
  await navegador.close();
}
console.log(falhas ? `\n${falhas} de ${CASOS.length} falharam` : `\n${CASOS.length} de ${CASOS.length} passaram`);
process.exit(falhas ? 1 : 0);
