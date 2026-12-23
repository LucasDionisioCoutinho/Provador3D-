// Vestiia · versão 3D do site: rolagem suave (Lenis), animações presas à rolagem (GSAP
// ScrollTrigger) e a cena 3D do fundo (cena.js). Quem pede ao sistema para reduzir animações vê
// tudo parado e no lugar; sem WebGL, o fundo vira um degradê.
import '@fontsource/figtree/latin-400.css';
import '@fontsource/figtree/latin-500.css';
import '@fontsource/figtree/latin-600.css';
import '@fontsource/sora/latin-500.css';
import '@fontsource/sora/latin-600.css';
import '@fontsource/sora/latin-700.css';
import './estilo.css';
import Lenis from 'lenis';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { iniciarDemo } from './demo.js';

gsap.registerPlugin(ScrollTrigger);
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const reduzir = matchMedia('(prefers-reduced-motion: reduce)').matches;
const celular = () => window.innerWidth < 768;

/* ---------- WhatsApp: comercial por padrão; data-wa-para="suporte" vai para implantação ---------- */
const WHATSAPP = { comercial: '5511940387779', suporte: '5511916776355' };
for (const a of $$('[data-wa]')) {
  a.href = `https://wa.me/${WHATSAPP[a.dataset.waPara] || WHATSAPP.comercial}?text=${encodeURIComponent(a.dataset.wa)}`;
  a.target = '_blank';
  a.rel = 'noopener';
}

/* ---------- Cena 3D ----------
   A biblioteca 3D é o arquivo mais pesado do site, então ela só é baixada depois que a página
   abriu e o navegador ficou livre: o texto e o espelho aparecem na hora, e o fundo 3D entra
   suavemente em seguida (ver .cena-pronta no CSS). */
let cena = null;
async function iniciar3D() {
  try {
    const { criarCena } = await import('./cena.js');
    cena = criarCena($('#cena'), { leve: celular() || (navigator.hardwareConcurrency || 8) <= 4, parado: reduzir });
    posAneis(true);
    cena.progresso(ScrollTrigger.maxScroll(window) ? window.scrollY / ScrollTrigger.maxScroll(window) : 0);
    requestAnimationFrame(() => document.documentElement.classList.add('cena-pronta'));
  } catch {
    document.documentElement.classList.add('sem-webgl');
  }
}
const quandoLivre = window.requestIdleCallback || ((fn) => setTimeout(fn, 300));
if (document.readyState === 'complete') quandoLivre(iniciar3D, { timeout: 2000 });
else window.addEventListener('load', () => quandoLivre(iniciar3D, { timeout: 2000 }), { once: true });

/* ---------- Espelho da abertura ----------
   O scanner desce vestindo uma peça, sobe trocando por outra, desce voltando à foto da cliente,
   e assim por diante. Os anéis 3D giram em volta dele e somem quando a abertura sai da tela. */
const palcoEspelho = $('.espelho-palco');
const espelho = $('.espelho');
// Duas camadas: a de baixo está à vista; a de cima recebe a roupa nova e é revelada pelo scanner.
let camadaBase = $('.camada-base', espelho), camadaNova = $('.camada-nova', espelho);
const statusEspelho = $('.espelho-status span', espelho);
const pecaEspelho = $('.peca', espelho);
const PASSOS = [
  { foto: '/img/resultado-mulher-vestido.webp', peca: '/img/peca-vestido.webp', nome: 'Vestido midi' },
  { foto: '/img/resultado-mulher-jaqueta.webp', peca: '/img/peca-jaqueta.webp', nome: 'Jaqueta jeans' },
  { foto: '/img/modelo-mulher.webp' },
];
// As fotos das próximas roupas são baixadas logo que a abertura termina de carregar.
const baixarFotos = () => { for (const p of PASSOS) { new Image().src = p.foto; if (p.peca) new Image().src = p.peca; } };
if (document.readyState === 'complete') baixarFotos(); else window.addEventListener('load', baixarFotos, { once: true });

