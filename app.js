import { CATALOG, SIZES, sizeFromBody, fitFor } from './garments.js';

const $ = (id) => document.getElementById(id);
const cv = $('cv'), ctx = cv.getContext('2d');
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };

const state = {
  photo: null,            // canvas com a foto já reduzida
  pose: null,             // articulações detectadas, em pixels da foto
  wearing: {},            // slot -> id da peça vestida
  sizes: {},              // id -> tamanho escolhido da peça
  bodySize: store.get('provador.bodySize') || null,
  imgs: {},               // id -> imagem da peça
  mode: 'preview', offset: {}, scale: 1, aiAvailable: false, lastPicked: null,
};

const status = (msg, err = false) => { $('status').textContent = msg; $('status').className = 'status' + (err ? ' err' : ''); };
const loadImg = (src) => new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => fail(new Error('imagem não carregou')); i.src = src; });
const money = (v) => 'R$ ' + v.toFixed(2).replace('.', ',');
const byId = (id) => CATALOG.find((g) => g.id === id);

// ---------- Tamanho da pessoa ----------
function renderBodySize() {
  $('body-size').innerHTML = SIZES.map((s) => `<button type="button" data-s="${s}" aria-pressed="${s === state.bodySize}">${s}</button>`).join('');
}
$('body-size').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  setBodySize(b.dataset.s);
});
function setBodySize(s) {
  const prev = state.bodySize;
  state.bodySize = s; store.set('provador.bodySize', s);
  // peças ainda no tamanho recomendado anterior acompanham o novo tamanho
  for (const g of CATALOG) if (!state.sizes[g.id] || state.sizes[g.id] === prev) state.sizes[g.id] = s;
  renderBodySize(); renderItems(); draw();
}
$('calc').addEventListener('submit', (e) => {
  e.preventDefault();
  const s = sizeFromBody(+$('h').value, +$('w').value);
  if (!s) { $('calc-out').textContent = 'Preencha altura e peso.'; return; }
  $('calc-out').textContent = `Sugestão: ${s}. É uma estimativa; se você costuma usar outro tamanho, escolha acima.`;
  setBodySize(s);
});

// ---------- Peças ----------
function renderItems() {
  $('items').innerHTML = CATALOG.map((g) => {
    const on = state.wearing[g.slot] === g.id;
    const size = state.sizes[g.id] || state.bodySize || 'M';
    const fit = state.bodySize ? fitFor(SIZES.indexOf(size) - SIZES.indexOf(state.bodySize)) : null;
    return `<div class="item${on ? ' on' : ''}">
      <button type="button" class="ph${g.id.includes('camiseta') ? ' dark' : ''}" data-wear="${g.id}" aria-pressed="${on}" aria-label="${on ? 'Tirar' : 'Vestir'} ${g.name}" style="padding:0"><img alt="" src="${g.img}"></button>
      <div>
        <b>${g.name}</b><span class="price">${money(g.price)}</span>
        <div class="chips" role="group" aria-label="Tamanho da peça" style="margin-top:6px">
          ${SIZES.map((s) => `<button type="button" data-id="${g.id}" data-size="${s}" aria-pressed="${s === size}" class="${s === state.bodySize ? 'rec' : ''}">${s}</button>`).join('')}
        </div>
        <div class="fitline" style="color:var(--${fit ? fit.tone : 'mute'})">${fit ? `No ${size}: ${fit.label.toLowerCase()} para você` : 'Escolha seu tamanho para ver o caimento'}</div>
      </div>
    </div>`;
  }).join('');
}
$('items').addEventListener('click', async (e) => {
  const sz = e.target.closest('[data-size]');
  if (sz) { state.sizes[sz.dataset.id] = sz.dataset.size; if (!isWorn(sz.dataset.id)) await wear(sz.dataset.id); renderItems(); draw(); return; }
  const w = e.target.closest('[data-wear]');
  if (w) { const g = byId(w.dataset.wear); if (isWorn(g.id)) delete state.wearing[g.slot]; else await wear(g.id); renderItems(); refresh(); }
});
const isWorn = (id) => state.wearing[byId(id).slot] === id;
async function wear(id) {
  const g = byId(id);
  if (!state.imgs[id]) state.imgs[id] = await loadImg(g.img);
  state.wearing[g.slot] = id; state.lastPicked = id;
  state.offset[id] = { x: 0, y: 0 };
  if (!state.photo) status('Peça escolhida. Agora envie sua foto.');
  refresh();
  if (state.mode === 'ai') runAI(id);
}

