// Versão "cola no site": um único <script> que a loja põe no tema.
//   <script src="https://SEU-SERVIDOR/widget/provador-widget.js" data-api="https://SEU-SERVIDOR" data-loja-id="minha-loja"></script>
// data-loja-id é o código da loja cadastrado no servidor (npm run lojas -- criar ...). O servidor
// confere o plano e o domínio; se a loja estiver sem provas no mês ou desativada, o botão não aparece.
// data-loja="Nome" (opcional) é o nome mostrado no aviso de privacidade; sem ele, vem do cadastro.
//
// O botão "Provar em mim" aparece sozinho abaixo do "Comprar" em toda página de produto de
// roupa, em qualquer plataforma (Nuvemshop, Shopify, WooCommerce, Tray, VTEX, site próprio...):
// veja como a página é lida em widget/pagina.js. Para desligar: data-auto="off".
// Visual (opcional), para cada loja combinar com o próprio tema:
//   data-cor="#ff6a00"      cor do botão e dos destaques do provador (padrão: a cor do texto da loja)
//   data-estilo="cheio"     botão preenchido na cor; o padrão é "contorno"
//   data-texto="Provar"     texto do botão (padrão: "Provar em mim")
//   data-marca="off"        esconde a assinatura "Provador por Vestiia" no rodapé
// Sem data-cor, a cor é copiada do botão "Comprar" da loja; a fonte já é a do site.
// Também funciona com botões manuais: <button data-provador-roupa="id-do-catalogo">Provar em mim</button>
import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import { Provador } from './widget/Provador.jsx';
import { usarArquivosDe } from './widget/checarFoto.js';
import { pecaDaPagina, lugarDoBotao, tamanhosDaPagina, comprarNaPagina, acharComprar, ehComprar, diagnostico } from './widget/pagina.js';
import { usarLoja, buscarLoja, registrarEvento } from './widget/api.js';
import css from './widget/provador.css?inline';

const script = document.currentScript;
const api = script?.dataset.api || '';
const lojaId = script?.dataset.lojaId || '';
let nomeLoja = script?.dataset.loja || '';
usarLoja(lojaId);
const automatico = script?.dataset.auto !== 'off';
const textoBotao = script?.dataset.texto || 'Provar em mim';
const cor = script?.dataset.cor || '';
const cheio = script?.dataset.estilo === 'cheio';
const marca = script?.dataset.marca !== 'off';
// Ajustes da loja no cadastro (seletores para sites que a leitura automática não entende).
let ajustes = {};

// Lê "#ff6a00" ou "rgb(255, 106, 0)" / "rgba(...)" e devolve [r, g, b, alfa].
function lerCor(texto) {
  const hex = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(texto.trim());
  if (hex) return [...hex.slice(1).map((h) => parseInt(h, 16)), 1];
  const rgb = /rgba?\(([^)]+)\)/.exec(texto);
  if (!rgb) return null;
  const [r, g, b, a = 1] = rgb[1].split(/[\s,/]+/).filter(Boolean).map(Number);
  return [r, g, b, a];
}
function luminancia([r, g, b]) {
  const l = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * l(r) + 0.7152 * l(g) + 0.0722 * l(b);
}
// Aplica a cor da loja nos destaques do provador, com texto preto ou branco (o que tiver mais contraste).
function usarCor(texto) {
  const c = lerCor(texto);
  if (!c) return;
  document.documentElement.style.setProperty('--pv-cor-loja', texto);
  document.documentElement.style.setProperty('--pv-cor-loja-texto', luminancia(c) > 0.4 ? '#111' : '#fff');
}
if (cor) usarCor(cor);
// A janela usa as fontes da loja: a do texto e a dos títulos (nome do produto).
function copiarFonteDaLoja() {
  document.documentElement.style.setProperty('--pv-fonte-loja', getComputedStyle(document.body).fontFamily);
}
function copiarFonteDoTitulo() {
  const titulo = document.querySelector('h1');
  if (titulo) document.documentElement.style.setProperty('--pv-fonte-titulo-loja', getComputedStyle(titulo).fontFamily);
}

// Sem data-cor: copia a cor de fundo do botão "Comprar" (se for uma cor de verdade, não branco/transparente).
let corCopiada = false;
function copiarCorDoComprar(comprar) {
  if (cor || corCopiada || !comprar) return;
  const fundo = getComputedStyle(comprar).backgroundColor;
  const c = lerCor(fundo);
  if (!c || c[3] < 0.5 || luminancia(c) > 0.85) return;
  corCopiada = true;
  usarCor(`rgb(${c[0]}, ${c[1]}, ${c[2]})`);
}

// Relatório da loja: depois de uma prova, o próximo clique em "Comprar" conta como compra após prova.
let esperandoCompra = null;
document.addEventListener('click', (e) => {
  if (esperandoCompra && ehComprar(e.target, document, ajustes)) {
    registrarEvento(api, 'comprou_apos_prova', esperandoCompra);
    esperandoCompra = null;
  }
}, true);