let passo = 0, descendo = true, tweenEspelho = null, espelhoVisivel = true;
const esperar = (seg, fn) => { tweenEspelho = gsap.delayedCall(seg, fn); if (!espelhoVisivel) tweenEspelho.pause(); };

async function escanear() {
  const p = PASSOS[passo];
  camadaNova.src = p.foto;
  // Só começa a varrer quando a foto nova já chegou (em internet lenta, não varre "no vazio").
  try { await camadaNova.decode(); } catch { /* segue mesmo assim */ }
  espelho.classList.toggle('subindo', !descendo);
  espelho.classList.remove('pronto');
  espelho.classList.add('escaneando');
  statusEspelho.textContent = p.nome ? 'Vestindo a peça…' : 'Voltando à foto da cliente…';
  if (p.peca) {
    $('img', pecaEspelho).src = p.peca;
    $('b', pecaEspelho).textContent = p.nome;
    pecaEspelho.classList.add('visivel');
  } else pecaEspelho.classList.remove('visivel');
  tweenEspelho = gsap.fromTo(espelho, { '--y': 0 }, { '--y': 1, duration: reduzir ? 0.01 : 2.2, ease: 'power1.inOut', onComplete: concluir });
  if (!espelhoVisivel) tweenEspelho.pause();
}

function concluir() {
  const p = PASSOS[passo];
  espelho.classList.remove('escaneando');
  espelho.classList.toggle('pronto', Boolean(p.nome));
  statusEspelho.textContent = p.nome ? 'Resultado' : 'Foto da cliente';
  // As camadas trocam de papel: a que acabou de ser revelada passa a ser a de baixo, e a antiga
  // vai para cima, escondida, esperando a próxima roupa. Nenhuma foto à vista é redesenhada.
  camadaNova.classList.replace('camada-nova', 'camada-base');
  camadaBase.classList.replace('camada-base', 'camada-nova');
  [camadaBase, camadaNova] = [camadaNova, camadaBase];
  gsap.set(espelho, { '--y': 0 });
  passo = (passo + 1) % PASSOS.length;
  descendo = !descendo;
  esperar(reduzir ? 4 : 2.6, escanear);
}
esperar(1.4, escanear);

// Pausa quando o espelho sai da tela (economiza bateria no celular).
new IntersectionObserver(([e]) => {
  espelhoVisivel = e.isIntersecting;
  if (espelhoVisivel) tweenEspelho?.resume(); else tweenEspelho?.pause();
}).observe(espelho);

// Inclinação 3D acompanhando o mouse (no computador).
if (!reduzir) {
  palcoEspelho.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const r = palcoEspelho.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
    gsap.to(espelho, { rotateY: x * 14, rotateX: -y * 10, duration: 0.6, ease: 'power3.out' });
  });
  palcoEspelho.addEventListener('pointerleave', () => gsap.to(espelho, { rotateY: 0, rotateX: 0, duration: 0.8, ease: 'power3.out' }));
}

// Os anéis 3D ficam centrados no espelho e do tamanho dele; somem depois da abertura.
let aneisAbertos = true;
const posAneis = (imediato = false) => {
  if (!cena) return;
  const r = palcoEspelho.getBoundingClientRect();
  const nx = ((r.left + r.width / 2) / window.innerWidth) * 2 - 1;
  const ny = -(((r.top + r.height / 2) / window.innerHeight) * 2 - 1);
  const m = cena.mundo(nx, ny);
  const s = ((espelho.offsetHeight / window.innerHeight) * m.altura * 0.62) / 2.3;
  cena.definirAlvo(aneisAbertos ? { x: m.x, y: m.y, s } : { x: m.x, y: m.y + 1.5, s: 0 }, imediato);
};

window.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  cena?.mouse((e.clientX / window.innerWidth) * 2 - 1, -((e.clientY / window.innerHeight) * 2 - 1));
}, { passive: true });