// ---------- Foto ----------
async function setPhoto(file) {
  if (!file || !file.type.startsWith('image/')) return status('Envie um arquivo de imagem (JPG ou PNG).', true);
  let img;
  try { img = await loadImg(URL.createObjectURL(file)); } catch { return status('Não consegui abrir essa imagem. Tente uma foto JPG.', true); }
  // reduz fotos grandes de celular para ficar leve
  const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  state.photo = c; state.pose = null; state.ai = {}; state.scale = 1; $('scale').value = 100;
  for (const id in state.offset) state.offset[id] = { x: 0, y: 0 };
  $('drop').hidden = true; cv.hidden = false; $('compare').hidden = true;
  $('pick').firstChild.textContent = 'Trocar foto';
  status('Procurando seu corpo na foto...');
  draw();
  try {
    state.pose = await detectPose(c);
    status(state.pose ? (Object.keys(state.wearing).length ? 'Pronto. Arraste a peça se quiser ajustar.' : 'Corpo encontrado. Agora toque numa peça.')
      : 'Não encontrei o corpo com clareza. A peça vai aparecer no centro; arraste para posicionar.');
    if (state.mode === 'ai' && state.lastPicked && isWorn(state.lastPicked)) runAI(state.lastPicked);
  } catch (err) {
    console.warn(err);
    status('Nesta versão a peça aparece no centro: arraste cada peça até o lugar certo e use o Ajuste para o tamanho.');
  }
  refresh();
}
$('file').addEventListener('change', (e) => setPhoto(e.target.files[0]));
$('stage').addEventListener('dragover', (e) => e.preventDefault());
$('stage').addEventListener('drop', (e) => { e.preventDefault(); setPhoto(e.dataTransfer.files[0]); });

// ---------- Detecção de pose (MediaPipe, roda no aparelho, grátis) ----------
let landmarker = null;
async function detectPose(img) {
  if (!landmarker) {
    const base = new URL('./vendor/mediapipe/', import.meta.url).href;
    const v = await import(base + 'vision_bundle.mjs');
    const files = await v.FilesetResolver.forVisionTasks(base + 'wasm');
    landmarker = await v.PoseLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: new URL('./models/pose_lite.task', import.meta.url).href, delegate: 'CPU' },
      runningMode: 'IMAGE', numPoses: 1,
    });
  }
  const lm = landmarker.detect(img).landmarks?.[0];
  if (!lm) return null;
  const P = (i) => ({ x: lm[i].x * img.width, y: lm[i].y * img.height, v: lm[i].visibility ?? 1 });
  const pair = (a, b) => { const p = P(a), q = P(b); return { mid: { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, w: Math.hypot(p.x - q.x, p.y - q.y), v: Math.min(p.v, q.v) }; };
  const pose = { shoulders: pair(11, 12), hips: pair(23, 24), knees: pair(25, 26) };
  return pose.shoulders.v > 0.4 || pose.hips.v > 0.4 ? pose : null;
}

// ---------- Encaixe 2D ----------
function placement(g) {
  const f = g.fit, p = state.pose, W = state.photo.width, H = state.photo.height;
  let top, bottom, width;
  if (p && p[f.from]?.v > 0.4 && p[f.to]?.v > 0.25) {
    top = p[f.from].mid; bottom = p[f.to].mid; width = p[f.from].w;
  } else if (p && f.from === 'hips' && p.hips.v > 0.4) { // joelhos fora da foto: estima pelo quadril
    top = p.hips.mid; width = p.hips.w; bottom = { x: top.x, y: top.y + width * 1.9 };
  } else { // sem pose: proporções típicas de uma foto de corpo inteiro
    const y0 = f.from === 'hips' ? 0.52 : 0.24, y1 = f.to === 'knees' ? 0.72 : 0.52;
    top = { x: W / 2, y: H * y0 }; bottom = { x: W / 2, y: H * y1 }; width = Math.min(W * 0.3, H * (f.from === 'hips' ? 0.11 : 0.15));
  }
  const size = state.sizes[g.id] || state.bodySize || 'M';
  const fit = state.bodySize ? fitFor(SIZES.indexOf(size) - SIZES.indexOf(state.bodySize)) : fitFor(0);
  const len = Math.hypot(bottom.x - top.x, bottom.y - top.y);
  return {
    top, fit,
    angle: -Math.atan2(bottom.x - top.x, bottom.y - top.y),
    sx: (width / f.refWidth) * fit.w * state.scale,
    sy: (len / (f.bottom[1] - f.top[1])) * fit.h * state.scale,
    drop: fit.w > 1 ? (fit.w - 1) * width * 0.25 : 0, // peça larga: ombro cai um pouco
  };
}

