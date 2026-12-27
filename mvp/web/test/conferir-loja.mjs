// Confere uma loja ANTES de liberar o provador: abre páginas de produto num Chrome automático,
// injeta o widget e mostra o que ele enxerga (peça, foto, tipo, onde fica o botão e os tamanhos),
// com uma foto da tela. Não mexe no site da loja, não chama o servidor e não gasta prova.
//
// Pré-requisito: npm run build (usa dist/widget/provador-widget.js).
// Uso:
//   node test/conferir-loja.mjs https://loja.com.br/produto/vestido-x [outra-url ...]
//   AJUSTES='{"foto":".galeria img","comprar":"#comprar"}' node test/conferir-loja.mjs <url>
//   TELA=celular node test/conferir-loja.mjs <url>
// As fotos ficam em mvp/server/test/resultados/conferir-*.png.
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const aqui = path.dirname(new URL(import.meta.url).pathname).replace(/^\/(\w:)/, '$1');
const widget = fs.readFileSync(path.join(aqui, '../dist/widget/provador-widget.js'), 'utf8');
const SAIDA = path.resolve(aqui, '../../server/test/resultados');
fs.mkdirSync(SAIDA, { recursive: true });
const urls = process.argv.slice(2);
if (!urls.length) { console.log('Uso: node test/conferir-loja.mjs <url-do-produto> [...]'); process.exit(1); }
const ajustes = process.env.AJUSTES ? JSON.parse(process.env.AJUSTES) : {};
const chrome = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].filter(Boolean).find((c) => fs.existsSync(c));

const navegador = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
try {
  for (const [i, url] of urls.entries()) {
    const p = await navegador.newPage();
    if (process.env.TELA === 'celular') {
      await p.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1');
      await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    } else {
      await p.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36');
      await p.setViewport({ width: 1280, height: 900 });
    }
    console.log(`\n=== ${url}`);
    try {
      await p.goto(url, { waitUntil: 'networkidle2', timeout: 60000 }).catch(() => {});
      await new Promise((r) => setTimeout(r, 1500)); // temas que montam a página depois de carregar
      await p.evaluate((codigo) => {
        const s = document.createElement('script');
        s.dataset.auto = 'off';
        s.textContent = codigo;
        document.head.appendChild(s);
      }, widget);
      await p.waitForFunction(() => window.Provador?.diagnostico, { timeout: 10000 });
      const d = await p.evaluate((a) => window.Provador.diagnostico({ ajustes: a, mostrar: true }), ajustes);
      console.log(JSON.stringify(d, null, 2));
      const botao = await p.$('.pv-gatilho');
      if (botao) await botao.evaluate((b) => b.scrollIntoView({ block: 'center' }));
      const arquivo = path.join(SAIDA, `conferir-${i + 1}.png`);
      await p.screenshot({ path: arquivo });
      console.log(d.peca && botao ? `PRONTA: botão colocado (camada "${d.peca.camada}"). Foto: ${arquivo}`
        : `PRECISA DE AJUSTE: ${!d.peca ? 'não achei a peça' : 'não achei onde pôr o botão'}. Foto: ${arquivo}`);
    } catch (err) {
      console.log(`Falhou: ${err.message}`);
    } finally {
      await p.close();
    }
  }
} finally {
  await navegador.close();
}