/* ---------- Rolagem suave ---------- */
let lenis = null;
if (!reduzir) {
  lenis = new Lenis({ lerp: 0.09, smoothWheel: true });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((t) => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
}
for (const a of $$('a[href^="#"]')) {
  a.addEventListener('click', (e) => {
    const destino = a.getAttribute('href');
    if (destino.length < 2) return;
    e.preventDefault();
    if (lenis) lenis.scrollTo(destino, { offset: 0, duration: 1.4 });
    else $(destino)?.scrollIntoView();
  });
}

/* ---------- Abertura ---------- */
if (!reduzir) {
  gsap.from('.abertura .linha > span', { yPercent: 115, duration: 1.2, ease: 'expo.out', stagger: 0.12, delay: 0.15 });
  gsap.from(['.abertura .selo', '.abertura .lead', '.abertura .acoes', '.abertura .numeros', '.topo'], { y: 24, opacity: 0, duration: 1, ease: 'power3.out', stagger: 0.08, delay: 0.45 });
  for (const b of $$('[data-conta]')) {
    const fim = Number(b.dataset.conta), obj = { v: 0 };
    gsap.to(obj, { v: fim, duration: 1.6, ease: 'power2.out', delay: 0.8, onUpdate: () => { b.textContent = Math.round(obj.v); } });
  }
}

/* ---------- Os anéis somem depois da abertura e acompanham o espelho enquanto ela rola ---------- */
ScrollTrigger.create({
  trigger: '#inicio', start: 'top top', end: 'bottom 55%',
  onLeave: () => { aneisAbertos = false; posAneis(); },
  onEnterBack: () => { aneisAbertos = true; posAneis(); },
});
ScrollTrigger.create({ start: 0, end: 'max', onUpdate: (s) => { cena?.progresso(s.progress); if (aneisAbertos) posAneis(); } });
window.addEventListener('resize', () => posAneis());

/* ---------- Demonstração ao vivo ---------- */
iniciarDemo({
  reduzir,
  rolarPara: (el) => (lenis ? lenis.scrollTo(el, { offset: -(window.innerHeight / 2) + el.getBoundingClientRect().height / 2, duration: 1 }) : el.scrollIntoView({ block: 'center' })),
});

/* ---------- Elementos que surgem ao rolar ----------
   Só sobem e aparecem (sem inclinar, para um cartão nunca invadir o vizinho). Os que entram
   juntos na tela, como os cartões de uma fileira, aparecem um depois do outro. */
if (!reduzir) {
  gsap.set('[data-surge]', { opacity: 0, y: 40 });
  ScrollTrigger.batch('[data-surge]', {
    start: 'top 90%',
    once: true,
    onEnter: (els) => gsap.to(els, { opacity: 1, y: 0, duration: 0.8, ease: 'power3.out', stagger: 0.1, clearProps: 'transform' }),
  });
}

/* ---------- Cartões de vidro: brilho e inclinação seguindo o mouse ---------- */
for (const c of $$('.vidro')) {
  c.addEventListener('pointermove', (e) => {
    const r = c.getBoundingClientRect();
    c.style.setProperty('--mx', `${e.clientX - r.left}px`);
    c.style.setProperty('--my', `${e.clientY - r.top}px`);
    if (reduzir || e.pointerType !== 'mouse' || c.closest('.faq')) return;
    const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
    gsap.to(c, { rotateY: x * 8, rotateX: -y * 8, transformPerspective: 900, duration: 0.5, ease: 'power2.out' });
  });
  c.addEventListener('pointerleave', () => !reduzir && gsap.to(c, { rotateY: 0, rotateX: 0, duration: 0.7, ease: 'power3.out' }));
}

/* ---------- Topo fica de vidro depois da abertura ---------- */
ScrollTrigger.create({ start: 80, end: 'max', onToggle: (s) => $('.topo').classList.toggle('rolado', s.isActive) });

window.addEventListener('load', () => ScrollTrigger.refresh());
