// Checagens da foto no navegador, antes de enviar qualquer coisa.
// Tudo roda localmente: a foto não sai do aparelho nesta etapa.

// Foto de celular costuma ter 4-12 MB: aceitamos até 25 MB aqui e reduzimos no próprio
// aparelho antes de enviar (o servidor só recebe a versão reduzida, bem abaixo de 5 MB).
export const LIMITE_BYTES = 25 * 1024 * 1024;
const LADO_ENVIO = 1600; // maior lado da foto enviada
const TIPOS = ['image/jpeg', 'image/png'];

export class FotoRuim extends Error {}

async function tipoPelosBytes(arquivo) {
  const b = new Uint8Array(await arquivo.slice(0, 8).arrayBuffer());
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if ([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v)) return 'image/png';
  return null;
}

/** Regras de formato e tamanho (as mesmas do servidor). */
export async function checarArquivo(arquivo) {
  if (!arquivo) throw new FotoRuim('Escolha uma foto.');
  if (!TIPOS.includes(arquivo.type) || !(await tipoPelosBytes(arquivo)))
    throw new FotoRuim('Formato não aceito. Envie uma foto JPG ou PNG.');
  if (arquivo.size > LIMITE_BYTES)
    throw new FotoRuim(`A foto tem ${(arquivo.size / 1024 / 1024).toFixed(1)} MB; o máximo é 25 MB. Envie uma foto menor.`);
}

function carregar(url) {
  return new Promise((ok, falha) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => falha(new FotoRuim('Não conseguimos abrir esta foto. Tente outra.'));
    img.src = url;
  });
}

function brilhoMedio(img) {
  const c = document.createElement('canvas');
  c.width = 64; c.height = Math.max(1, Math.round((64 * img.naturalHeight) / img.naturalWidth));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  let soma = 0;
  for (let i = 0; i < d.length; i += 4) soma += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  return soma / (d.length / 4);
}

// Detector de pose (MediaPipe), carregado só quando a primeira foto é escolhida.
let detector = null;
let baseArquivos = null;
/** Onde estão o modelo e o WebAssembly do MediaPipe (o widget embutido usa o servidor do provador). */
export function usarArquivosDe(url) { baseArquivos = url; }
async function detectorDePose() {
  if (!detector) {
    detector = (async () => {
      const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision');
      const base = baseArquivos || import.meta.env.BASE_URL + 'mediapipe/';
      const fileset = await FilesetResolver.forVisionTasks(new URL(base + 'wasm', location.href).href);
      return PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: new URL(base + 'pose_lite.task', location.href).href, delegate: 'CPU' },
        runningMode: 'IMAGE', numPoses: 2,
      });
    })().catch((e) => { detector = null; throw e; });
  }
  return detector;
}

// Índices dos pontos do MediaPipe Pose
const NARIZ = 0, OMBRO_E = 11, OMBRO_D = 12, QUADRIL_E = 23, QUADRIL_D = 24, JOELHO_E = 25, JOELHO_D = 26;

/** O que a foto precisa mostrar, por tipo de peça (upper: parte de cima; lower: parte de baixo; overall: inteira). */
export const ENQUADRAMENTO = {
  upper: 'do rosto até pelo menos a cintura',
  lower: 'da cintura até pelo menos os joelhos (de corpo inteiro é ainda melhor)',
  overall: 'de corpo inteiro, do rosto até pelo menos os joelhos',
};

/** Decide se a pose serve para provar a peça. Exportada para teste. */
export function avaliarPose(poses, largura, altura, tipo = 'upper') {
  const precisa = ENQUADRAMENTO[tipo] || ENQUADRAMENTO.upper;
  if (!poses.length) return `Não encontramos você na foto. Ela precisa mostrar você de frente, ${precisa}.`;
  if (poses.length > 1) return 'Aparece mais de uma pessoa na foto. Envie uma foto só sua.';
  const p = poses[0];
  const visivel = (i) => p[i].visibility > 0.5 && p[i].x > -0.02 && p[i].x < 1.02 && p[i].y > -0.02 && p[i].y < 1.02;
  const quadrilY = (p[QUADRIL_E].y + p[QUADRIL_D].y) / 2;
  if (tipo !== 'lower') {
    if (!visivel(NARIZ)) return `Seu rosto não aparece inteiro. A foto precisa mostrar você ${precisa}.`;
    if (!visivel(OMBRO_E) || !visivel(OMBRO_D)) return `Seus ombros não aparecem. A foto precisa mostrar você ${precisa}.`;
    if (quadrilY > 1.08) return `A foto está cortada acima da cintura. Afaste a câmera para aparecer ${precisa}.`;
  }
  if (tipo === 'lower' || tipo === 'overall') {
    if (!visivel(QUADRIL_E) || !visivel(QUADRIL_D)) return `Sua cintura não aparece. A foto precisa mostrar você ${precisa}.`;
    if (!visivel(JOELHO_E) || !visivel(JOELHO_D)) return `A foto está cortada acima dos joelhos. Afaste a câmera para aparecer ${precisa}.`;
  }
  // Sem os ombros (foto só da parte de baixo), não dá para checar se está de lado.
  if (!visivel(OMBRO_E) || !visivel(OMBRO_D)) return null;
  // De lado: os ombros ficam quase um atrás do outro (pouca distância na horizontal)
  const px = (q) => ({ x: q.x * largura, y: q.y * altura });
  const oe = px(p[OMBRO_E]), od = px(p[OMBRO_D]);
  const ombroMeio = { x: (oe.x + od.x) / 2, y: (oe.y + od.y) / 2 };
  const quadrilMeio = px({ x: (p[QUADRIL_E].x + p[QUADRIL_D].x) / 2, y: quadrilY });
  const tronco = Math.hypot(quadrilMeio.x - ombroMeio.x, quadrilMeio.y - ombroMeio.y);
  const ombros = Math.hypot(oe.x - od.x, oe.y - od.y);
  if (tronco > 0 && ombros / tronco < 0.45) return 'Parece que você está de lado. Tire a foto de frente para a câmera.';
  return null;
}

