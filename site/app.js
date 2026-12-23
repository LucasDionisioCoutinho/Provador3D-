// Vestiia · site: links do WhatsApp, antes/depois arrastável e a demonstração ao vivo.

// Testando no computador ou no celular pela rede de casa (localhost, 192.168.x.x…): usa o
// servidor da própria máquina e a chave de teste da Cloudflare (sempre aprova). No ar: o do Render.
const LOCAL = /^(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/.test(location.hostname);
// Servidor do provador (no Render).
const API = LOCAL ? `http://${location.hostname}:3001` : 'https://api.vestiia.com.br';
// Chave pública do Cloudflare Turnstile ("não sou um robô"); a secreta fica só no servidor (TURNSTILE_SECRET).
const TURNSTILE_SITEKEY = LOCAL ? '1x00000000000000000000AA' : '0x4AAAAAAG-ziOEZIf-yhcwV';
// Dois WhatsApp: comercial (planos, assinar) e implantação/suporte (teste grátis, instalar, dúvidas técnicas).
// Botão sem data-wa-para vai para o comercial.
const WHATSAPP = { comercial: '5511940387779', suporte: '5511916776355' };

// Peças da demonstração (criadas por IA). "exemplo": a foto de exemplo que combina com a peça;
// "resultado": a prova já pronta com ela, para a foto de exemplo não gastar nada.
const PECAS = {
  camisa: { id: 'demo-camisa-listrada', nome: 'camisa de time', exemplo: 'homem', resultado: 'img/resultado-homem-camisa.webp' },
  vestido: { id: 'demo-vestido-terracota', nome: 'vestido midi', exemplo: 'mulher', resultado: 'img/resultado-mulher-vestido.webp' },
  jaqueta: { id: 'demo-jaqueta-jeans', nome: 'jaqueta jeans', exemplo: 'mulher', resultado: 'img/resultado-mulher-jaqueta.webp' },
};
const EXEMPLOS = {
  homem: { src: 'img/modelo-homem.webp', alt: 'Foto de exemplo: homem de camiseta cinza e calça jeans' },
  mulher: { src: 'img/modelo-mulher.webp', alt: 'Foto de exemplo: mulher de camiseta branca e calça jeans' },
};

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const reduzir = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- WhatsApp ---------- */
for (const a of $$('[data-wa]')) {
  a.href = `https://wa.me/${WHATSAPP[a.dataset.waPara] || WHATSAPP.comercial}?text=${encodeURIComponent(a.dataset.wa)}`;
  a.target = '_blank';
  a.rel = 'noopener';
}

// O botão flutuante sai enquanto a demonstração está na tela: lá ele cobriria os controles
// e já existe o "Quero na minha loja".
const flutuante = $('.whats-flutuante');
new IntersectionObserver(([e]) => flutuante.classList.toggle('escondido', e.isIntersecting), { threshold: 0.15 })
  .observe($('#demo'));

/* ---------- Antes e depois ---------- */
const comparar = $('.comparar');
const controle = $('.comparar-controle');
const moverComparar = (v) => comparar.style.setProperty('--pos', `${v}%`);
controle.addEventListener('input', () => moverComparar(controle.value));
// Um vaivém curto mostra que dá para arrastar (só uma vez, e não com movimento reduzido).
if (!reduzir) {
  let t0;
  const animar = (t) => {
    t0 ??= t;
    const p = Math.min(1, (t - t0) / 1800);
    const v = 50 + Math.sin(p * Math.PI * 2) * 22;
    moverComparar(v);
    controle.value = v;
    if (p < 1 && !controle.matches(':active')) requestAnimationFrame(animar);
  };
  setTimeout(() => requestAnimationFrame(animar), 900);
}

/* ---------- Demonstração ---------- */
const estado = { peca: 'camisa', fonte: 'exemplo', arquivo: null, urlMinha: null, urlResultado: null, token: '', provando: false };
const palco = $('#palco');
const palcoImg = $('#palco-img');
const etiqueta = $('#palco-etiqueta');
const status = $('#status');
const aviso = $('#aviso');
const botaoProvar = $('#provar');
const alternar = $('#alternar');
const depois = $('#depois-acoes');

// Id aleatório deste navegador, só para o limite diário da demo (não identifica a pessoa).
const visitante = (() => {
  try {
    let id = localStorage.getItem('vestiia-demo');
    if (!id) localStorage.setItem('vestiia-demo', (id = crypto.randomUUID()));
    return id;
  } catch { return ''; }
})();

function mostrarAviso(texto) {
  aviso.textContent = texto || '';
  aviso.hidden = !texto;
}

function fotoAtual() {
  if (estado.fonte === 'minha' && estado.urlMinha) return { src: estado.urlMinha, alt: 'Sua foto' };
  return EXEMPLOS[PECAS[estado.peca].exemplo];
}

// Volta o palco para a foto (sem resultado).
function mostrarFoto() {
  const f = fotoAtual();
  palcoImg.src = f.src;
  palcoImg.alt = f.alt;
  palco.dataset.estado = 'foto';
  etiqueta.textContent = estado.fonte === 'minha' && estado.urlMinha ? 'Sua foto' : 'Foto de exemplo';
  alternar.hidden = true;
  depois.hidden = true;
  botaoProvar.hidden = false;
  status.textContent = estado.fonte === 'minha' && !estado.arquivo ? 'Envie uma foto para provar.' : '';
}

function ver(vista) {
  const resultado = vista === 'resultado';
  palcoImg.src = resultado ? estado.urlResultado : fotoAtual().src;
  palcoImg.alt = resultado ? `Resultado: a foto com a ${PECAS[estado.peca].nome}` : fotoAtual().alt;
  palco.dataset.estado = resultado ? 'resultado' : 'foto';
  etiqueta.textContent = resultado ? 'Resultado' : (estado.fonte === 'minha' ? 'Sua foto' : 'Foto de exemplo');
  for (const b of alternar.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.vista === vista));
}
for (const b of alternar.querySelectorAll('button')) b.addEventListener('click', () => ver(b.dataset.vista));