function Widget() {
  const [roupa, setRoupa] = useState(null); // id do catálogo (botões manuais)
  const [externa, setExterna] = useState(null); // peça lida da página
  useEffect(() => {
    const clique = (e) => {
      const b = e.target.closest('[data-provador-roupa]');
      if (b) { e.preventDefault(); registrarEvento(api, 'abriu', b.dataset.provadorRoupa); setRoupa(b.dataset.provadorRoupa); return; }
      if (e.target.closest('.pv-gatilho')) {
        e.preventDefault();
        const peca = pecaDaPagina(document, window, ajustes);
        registrarEvento(api, 'abriu', peca?.nome);
        setExterna(peca);
      }
    };
    document.addEventListener('click', clique);
    window.Provador = {
      abrir: (id) => setRoupa(id),
      abrirPeca: (peca) => setExterna(peca),
      // Para conferir uma loja: o que o provador enxerga nesta página. Com mostrar, põe o botão
      // mesmo sem a loja liberada no servidor (só na tela de quem testa).
      diagnostico: (opcoes = {}) => {
        if (opcoes.ajustes) ajustes = opcoes.ajustes;
        if (opcoes.mostrar) colocarBotao();
        if (opcoes.comprar !== undefined) return comprarNaPagina(opcoes.comprar, document, ajustes); // marca o tamanho e clica no "Comprar"
        return diagnostico(document, window, ajustes);
      },
    };
    return () => document.removeEventListener('click', clique);
  }, []);
  const fechar = () => { setRoupa(null); setExterna(null); };
  // Na página de produto da loja: escolher o tamanho e pôr no carrinho direto do resultado.
  const compra = externa && acharComprar(document, ajustes)
    ? { tamanhos: () => tamanhosDaPagina(document, ajustes), comprar: (t) => comprarNaPagina(t, document, ajustes) } : null;
  return <Provador aberto={!!roupa || !!externa} roupaInicial={roupa} pecaExterna={externa} api={api} loja={nomeLoja || 'esta loja'} marca={marca} compra={compra} onFechar={fechar}
    onProvou={(peca) => { esperandoCompra = peca?.nome || 'peça'; }} />;
}

// Põe o botão abaixo do "Comprar". O tema da loja às vezes redesenha essa parte
// (troca de tamanho/cor), então o botão é recolocado se sumir.
let botaoContado = false;
function colocarBotao() {
  if (document.querySelector('.pv-gatilho')) return; // já está na página (checagem barata primeiro)
  const peca = pecaDaPagina(document, window, ajustes);
  if (!peca) return;
  const lugar = lugarDoBotao(document, ajustes);
  if (!lugar) return;
  const botao = document.createElement('button');
  botao.type = 'button';
  botao.className = cheio ? 'pv-gatilho pv-cheio' : 'pv-gatilho';
  botao.textContent = textoBotao;
  // Copia o arredondamento do "Comprar" da loja, para o botão parecer parte do tema.
  const comprar = acharComprar(document, ajustes);
  if (comprar) {
    botao.style.borderRadius = getComputedStyle(comprar).borderRadius;
    document.documentElement.style.setProperty('--pv-raio-loja', getComputedStyle(comprar).borderRadius);
  }
  copiarCorDoComprar(comprar);
  copiarFonteDoTitulo();
  if (lugar.como === 'dentro') lugar.el.appendChild(botao);
  else lugar.el.insertAdjacentElement('afterend', botao);
  // O tema pode redesenhar e o botão ser recolocado: conta uma vez por página.
  if (!botaoContado) { botaoContado = true; registrarEvento(api, 'botao', peca.nome); }
}

usarArquivosDe((api || location.origin) + '/mediapipe/');
const estilo = document.createElement('style');
estilo.textContent = css;
document.head.appendChild(estilo);

// Lojas fora da Nuvemshop podem colar a tag no <head>, antes de existir o <body>: espera a página.
function iniciar() {
  copiarFonteDaLoja();
  copiarFonteDoTitulo();
  const raiz = document.createElement('div');
  raiz.id = 'provador-virtual';
  document.body.appendChild(raiz);
  createRoot(raiz).render(<Widget />);
  if (automatico) iniciarBotao();
}

// Só mostra o botão se o servidor liberar: loja ativa, site certo e provas no mês
// (sem código de loja, só se o servidor aceitar sites sem cadastro).
async function iniciarBotao() {
  const situacao = await buscarLoja(api);
  if (!situacao?.disponivel) return;
  nomeLoja ||= situacao.nome || '';
  if (situacao.ajustes && typeof situacao.ajustes === 'object') ajustes = situacao.ajustes;
  colocarBotao();
  let agendado = false;
  new MutationObserver(() => {
    if (agendado) return;
    agendado = true;
    requestAnimationFrame(() => { agendado = false; colocarBotao(); });
  }).observe(document.body, { childList: true, subtree: true });
}

if (document.body) iniciar();
else document.addEventListener('DOMContentLoaded', iniciar, { once: true });