/**
 * Reduz a foto para no máximo LADO_ENVIO px em JPEG. Desenhar no canvas já aplica a rotação
 * do celular e descarta os metadados (inclusive a localização GPS): ela não sai do aparelho.
 */
async function reduzir(img, arquivo) {
  const escala = Math.min(1, LADO_ENVIO / Math.max(img.naturalWidth, img.naturalHeight));
  if (escala === 1 && arquivo.type === 'image/jpeg' && arquivo.size < 2 * 1024 * 1024) return arquivo;
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * escala);
  c.height = Math.round(img.naturalHeight * escala);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.9));
  if (!blob) return arquivo;
  return new File([blob], 'foto.jpg', { type: 'image/jpeg' });
}

/**
 * Checa formato, tamanho, luz e pose, e devolve a foto pronta para enviar.
 * @returns {Promise<{aviso?: string, arquivo: File}>} lança FotoRuim se a foto não serve
 */
export async function checarFoto(arquivo, tipo = 'upper') {
  await checarArquivo(arquivo);
  const url = URL.createObjectURL(arquivo);
  try {
    const img = await carregar(url);
    if (Math.min(img.naturalWidth, img.naturalHeight) < 400)
      throw new FotoRuim('A foto tem resolução baixa demais. Envie uma foto com pelo menos 400 px no menor lado.');
    const brilho = brilhoMedio(img);
    if (brilho < 55) throw new FotoRuim('A foto está escura demais. Tire outra num lugar bem iluminado.');
    if (brilho > 235) throw new FotoRuim('A foto está clara demais (estourada). Tire outra sem luz direta na câmera.');

    let poses;
    try {
      poses = (await (await detectorDePose()).detect(img)).landmarks;
    } catch {
      // Sem o detector (navegador antigo, sem WebAssembly), deixamos passar: o servidor ainda checa o resto.
      return { arquivo: await reduzir(img, arquivo), aviso: `Não deu para conferir a pose automaticamente. Confira se a foto está de frente e mostra você ${ENQUADRAMENTO[tipo] || ENQUADRAMENTO.upper}.` };
    }
    const problema = avaliarPose(poses, img.naturalWidth, img.naturalHeight, tipo);
    if (problema) throw new FotoRuim(problema);
    return { arquivo: await reduzir(img, arquivo) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Pontos usados no recorte da foto da peça
const TORNOZELO_E = 27, TORNOZELO_D = 28, PONTA_PE_E = 31, PONTA_PE_D = 32;

/**
 * Na foto da peça vestida numa modelo, acha onde cortar os pés (calçado da modelo), para a roupa
 * chegar maior à IA. O topo fica inteiro (gola, alças e decote como na loja). Foto sem modelo
 * (peça em fundo liso): devolve null.
 * @param {string} url foto da peça (precisa liberar CORS: o CDN da Nuvemshop libera)
 * @returns {Promise<{recorte: string|null}>} recorte "topo,base" em frações da altura
 */
export async function analisarPeca(url, limiteMs = 6000) {
  // Nunca segura a prova: se a análise travar, segue sem recorte.
  let timer;
  const desistir = new Promise((ok) => { timer = setTimeout(() => { detector = null; ok({ recorte: null }); }, limiteMs); });
  try {
    return await Promise.race([analisar(url), desistir]);
  } finally {
    clearTimeout(timer);
  }
}

async function analisar(url) {
  try {
    const img = await new Promise((ok, falha) => {
      const i = new Image();
      i.crossOrigin = 'anonymous';
      i.onload = () => ok(i);
      i.onerror = falha;
      i.src = url;
    });
    const [p] = (await detectorDePose()).detect(img).landmarks;
    if (!p) return { recorte: null };
    const visivel = (...ids) => ids.every((k) => (p[k].visibility ?? 1) > 0.5);
    // Corta na altura da ponta dos pés: na barra de calça larga o tornozelo fica escondido e o
    // MediaPipe o põe alto demais (no macacão de teste cortaria 7% da perna).
    let base = 1;
    if (visivel(PONTA_PE_E, PONTA_PE_D)) base = (p[PONTA_PE_E].y + p[PONTA_PE_D].y) / 2;
    else if (visivel(TORNOZELO_E, TORNOZELO_D)) base = Math.max(p[TORNOZELO_E].y, p[TORNOZELO_D].y) + 0.03;
    base = Math.max(0.55, Math.min(1, base));
    return { recorte: base === 1 ? null : `0,${base.toFixed(3)}` };
  } catch {
    detector = null; // pode ter morrido (o MediaPipe aborta em alguns aparelhos): recria na próxima
    return { recorte: null }; // a prova funciona sem o recorte
  }
}