function escolher(grupo, atributo, valor) {
  for (const b of $$(`${grupo} [role="radio"]`)) b.setAttribute('aria-checked', String(b.dataset[atributo] === valor));
}
// Setas do teclado nos grupos de escolha (padrão de radiogroup).
for (const grupo of $$('[role="radiogroup"]')) {
  grupo.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    const itens = [...grupo.querySelectorAll('[role="radio"]')];
    const i = itens.indexOf(document.activeElement);
    const prox = itens[(i + (['ArrowRight', 'ArrowDown'].includes(e.key) ? 1 : -1) + itens.length) % itens.length];
    prox.focus();
    prox.click();
    e.preventDefault();
  });
}

for (const b of $$('.peca')) {
  b.addEventListener('click', () => {
    if (estado.provando) return;
    estado.peca = b.dataset.peca;
    escolher('.pecas', 'peca', estado.peca);
    mostrarAviso('');
    mostrarFoto();
  });
}

for (const b of $$('.fonte')) {
  b.addEventListener('click', () => {
    if (estado.provando) return;
    estado.fonte = b.dataset.fonte;
    escolher('.fontes', 'fonte', estado.fonte);
    $('.minha-foto').hidden = estado.fonte !== 'minha';
    mostrarAviso('');
    mostrarFoto();
    if (estado.fonte === 'minha') prepararCaptcha();
  });
}

$('#arquivo').addEventListener('change', async (e) => {
  const original = e.target.files?.[0];
  if (!original) return;
  mostrarAviso('');
  try {
    estado.arquivo = await reduzirFoto(original);
  } catch {
    estado.arquivo = null;
    mostrarAviso('Não conseguimos abrir essa foto. Tente uma foto em JPG ou PNG.');
    return;
  }
  if (estado.urlMinha) URL.revokeObjectURL(estado.urlMinha);
  estado.urlMinha = URL.createObjectURL(estado.arquivo);
  $('#arquivo-nome').textContent = 'Trocar foto';
  mostrarFoto();
});

// Diminui a foto no próprio celular (até 1600 px, JPEG): envia mais rápido e fica abaixo de 5 MB.
async function reduzirFoto(arquivo) {
  const bmp = await createImageBitmap(arquivo, { imageOrientation: 'from-image' });
  const escala = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * escala);
  canvas.height = Math.round(bmp.height * escala);
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close?.();
  return new Promise((ok, erro) => canvas.toBlob((b) => (b ? ok(b) : erro(new Error('foto'))), 'image/jpeg', 0.9));
}