// desenha a peça num canvas à parte para poder marcar as "pregas" de tensão só dentro dela
function renderGarment(g, t) {
  const img = state.imgs[g.id];
  const w = Math.ceil(img.width * t.sx), h = Math.ceil(img.height * t.sy);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d');
  x.drawImage(img, 0, 0, w, h);
  if (t.fit.strain > 0) {
    x.globalCompositeOperation = 'source-atop';
    // pregas diagonais saindo das laterais em direção ao centro, como tecido esticado
    const n = Math.round(2 + t.fit.strain * 3), a = 0.04 + t.fit.strain * 0.07;
    x.lineCap = 'round'; x.filter = `blur(${Math.max(1, w / 220)}px)`;
    for (let i = 0; i < n; i++) {
      const y = h * (0.3 + 0.45 * (i / Math.max(1, n - 1)));
      for (const side of [-1, 1]) {
        const x0 = w / 2 + side * w * 0.36, x1 = w / 2 + side * w * 0.08;
        for (const [dy, col] of [[0, `rgba(0,0,0,${a})`], [w / 90, `rgba(255,255,255,${a})`]]) {
          x.strokeStyle = col; x.lineWidth = Math.max(2, w / 70);
          x.beginPath(); x.moveTo(x0, y + dy); x.quadraticCurveTo((x0 + x1) / 2, y + dy + h * 0.035, x1, y + dy + h * 0.07); x.stroke();
        }
      }
    }
  }
  return c;
}

function draw() {
  $('badges').innerHTML = '';
  if (!state.photo) return;
  cv.width = state.photo.width; cv.height = state.photo.height;
  const res = state.mode === 'ai' && state.lastPicked && isWorn(state.lastPicked) && state.ai[state.lastPicked];
  if (res) {
    const k = Math.min(cv.width / res.width, cv.height / res.height);
    cv.width = Math.round(res.width * k); cv.height = Math.round(res.height * k);
    ctx.drawImage(res, 0, 0, cv.width, cv.height); return;
  }
  ctx.drawImage(state.photo, 0, 0);
  if (state.mode !== 'preview') return;
  const order = ['bottom', 'top'];
  const badges = [];
  for (const slot of order) {
    const id = state.wearing[slot]; if (!id || !state.imgs[id]) continue;
    const g = byId(id), t = placement(g), o = state.offset[id] || { x: 0, y: 0 };
    const gc = renderGarment(g, t);
    ctx.save();
    ctx.translate(t.top.x + o.x, t.top.y + o.y + t.drop);
    ctx.rotate(t.angle);
    ctx.shadowColor = 'rgba(0,0,0,.25)'; ctx.shadowBlur = 10;
    ctx.drawImage(gc, -g.fit.top[0] * t.sx, -g.fit.top[1] * t.sy);
    ctx.restore();
    if (state.bodySize) badges.push(`<span class="badge ${t.fit.tone}">${g.name.split(' ')[0]} ${state.sizes[id]}: ${t.fit.label}</span>`);
  }
  $('badges').innerHTML = badges.join('');
}

function refresh() {
  draw();
  const any = Object.keys(state.wearing).length > 0;
  $('adjust').hidden = !(state.mode === 'preview' && state.photo && any);
}
$('scale').addEventListener('input', (e) => { state.scale = e.target.value / 100; draw(); });
$('reset').addEventListener('click', () => { for (const id in state.offset) state.offset[id] = { x: 0, y: 0 }; state.scale = 1; $('scale').value = 100; draw(); });

