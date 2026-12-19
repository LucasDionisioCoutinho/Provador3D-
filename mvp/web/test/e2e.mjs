// Teste de ponta a ponta no navegador: sobe o servidor com o motor de teste (sem IA),
// abre a página de demonstração e confere as mensagens de erro do front para cada foto ruim,
// depois faz uma prova completa e confere antes/depois + Baixar.
//
// Pré-requisitos: npm run build (aqui) e node test/preparar-fotos.mjs (no server).
// Uso: node test/e2e.mjs   (CHROME=caminho/do/chrome.exe se não achar sozinho)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const AQUI = path.dirname(new URL(import.meta.url).pathname).replace(/^\/(\w:)/, '$1');
const SERVIDOR = path.resolve(AQUI, '../../server');
const FOTOS = path.join(SERVIDOR, 'test/fotos');
const SAIDA = path.join(SERVIDOR, 'test/resultados');
fs.mkdirSync(SAIDA, { recursive: true });
const PORTA = 3199;

function acharChrome() {
  const candidatos = [
    process.env.CHROME,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  ].filter(Boolean);
  const achado = candidatos.find((c) => fs.existsSync(c));
  if (!achado) throw new Error('Chrome não encontrado; defina CHROME=caminho');
  return achado;
}

const servidor = spawn(process.execPath, ['src/index.js'], {
  cwd: SERVIDOR,
  env: { ...process.env, BANCO: ':memory:', MOTOR: 'teste', PORT: String(PORTA), LIMITE_DIARIO: '50', TESTE_ATRASO_MS: '1500' },
  stdio: ['ignore', 'pipe', 'inherit'],
});
await new Promise((ok) => servidor.stdout.on('data', (d) => String(d).includes('Provador em') && ok()));

const navegador = await puppeteer.launch({ executablePath: acharChrome(), headless: true, args: ['--no-sandbox'] });
const resultados = [];
let falhas = 0;
const registrar = (nome, ok, detalhe) => { resultados.push({ nome, ok, detalhe }); if (!ok) falhas++; console.log(`${ok ? 'ok  ' : 'FALHOU'}  ${nome}: ${detalhe}`); };