/* Turnstile: carrega só quando a pessoa escolhe usar a própria foto. */
let captchaId = null;
function prepararCaptcha() {
  if (!TURNSTILE_SITEKEY || captchaId !== null) return;
  captchaId = 'carregando';
  window.aoCarregarTurnstile = () => {
    captchaId = window.turnstile.render('#captcha', {
      sitekey: TURNSTILE_SITEKEY, language: 'pt-br', theme: 'light',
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

/* Quantas provas com foto própria a pessoa ainda tem hoje. Também acorda o servidor. */
function mostrarRestantes(n, motivo) {
  const el = $('#restantes');
  if (motivo === 'teto') el.textContent = 'Encerrada por hoje';
  else if (n === 0) el.textContent = 'Você já usou as de hoje';
  else el.textContent = n === 1 ? 'Resta 1 prova grátis hoje' : `${n} provas grátis por dia`;
}
fetch(`${API}/api/demo`, { headers: { 'X-Visitante': visitante } })
  .then((r) => (r.ok ? r.json() : null))
  .then((d) => d && mostrarRestantes(d.restantes, d.motivo))
  .catch(() => {});

/* Provar */
const etapas = [
  [0, 'Analisando a foto…'],
  [4, 'Vestindo a peça…'],
  [14, 'Ajustando os detalhes…'],
  [26, 'Quase lá: o servidor estava em repouso e está acordando…'],
];
let relogio = null;
function comecarEspera() {
  estado.provando = true;
  botaoProvar.disabled = true;
  mostrarAviso('');
  alternar.hidden = true;
  depois.hidden = true;
  palco.dataset.estado = 'provando';
  etiqueta.textContent = 'Provando';
  const inicio = Date.now();
  const passo = () => {
    const s = (Date.now() - inicio) / 1000;
    status.textContent = etapas.filter(([t]) => s >= t).pop()[1];
  };
  passo();
  relogio = setInterval(passo, 500);
  // No celular, o palco fica abaixo dos controles: leva a pessoa até ele.
  if (matchMedia('(max-width: 899px)').matches) palco.scrollIntoView({ behavior: reduzir ? 'auto' : 'smooth', block: 'center' });
}
function terminarEspera() {
  clearInterval(relogio);
  estado.provando = false;
  botaoProvar.disabled = false;
  status.textContent = '';
}
function mostrarResultado(url, legenda) {
  estado.urlResultado = url;
  botaoProvar.hidden = true; // no lugar dele: "Quero na minha loja" e "Provar outra peça"
  mostrarAviso('');
  alternar.hidden = false;
  depois.hidden = false;
  ver('resultado');
  status.textContent = legenda;
}

botaoProvar.addEventListener('click', async () => {
  if (estado.provando) return;
  const peca = PECAS[estado.peca];

  if (estado.fonte === 'exemplo') {
    // Resultado já pronto (gerado com o mesmo provador): mostra a varredura e revela.
    comecarEspera();
    await new Promise((r) => setTimeout(r, reduzir ? 1200 : 2600));
    terminarEspera();
    mostrarResultado(peca.resultado, 'Prova feita pela Vestiia com a foto de exemplo.');
    return;
  }

  // O botão fica embaixo da foto: se faltar algo, leva a pessoa até o que falta.
  if (!estado.arquivo) return faltando('.enviar', 'Envie uma foto sua para provar.');
  if (!$('#aceite').checked) return faltando('.aceite', 'Marque a caixa de concordância (acima da foto) para provar.');
  if (TURNSTILE_SITEKEY && !estado.token) return faltando('#captcha', 'Confirme que você não é um robô (acima da foto).');

  const corpo = new FormData();
  corpo.append('roupa', peca.id);
  corpo.append('cf', estado.token);
  corpo.append('aceite', 'demo-2026-12-19'); // versão do texto da caixa de concordância

  corpo.append('foto', estado.arquivo, 'foto.jpg');
  comecarEspera();
  try {
    const r = await fetch(`${API}/api/demo/provar`, {
      method: 'POST', body: corpo, headers: { 'X-Visitante': visitante }, signal: AbortSignal.timeout(120000),
    });
    const restantes = r.headers.get('X-Provas-Restantes');
    if (!r.ok) {
      const erro = await r.json().catch(() => ({}));
      terminarEspera();
      mostrarFoto();
      if (restantes !== null) mostrarRestantes(Number(restantes), erro.mensagem?.includes('fechou') ? 'teto' : null);
      return mostrarAviso(erro.mensagem || 'Não conseguimos fazer a prova agora. Tente de novo em alguns minutos.');
    }
    const blob = await r.blob();
    terminarEspera();
    if (estado.urlResultado?.startsWith('blob:')) URL.revokeObjectURL(estado.urlResultado);
    mostrarResultado(URL.createObjectURL(blob), 'Pronto! Compare com a sua foto.');
    if (restantes !== null) mostrarRestantes(Number(restantes));
  } catch {
    terminarEspera();
    mostrarFoto();
    mostrarAviso('O provador demorou para responder. Confira a internet e tente de novo.');
  } finally {
    renovarCaptcha();
  }
});

function faltando(seletor, texto) {
  mostrarAviso(texto);
  const alvo = $(seletor);
  alvo.scrollIntoView({ behavior: reduzir ? 'auto' : 'smooth', block: 'center' });
  if (seletor === '.aceite') {
    alvo.classList.add('falta');
    $('#aceite').focus({ preventScroll: true });
  }
}
$('#aceite').addEventListener('change', (e) => {
  $('.aceite').classList.toggle('falta', !e.target.checked && !aviso.hidden);
  if (e.target.checked) mostrarAviso('');
});

$('#outra').addEventListener('click', () => {
  mostrarFoto();
  $('.pecas').scrollIntoView({ behavior: reduzir ? 'auto' : 'smooth', block: 'center' });
});

mostrarFoto();
