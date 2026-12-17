// Versão "cola no site": um único <script> que a loja põe no tema.
//   <script src="https://SEU-SERVIDOR/widget/provador-widget.js" data-api="https://SEU-SERVIDOR" data-loja="Minha Loja"></script>
//
// Em loja Nuvemshop, o botão "Provar em mim" aparece sozinho abaixo do "Comprar" em toda
// página de produto de roupa (lê nome e foto da própria página). Para desligar: data-auto="off".
// Visual (opcional), para cada loja combinar com o próprio tema:
//   data-cor="#ff6a00"      cor do botão e dos destaques do provador (padrão: a cor do texto da loja)
//   data-estilo="cheio"     botão preenchido na cor; o padrão é "contorno"
//   data-texto="Provar"     texto do botão (padrão: "Provar em mim")
// Também funciona com botões manuais: <button data-provador-roupa="id-do-catalogo">Provar em mim</button>
import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import { Provador } from './widget/Provador.jsx';
import { usarArquivosDe } from './widget/checarFoto.js';
import { pecaDaPagina, lugarDoBotao } from './widget/nuvemshop.js';
import css from './widget/provador.css?inline';

const script = document.currentScript;
const api = script?.dataset.api || '';
const loja = script?.dataset.loja || 'esta loja';
const automatico = script?.dataset.auto !== 'off';
const textoBotao = script?.dataset.texto || 'Provar em mim';
const cor = script?.dataset.cor || '';
const cheio = script?.dataset.estilo === 'cheio';

// Texto preto ou branco sobre a cor da loja, o que tiver mais contraste.
function textoSobre(hex) {
  const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex.trim());
  if (!m) return '#fff';
  const [r, g, b] = m.slice(1).map((h) => { const c = parseInt(h, 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#111' : '#fff';
}
if (cor) {
  document.documentElement.style.setProperty('--pv-cor-loja', cor);
  document.documentElement.style.setProperty('--pv-cor-loja-texto', textoSobre(cor));
}

function Widget() {
  const [roupa, setRoupa] = useState(null); // id do catálogo (botões manuais)
  const [externa, setExterna] = useState(null); // peça lida da página
  useEffect(() => {
    const clique = (e) => {
      const b = e.target.closest('[data-provador-roupa]');
      if (b) { e.preventDefault(); setRoupa(b.dataset.provadorRoupa); return; }
      if (e.target.closest('.pv-gatilho')) { e.preventDefault(); setExterna(pecaDaPagina()); }
    };
    document.addEventListener('click', clique);
    window.Provador = { abrir: (id) => setRoupa(id), abrirPeca: (peca) => setExterna(peca) };
    return () => document.removeEventListener('click', clique);
  }, []);
  const fechar = () => { setRoupa(null); setExterna(null); };
  return <Provador aberto={!!roupa || !!externa} roupaInicial={roupa} pecaExterna={externa} api={api} loja={loja} onFechar={fechar} />;
}

// Põe o botão abaixo do "Comprar". O tema da loja às vezes redesenha essa parte
// (troca de tamanho/cor), então o botão é recolocado se sumir.
function colocarBotao() {
  if (!pecaDaPagina() || document.querySelector('.pv-gatilho')) return;
  const lugar = lugarDoBotao();
  if (!lugar) return;
  const botao = document.createElement('button');
  botao.type = 'button';
  botao.className = cheio ? 'pv-gatilho pv-cheio' : 'pv-gatilho';
  botao.textContent = textoBotao;
  // Copia o arredondamento do "Comprar" da loja, para o botão parecer parte do tema.
  const comprar = document.querySelector('[data-store="product-buy-button"]');
  if (comprar) botao.style.borderRadius = getComputedStyle(comprar).borderRadius;
  lugar.insertAdjacentElement('afterend', botao);
}

usarArquivosDe((api || location.origin) + '/mediapipe/');
const estilo = document.createElement('style');
estilo.textContent = css;
document.head.appendChild(estilo);

const raiz = document.createElement('div');
raiz.id = 'provador-virtual';
document.body.appendChild(raiz);
createRoot(raiz).render(<Widget />);

if (automatico) {
  colocarBotao();
  let agendado = false;
  new MutationObserver(() => {
    if (agendado) return;
    agendado = true;
    requestAnimationFrame(() => { agendado = false; colocarBotao(); });
  }).observe(document.body, { childList: true, subtree: true });
}