// arrastar: move a peça mais próxima do toque
let drag = null;
cv.addEventListener('pointerdown', (e) => {
  if (state.mode !== 'preview') return;
  const ids = Object.values(state.wearing); if (!ids.length) return;
  const r = cv.getBoundingClientRect(), k = cv.width / r.width;
  const px = (e.clientX - r.left) * k, py = (e.clientY - r.top) * k;
  let best = ids[0], bd = Infinity;
  for (const id of ids) {
    const t = placement(byId(id)), o = state.offset[id];
    const cy = t.top.y + o.y + (byId(id).fit.bottom[1] - byId(id).fit.top[1]) * t.sy / 2;
    const d = Math.hypot(px - (t.top.x + o.x), py - cy);
    if (d < bd) { bd = d; best = id; }
  }
  drag = { id: best, x: e.clientX, y: e.clientY, o: { ...state.offset[best] }, k };
  cv.setPointerCapture(e.pointerId);
});
cv.addEventListener('pointermove', (e) => {
  if (!drag) return;
  state.offset[drag.id] = { x: drag.o.x + (e.clientX - drag.x) * drag.k, y: drag.o.y + (e.clientY - drag.y) * drag.k };
  draw();
});
const endDrag = () => { drag = null; };
cv.addEventListener('pointerup', endDrag); cv.addEventListener('pointercancel', endDrag);

// ---------- IA: troca a roupa de verdade na foto ----------
// Com server.py rodando: usa a IA gratuita (IDM-VTON no Hugging Face) ou a paga (FASHN no fal.ai) se houver chave.
// Ao tocar numa peça no modo IA, a foto é refeita com a pessoa vestindo a peça.
state.ai = {};       // id da peça -> imagem resultante (para a foto atual)
state.aiBusy = null;
function setMode(m) {
  state.mode = m;
  $('m-preview').setAttribute('aria-pressed', m === 'preview');
  $('m-ai').setAttribute('aria-pressed', m === 'ai');
  $('ai-note').hidden = m !== 'ai';
  $('ai-note').textContent = state.provider === 'fal'
    ? 'IA paga (cerca de US$ 0,075 por prova). Toque numa peça para trocar a roupa na foto.'
    : 'IA gratuita de teste: troca só camisetas e blusas, leva de 30 segundos a 2 minutos e tem limite de uso por dia. Toque numa peça para trocar a roupa na foto.';
  if (m === 'ai' && state.lastPicked && isWorn(state.lastPicked)) runAI(state.lastPicked);
  refresh();
}
$('m-preview').addEventListener('click', () => setMode('preview'));
$('m-ai').addEventListener('click', () => setMode('ai'));
fetch('api/config').then((r) => r.json()).then((c) => {
  state.aiAvailable = !!c.ai; state.provider = c.provider; state.aiCategories = c.categories || ['tops', 'bottoms', 'one-pieces'];
  if (c.ai) { $('modes').hidden = false; setMode('ai'); }
}).catch(() => {
  // Sem server.py (ex.: site estático no GitHub Pages): chama a IA gratuita direto do navegador.
  // Dentro do visualizador do Claude (iframe) isso é bloqueado, então fica só a prévia.
  if (window.top !== window.self) return;
  state.aiAvailable = true; state.provider = 'hf-browser'; state.aiCategories = ['tops'];
  $('modes').hidden = false; setMode('ai');
});

