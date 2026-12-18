// Testa o widget numa loja Nuvemshop de verdade, sem mexer no site dela: abre a página
// de produto num Chrome automático, injeta o provador-widget.js do servidor local e confere
// se o botão "Provar em mim" aparece abaixo do "Comprar" e abre o provador com a peça certa.
// Não envia foto nenhuma (não gasta crédito de IA).
//
// Pré-requisitos: servidor rodando (cd ../server && npm start) e npm run build aqui.
// Uso: node test/loja-real.mjs [url-do-produto ...]
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const API = process.env.API || 'http://localhost:3001';
const SAIDA = path.resolve(path.dirname(new URL(import.meta.url).pathname).replace(/^\/(\w:)/, '$1'), '../../server/test/resultados');
const produtos = process.argv.slice(2).length ? process.argv.slice(2) : [
  'https://lojafutwear.com.br/produtos/camiseta-corinthians-retro-1990-kalunga-listrada-1qhzy/',
  'https://lojafutwear.com.br/produtos/chuteira-campo-nike-phantom-6-low-academy-2oey9/',
];
const chrome = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].filter(Boolean).find((c) => fs.existsSync(c));

const navegador = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessSendPreflights,BlockInsecurePrivateNetworkRequests'] });
// ↑ no Chrome normal, aparece um aviso pedindo para "permitir acesso à rede local": clique em Permitir.
try {
  for (const [i, url] of produtos.entries()) {
    const pagina = await navegador.newPage();
    // TELA=celular simula um celular (390 px); o padrão é notebook.
    if (process.env.TELA === 'celular') {
      await pagina.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1');
      await pagina.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    } else await pagina.setViewport({ width: 1280, height: 900 });
    const erros = [];
    pagina.on('console', (m) => m.type() === 'error' && erros.push(m.text()));
    pagina.on('requestfailed', (r) => r.url().startsWith(API) && erros.push(`falhou: ${r.url()} ${r.failure()?.errorText}`));
    await pagina.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await pagina.evaluate((api, cor, estilo, loja) => {
      const s = document.createElement('script');
      s.src = `${api}/widget/provador-widget.js`;
      s.dataset.api = api;
      if (cor) s.dataset.cor = cor;
      if (estilo) s.dataset.estilo = estilo;
      if (loja) s.dataset.lojaId = loja;
      s.dataset.loja = document.title.split('|').pop().trim() || 'a loja';
      document.body.appendChild(s);
    }, API, process.env.COR || '', process.env.ESTILO || '', process.env.LOJA || ''); // ex.: COR=#ff6a00 ESTILO=cheio LOJA=futwear
    const botao = await pagina.waitForSelector('.pv-gatilho', { timeout: 8000 }).catch(() => null);
    const nome = await pagina.evaluate(() => window.LS?.product?.name);
    if (!botao) {
      console.log(`[${i + 1}] ${nome}: sem botão (não é roupa, ou o widget não carregou)`);
      if (erros.length) console.log('   erros:', erros.slice(0, 3).join(' | '));
      continue;
    }
    await botao.scrollIntoView();
    await pagina.screenshot({ path: path.join(SAIDA, `loja-real-${process.env.TELA || 'notebook'}-${i + 1}-botao.png`) });
    await botao.click();
    await pagina.waitForSelector('dialog.pv[open] .pv-escolhida', { timeout: 8000 });
    const modal = await pagina.evaluate(() => ({
      peca: document.querySelector('.pv-escolhida span')?.textContent,
      foto: document.querySelector('.pv-escolhida img')?.src,
      fotoCarregou: document.querySelector('.pv-escolhida img')?.complete && document.querySelector('.pv-escolhida img')?.naturalWidth > 0,
      visual: (() => {
        const st = getComputedStyle(document.documentElement), v = (n) => st.getPropertyValue(n).trim() || '(padrão)';
        return `cor ${v('--pv-cor-loja')} · texto ${v('--pv-cor-loja-texto')} · fonte ${v('--pv-fonte-loja').split(',')[0]} · títulos ${v('--pv-fonte-titulo-loja').split(',')[0]} · cantos ${v('--pv-raio-loja')}`;
      })(),
    }));
    await new Promise((r) => setTimeout(r, 800));
    await pagina.screenshot({ path: path.join(SAIDA, `loja-real-${process.env.TELA || 'notebook'}-${i + 1}-provador.png`) });
    console.log(`[${i + 1}] ${nome}: botão OK, provador abriu com "${modal.peca}" (foto ${modal.fotoCarregou ? 'carregou' : 'NÃO carregou'})`);
    console.log(`   visual copiado da loja: ${modal.visual}`);
    console.log(`   foto da peça: ${modal.foto}`);
    if (erros.length) console.log('   erros:', erros.slice(0, 3).join(' | '));
  }
} finally {
  await navegador.close();
}