try {
  const pagina = await navegador.newPage();
  await pagina.setViewport({ width: 1100, height: 900 });
  await pagina.goto(`http://localhost:${PORTA}/`, { waitUntil: 'networkidle0' });
  await pagina.click('.loja-card button');
  await pagina.waitForSelector('dialog.pv[open] .pv-escolhida');
  registrar('peça já escolhida', !(await pagina.$('.pv-pecas')), 'aberto pelo produto, a lista de peças não aparece');

  const semFoto = await pagina.$eval('.pv-acoes .pv-btn', (b) => b.disabled);
  const lgpd = await pagina.$eval('.pv-lgpd summary', (s) => s.textContent);
  registrar('aviso LGPD', semFoto && /Ao clicar em Provar, você concorda/.test(lgpd) && !(await pagina.$('.pv-check')), 'linha discreta sob o botão; sem foto não dá para provar');

  async function escolher(nome) {
    const input = await pagina.$('.pv-upload input');
    await input.uploadFile(path.join(FOTOS, nome));
    await pagina.waitForFunction(() => !document.querySelector('.pv-upload')?.textContent.includes('Conferindo'), { timeout: 30000 });
    await new Promise((r) => setTimeout(r, 150));
    return pagina.evaluate(() => ({
      erro: document.querySelector('.pv-erro')?.textContent || '',
      ok: !!document.querySelector('.pv-ok'),
      aviso: document.querySelector('.pv-aviso')?.textContent || '',
    }));
  }

  const casos = [
    ['enorme.png', /25 MB/, 'foto acima de 25 MB'],
    ['foto.gif', /JPG ou PNG/, 'formato errado (GIF)'],
    ['foto.webp', /JPG ou PNG/, 'formato errado (WebP)'],
    ['documento.jpg', /JPG ou PNG/, 'arquivo que não é imagem com nome .jpg'],
    ['escura.jpg', /escura/, 'foto escura'],
    ['lado.jpg', /de lado/, 'pessoa de lado'],
    ['cortada.jpg', /(cabeça|rosto) até pelo menos a cintura|cortada/, 'pessoa cortada (sem cabeça)'],
  ];
  for (const [arquivo, esperado, nome] of casos) {
    const t0 = Date.now();
    const r = await escolher(arquivo);
    registrar(nome, esperado.test(r.erro) && !r.ok, `"${r.erro || r.aviso || '(sem mensagem)'}" (${Date.now() - t0} ms)`);
    await pagina.screenshot({ path: path.join(SAIDA, `front-${arquivo.replace(/\W/g, '_')}.png`) });
  }

  // Foto grande de celular (7 MB): é aceita e reduzida no aparelho antes de enviar
  {
    const r = await escolher('celular-grande.png');
    const enviada = await pagina.evaluate(async () => (await fetch(document.querySelector('.pv-upload img').src).then((x) => x.blob())).size);
    registrar('foto grande é reduzida', r.ok && enviada < 2 * 1024 * 1024, `aceita, enviada com ${(enviada / 1024).toFixed(0)} KB`);
  }

  for (const boa of ['mulher.png', 'homem.png', 'mulher2.png']) {
    const r = await escolher(boa);
    registrar(`foto boa ${boa}`, r.ok && !r.erro, r.ok ? 'aceita' : r.erro || r.aviso);
  }

  // Prova completa com o motor de teste
  await escolher('mulher.png');
  const pedidoProva = pagina.waitForRequest((r) => r.url().endsWith('/api/provar') && r.method() === 'POST', { timeout: 15000 });
  await pagina.click('.pv-acoes .pv-btn');
  await pagina.waitForSelector('.pv-carregando', { timeout: 5000 });
  {
    const r = await pagina.evaluate(() => { const d = document.querySelector('dialog.pv'); return { cabe: d.scrollHeight <= d.clientHeight + 1, sobra: d.scrollHeight - d.clientHeight, anima: getComputedStyle(document.querySelector('.pv-scan-luz')).animationName }; });
    registrar('espera sem rolagem (1100x900)', r.cabe && r.anima === 'pv-varrer', r.cabe ? `cabe; linha ${r.anima}` : `rola ${r.sobra}px`);
  }
  await pagina.screenshot({ path: path.join(SAIDA, 'front-carregando.png') });
  await pagina.waitForSelector('.pv-comparar', { timeout: 15000 });
  const tela = await pagina.evaluate(() => ({
    imagens: [...document.querySelectorAll('.pv-comparar img')].map((i) => i.naturalWidth > 0),
    produto: document.querySelector('.pv-comparar img.pv-produto')?.getAttribute('src'),
    baixar: document.querySelector('a[download]')?.getAttribute('download'),
    cota: document.querySelector('.pv-cota')?.textContent,
  }));
  // A foto da peça é de modelo: o widget manda onde cortar os pés dela.
  {
    const req = await pedidoProva;
    const corpo = (req.postData?.() ?? (await req.fetchPostData?.())) || '';
    const recorte = /name="recorte"\r\n\r\n([^\r]+)/.exec(corpo)?.[1];
    // Só os pés são cortados: o topo (gola, alças) chega inteiro. Sem pés na foto, nem manda.
    const [topo, base] = (recorte || '0,1').split(',').map(Number);
    registrar('recorte da peça: topo inteiro', topo === 0 && base > 0.5 && base <= 1, recorte || '(não enviado: foto sem os pés)');
  }
  registrar('foto da loja + resultado + Baixar', /^\/roupas\//.test(tela.produto || '') && tela.imagens.length === 2 && tela.imagens.every(Boolean) && /\.jpg$/.test(tela.baixar || ''), JSON.stringify(tela));
  await pagina.screenshot({ path: path.join(SAIDA, 'front-resultado.png') });

  // Aviso da foto: curto, só de frente e bem iluminada
  const pb = await navegador.newPage();
  await pb.setViewport({ width: 1100, height: 900 });
  await pb.goto(`http://localhost:${PORTA}/`, { waitUntil: 'networkidle0' });
  await pb.evaluate(() => [...document.querySelectorAll('.loja-card')].find((c) => /Bermuda/.test(c.textContent)).querySelector('button').click());
  await pb.waitForSelector('dialog.pv[open] .pv-regra');
  const dica = await pb.$eval('.pv-regra', (d) => d.textContent);
  registrar('aviso curto da foto', /de frente/.test(dica) && /iluminado/.test(dica) && !(await pb.$('.pv-miudo')), dica);
  await pb.close();

  // Celular
  const celular = await navegador.newPage();
  await celular.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await celular.goto(`http://localhost:${PORTA}/`, { waitUntil: 'networkidle0' });
  await celular.screenshot({ path: path.join(SAIDA, 'front-celular-loja.png') });
  await celular.click('.loja-card button');
  await celular.waitForSelector('dialog.pv[open] .pv-escolhida');
  await (await celular.$('.pv-upload input')).uploadFile(path.join(FOTOS, 'homem.png'));
  await celular.waitForSelector('.pv-ok', { timeout: 30000 });
  await celular.screenshot({ path: path.join(SAIDA, 'front-celular-modal.png') });
  const cabe = await celular.evaluate(() => document.querySelector('dialog.pv').scrollWidth <= window.innerWidth);
  registrar('celular (390 px)', cabe, cabe ? 'modal cabe na largura da tela' : 'modal estoura a largura');
  // Espera no celular, inclusive com tela baixa (barra do navegador aberta) e com "menos movimento"
  for (const [w, h] of [[390, 844], [360, 640]]) {
    await celular.setViewport({ width: w, height: h, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await celular.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: h === 640 ? 'reduce' : 'no-preference' }]);
    await celular.click('.pv-acoes .pv-btn');
    await celular.waitForSelector('.pv-carregando', { timeout: 5000 });
    const r = await celular.evaluate(() => { const d = document.querySelector('dialog.pv'); return { cabe: d.scrollHeight <= d.clientHeight + 1, sobra: d.scrollHeight - d.clientHeight, anima: getComputedStyle(document.querySelector('.pv-scan-luz')).animationName }; });
    await celular.screenshot({ path: path.join(SAIDA, `front-celular-espera-${h}.png`) });
    registrar(`espera no celular ${w}x${h}`, r.cabe && r.anima === 'pv-varrer', r.cabe ? `cabe; linha ${r.anima}` : `rola ${r.sobra}px`);
    await celular.waitForSelector('.pv-comparar', { timeout: 15000 });
    await celular.click('.pv-acoes .pv-sec');
    await celular.waitForSelector('.pv-ok', { timeout: 15000 });
  }
} finally {
  await navegador.close();
  servidor.kill();
}

fs.writeFileSync(path.join(SAIDA, 'front.json'), JSON.stringify(resultados, null, 2));
console.log(`\n${resultados.length - falhas}/${resultados.length} passaram`);
process.exit(falhas ? 1 : 0);