// IA gratuita direto do navegador, pela biblioteca oficial do Gradio.
// Cada visitante usa a própria cota gratuita do Hugging Face.
const HF_SPACE = 'yisol/IDM-VTON';
let hfClient = null;
async function tryonInBrowser(personCanvas, garmentCanvas, description) {
  const { Client, handle_file } = await import('https://cdn.jsdelivr.net/npm/@gradio/client@2.9.0/dist/browser.js');
  if (!hfClient) { status('Conectando à IA gratuita...'); hfClient = await Client.connect(HF_SPACE, { events: ['data', 'status'] }); }
  const blob = (c) => new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.9));
  const job = hfClient.submit('/tryon', {
    dict: { background: handle_file(await blob(personCanvas)), layers: [], composite: null },
    garm_img: handle_file(await blob(garmentCanvas)),
    garment_des: description.slice(0, 200),
    is_checked: true, is_checked_crop: true, denoise_steps: 30, seed: 42,
  });
  // Mostra a fila e desiste depois de 5 minutos, para não ficar travado sem aviso.
  const LIMIT = 5 * 60 * 1000, t0 = Date.now();
  let res = null, timer;
  const timeout = new Promise((_, no) => { timer = setTimeout(() => { try { job.cancel(); } catch {} no(new Error('timeout')); }, LIMIT); });
  const run = (async () => {
    for await (const msg of job) {
      if (msg.type === 'status') {
        const secs = Math.round((Date.now() - t0) / 1000);
        if (msg.stage === 'error') throw new Error(msg.message || 'erro na IA');
        if (msg.stage === 'pending' && msg.position != null) status(`Na fila da IA gratuita: posição ${msg.position + 1}${msg.queue_size ? ' de ' + msg.queue_size : ''}${msg.eta ? ', cerca de ' + Math.round(msg.eta) + ' s' : ''}. (${secs} s)`);
        else if (msg.stage === 'pending') status(`Aguardando a IA gratuita começar... (${secs} s)`);
        else if (msg.stage === 'generating') status(`A IA está vestindo a peça... (${secs} s)`);
      } else if (msg.type === 'data') { res = msg; break; }
    }
    return res;
  })();
  try { res = await Promise.race([run, timeout]); } finally { clearTimeout(timer); }
  if (!res) throw new Error('a IA terminou sem resposta');
  const out = res.data?.[0];
  const url = typeof out === 'string' ? out : out?.url;
  if (!url) throw new Error('a IA não devolveu imagem');
  return url;
}

async function runAI(id) {
  const g = byId(id);
  if (!state.aiAvailable || !state.photo) return;
  if (!state.aiCategories.includes(g.category)) { status('A IA gratuita ainda não troca ' + (g.category === 'bottoms' ? 'bermudas e calças' : 'esta peça') + '. Use a Prévia para ela.', true); return; }
  if (state.ai[id]) { draw(); return; }
  if (state.aiBusy) { status('Espere terminar a peça anterior...'); return; }
  state.aiBusy = id; $('stage').classList.add('busy');
  status('Trocando a roupa com IA... pode levar de 30 segundos a 2 minutos.');
  try {
    const img = state.imgs[g.id];
    const gc = document.createElement('canvas'); gc.width = 768; gc.height = 1024;
    const gx = gc.getContext('2d'); gx.fillStyle = '#fff'; gx.fillRect(0, 0, 768, 1024);
    const k = Math.min(680 / img.width, 940 / img.height); gx.drawImage(img, (768 - img.width * k) / 2, (1024 - img.height * k) / 2, img.width * k, img.height * k);
    let image;
    if (state.provider === 'hf-browser') {
      try { image = await tryonInBrowser(state.photo, gc, g.description || g.name); }
      catch (e) {
        const m = String(e?.message || e);
        console.error('IA gratuita:', e);
        throw new Error(m === 'timeout' ? 'a IA gratuita passou de 5 minutos na fila; tente de novo mais tarde'
          : /quota|limit|GPU/i.test(m) ? 'a IA gratuita atingiu o limite de uso grátis deste aparelho (' + m.slice(0, 120) + ')'
          : 'a IA gratuita respondeu com erro: ' + m.slice(0, 160));
      }
    } else {
      const r = await fetch('api/tryon', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model_image: state.photo.toDataURL('image/jpeg', 0.9), garment_image: gc.toDataURL('image/jpeg', 0.92), category: g.category, description: g.description || g.name }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'falha no serviço');
      image = data.image;
    }
    state.ai[id] = await loadImg(image);
    status('Pronto! Toque em outra peça para trocar, ou em "Prévia" para ver o tamanho.');
  } catch (err) {
    status('Não consegui trocar a roupa: ' + err.message, true);
  } finally { state.aiBusy = null; $('stage').classList.remove('busy'); refresh(); }
}

renderBodySize(); renderItems();
