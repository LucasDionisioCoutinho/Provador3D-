// Demonstração ao vivo (a mesma do site atual): foto de exemplo mostra uma prova já pronta, sem
// gastar nada; com a própria foto chama o provador de verdade (limite por dia, caixa de
// concordância e "não sou um robô"). O resultado aparece com uma varredura de luz de cima a baixo.
import { gsap } from 'gsap';

// No computador ou no celular pela rede de casa (localhost, 192.168.x.x…): usa o servidor da
// própria máquina e a chave de teste da Cloudflare (sempre aprova). No ar: o servidor da Vestiia.
const LOCAL = /^(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/.test(location.hostname);
const API = LOCAL ? `http://${location.hostname}:3001` : 'https://api.vestiia.com.br';
const TURNSTILE_SITEKEY = LOCAL ? '1x00000000000000000000AA' : '0x4AAAAAAG-ziOEZIf-yhcwV';

const PECAS = {
  camisa: { id: 'demo-camisa-listrada', nome: 'camisa de time', exemplo: 'homem', resultado: '/img/resultado-homem-camisa.webp' },
  vestido: { id: 'demo-vestido-terracota', nome: 'vestido midi', exemplo: 'mulher', resultado: '/img/resultado-mulher-vestido.webp' },
  jaqueta: { id: 'demo-jaqueta-jeans', nome: 'jaqueta jeans', exemplo: 'mulher', resultado: '/img/resultado-mulher-jaqueta.webp' },
};
const EXEMPLOS = {
  homem: { src: '/img/modelo-homem.webp', alt: 'Foto de exemplo: homem de camiseta cinza e calça jeans' },
  mulher: { src: '/img/modelo-mulher.webp', alt: 'Foto de exemplo: mulher de camiseta branca e calça jeans' },
};
const ETAPAS = [
  [0, 'Analisando a foto…'],
  [4, 'Vestindo a peça…'],
  [14, 'Ajustando os detalhes…'],
  [26, 'Quase lá: o servidor estava em repouso e está acordando…'],
];

export function iniciarDemo({ rolarPara, reduzir }) {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const estado = { peca: 'camisa', fonte: 'exemplo', arquivo: null, urlMinha: null, urlResultado: null, token: '', provando: false };
  const palco = $('#palco'), palcoImg = $('#palco-img'), palcoRes = $('#palco-resultado');
  const etiqueta = $('#palco-etiqueta'), status = $('#status'), aviso = $('#aviso');
  const botaoProvar = $('#provar'), alternar = $('#alternar'), depois = $('#depois-acoes');

  // Id aleatório deste navegador, só para o limite diário da demo (não identifica a pessoa).
  const visitante = (() => {
    try {
      let id = localStorage.getItem('vestiia-demo');
      if (!id) localStorage.setItem('vestiia-demo', (id = crypto.randomUUID()));
      return id;
    } catch { return ''; }
  })();

  const mostrarAviso = (texto) => { aviso.textContent = texto || ''; aviso.hidden = !texto; };
  const fotoAtual = () => (estado.fonte === 'minha' && estado.urlMinha ? { src: estado.urlMinha, alt: 'Sua foto' } : EXEMPLOS[PECAS[estado.peca].exemplo]);
  const revelar = (v, animar) => {
    gsap.killTweensOf(palco);
    if (!animar || reduzir) return palco.style.setProperty('--r', v);
    gsap.fromTo(palco, { '--r': v ? 0 : 1 }, { '--r': v, duration: 1.4, ease: 'power2.inOut', onStart: () => palco.classList.add('revelando'), onComplete: () => palco.classList.remove('revelando') });
  };

  function mostrarFoto() {
    const f = fotoAtual();
    palcoImg.src = f.src; palcoImg.alt = f.alt;
    revelar(0);
    palco.dataset.estado = 'foto';
    etiqueta.textContent = estado.fonte === 'minha' && estado.urlMinha ? 'Sua foto' : 'Foto de exemplo';
    alternar.hidden = true; depois.hidden = true; botaoProvar.hidden = false;
    status.textContent = estado.fonte === 'minha' && !estado.arquivo ? 'Envie uma foto para provar.' : '';
  }

  function ver(vista, animar = true) {
    const resultado = vista === 'resultado';
    palco.dataset.estado = resultado ? 'resultado' : 'foto';
    etiqueta.textContent = resultado ? 'Resultado' : (estado.fonte === 'minha' ? 'Sua foto' : 'Foto de exemplo');
    revelar(resultado ? 1 : 0, animar);
    for (const b of alternar.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.vista === vista));
  }
  for (const b of alternar.querySelectorAll('button')) b.addEventListener('click', () => ver(b.dataset.vista));

  const escolher = (grupo, atributo, valor) => { for (const b of $$(`${grupo} [role="radio"]`)) b.setAttribute('aria-checked', String(b.dataset[atributo] === valor)); };
  for (const grupo of $$('.demo [role="radiogroup"]')) {
    grupo.addEventListener('keydown', (e) => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
      const itens = [...grupo.querySelectorAll('[role="radio"]')];
      const i = itens.indexOf(document.activeElement);
      const prox = itens[(i + (['ArrowRight', 'ArrowDown'].includes(e.key) ? 1 : -1) + itens.length) % itens.length];
      prox.focus(); prox.click(); e.preventDefault();
    });
  }

  for (const b of $$('.opcao-peca')) {
    b.addEventListener('click', () => {
      if (estado.provando) return;
      estado.peca = b.dataset.peca;
      escolher('.pecas', 'peca', estado.peca);
      mostrarAviso(''); mostrarFoto();
    });
  }
  for (const b of $$('.fonte')) {
    b.addEventListener('click', () => {
      if (estado.provando) return;
      estado.fonte = b.dataset.fonte;
      escolher('.fontes', 'fonte', estado.fonte);
      $('.minha-foto').hidden = estado.fonte !== 'minha';
      mostrarAviso(''); mostrarFoto();
      if (estado.fonte === 'minha') prepararCaptcha();
    });
  }

  // Diminui a foto no próprio aparelho (até 1600 px, JPEG): envia mais rápido e fica abaixo de 5 MB.
  async function reduzirFoto(arquivo) {
    const bmp = await createImageBitmap(arquivo, { imageOrientation: 'from-image' });
    const escala = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * escala); c.height = Math.round(bmp.height * escala);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    return new Promise((ok, erro) => c.toBlob((b) => (b ? ok(b) : erro(new Error('foto'))), 'image/jpeg', 0.9));
  }
  $('#arquivo').addEventListener('change', async (e) => {
    const original = e.target.files?.[0];
    if (!original) return;
    mostrarAviso('');
    try { estado.arquivo = await reduzirFoto(original); } catch {
      estado.arquivo = null;
      return mostrarAviso('Não conseguimos abrir essa foto. Tente uma foto em JPG ou PNG.');
    }
    if (estado.urlMinha) URL.revokeObjectURL(estado.urlMinha);
    estado.urlMinha = URL.createObjectURL(estado.arquivo);
    $('#arquivo-nome').textContent = 'Trocar foto';
    mostrarFoto();
  });

  // Turnstile: carrega só quando a pessoa escolhe usar a própria foto.
  let captchaId = null;
  function prepararCaptcha() {
    if (captchaId !== null) return;
    captchaId = 'carregando';
    window.aoCarregarTurnstile = () => {
      captchaId = window.turnstile.render('#captcha', {
        sitekey: TURNSTILE_SITEKEY, language: 'pt-br', theme: 'dark',
        callback: (t) => { estado.token = t; },
        'expired-callback': () => { estado.token = ''; },
      });
    };
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=aoCarregarTurnstile';
    s.async = true;
    document.head.append(s);
  }
  function renovarCaptcha() {
    estado.token = '';
    if (window.turnstile && captchaId && captchaId !== 'carregando') window.turnstile.reset(captchaId);
  }

  function mostrarRestantes(n, motivo) {
    const el = $('#restantes');
    if (motivo === 'teto') el.textContent = 'Encerrada por hoje';
    else if (n === 0) el.textContent = 'Você já usou as de hoje';
    else el.textContent = n === 1 ? 'Resta 1 prova grátis hoje' : `${n} provas grátis por dia`;
  }
  // Também acorda o servidor, que no plano grátis dorme quando fica parado.
  fetch(`${API}/api/demo`, { headers: { 'X-Visitante': visitante } })
    .then((r) => (r.ok ? r.json() : null)).then((d) => d && mostrarRestantes(d.restantes, d.motivo)).catch(() => {});

  let relogio = null;
  function comecarEspera() {
    estado.provando = true;
    botaoProvar.disabled = true;
    mostrarAviso('');
    alternar.hidden = true; depois.hidden = true;
    palco.dataset.estado = 'provando';
    etiqueta.textContent = 'Provando';
    const inicio = Date.now();
    const passo = () => { status.textContent = ETAPAS.filter(([t]) => (Date.now() - inicio) / 1000 >= t).pop()[1]; };
    passo();
    relogio = setInterval(passo, 500);
    if (matchMedia('(max-width: 899px)').matches) rolarPara(palco);
  }
  function terminarEspera() {
    clearInterval(relogio);
    estado.provando = false;
    botaoProvar.disabled = false;
    status.textContent = '';
  }
  function mostrarResultado(url, legenda) {
    estado.urlResultado = url;
    botaoProvar.hidden = true;
    mostrarAviso('');
    const pronto = () => { alternar.hidden = false; depois.hidden = false; ver('resultado'); status.textContent = legenda; };
    palcoRes.onload = pronto;
    palcoRes.src = url;
    if (palcoRes.complete) { palcoRes.onload = null; pronto(); }
  }

  function faltando(seletor, texto) {
    mostrarAviso(texto);
    const alvo = $(seletor);
    rolarPara(alvo);
    if (seletor === '.aceite') { alvo.classList.add('falta'); $('#aceite').focus({ preventScroll: true }); }
  }
  $('#aceite').addEventListener('change', (e) => {
    $('.aceite').classList.toggle('falta', !e.target.checked && !aviso.hidden);
    if (e.target.checked) mostrarAviso('');
  });

  botaoProvar.addEventListener('click', async () => {
    if (estado.provando) return;
    const peca = PECAS[estado.peca];
    if (estado.fonte === 'exemplo') {
      // Prova já pronta (feita com o mesmo provador): mostra a varredura e revela.
      comecarEspera();
      await new Promise((r) => setTimeout(r, reduzir ? 1200 : 2600));
      terminarEspera();
      return mostrarResultado(peca.resultado, 'Prova feita pela Vestiia com a foto de exemplo.');
    }
    if (!estado.arquivo) return faltando('.enviar', 'Envie uma foto sua para provar.');
    if (!$('#aceite').checked) return faltando('.aceite', 'Marque a caixa de concordância para provar.');
    if (!estado.token) return faltando('#captcha', 'Confirme que você não é um robô.');

    const corpo = new FormData();
    corpo.append('roupa', peca.id);
    corpo.append('cf', estado.token);
    corpo.append('aceite', 'demo-2026-12-19'); // versão do texto da caixa de concordância
    corpo.append('foto', estado.arquivo, 'foto.jpg');
    comecarEspera();
    try {
      const r = await fetch(`${API}/api/demo/provar`, { method: 'POST', body: corpo, headers: { 'X-Visitante': visitante }, signal: AbortSignal.timeout(120000) });
      const restantes = r.headers.get('X-Provas-Restantes');
      if (!r.ok) {
        const erro = await r.json().catch(() => ({}));
        terminarEspera(); mostrarFoto();
        if (restantes !== null) mostrarRestantes(Number(restantes), erro.mensagem?.includes('fechou') ? 'teto' : null);
        return mostrarAviso(erro.mensagem || 'Não conseguimos fazer a prova agora. Tente de novo em alguns minutos.');
      }
      const blob = await r.blob();
      terminarEspera();
      if (estado.urlResultado?.startsWith('blob:')) URL.revokeObjectURL(estado.urlResultado);
      mostrarResultado(URL.createObjectURL(blob), 'Pronto! Compare com a sua foto.');
      if (restantes !== null) mostrarRestantes(Number(restantes));
    } catch {
      terminarEspera(); mostrarFoto();
      mostrarAviso('O provador demorou para responder. Confira a internet e tente de novo.');
    } finally {
      renovarCaptcha();
    }
  });

  $('#outra').addEventListener('click', () => { mostrarFoto(); rolarPara($('.pecas')); });
  mostrarFoto();
}
