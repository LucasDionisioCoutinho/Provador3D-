// Motor A: CatVTON rodando num Space do Hugging Face, chamado pelo cliente Gradio.
// O Space oficial (zhengchong/CatVTON) estava fora do ar em dez/2026; por isso o
// nome do Space vem de CATVTON_SPACE (padrão: uma cópia pública que funciona).
import { Client, handle_file } from '@gradio/client';
import sharp from 'sharp';
import { ErroMotor } from './erros.js';

const SPACE = process.env.CATVTON_SPACE || 'Naren-hug/CatVTON-zerogpu';
const ENDPOINT = process.env.CATVTON_ENDPOINT || '/submit_function';
const PASSOS = Number(process.env.CATVTON_PASSOS || 50);

// O Space tem um filtro de nudez que, quando dispara (às vezes por engano), devolve uma
// imagem-aviso "NSFW" no lugar do resultado. Esta é a "impressão digital" dela (16x16 cinza).
const AVISO_NSFW = [255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,247,247,247,246,247,247,246,248,248,249,247,247,247,252,255,255,224,217,215,218,216,219,219,229,220,210,214,215,217,237,255,255,253,249,248,251,236,236,232,235,231,236,243,248,249,251,255,255,255,255,255,255,185,192,190,191,196,188,255,255,255,255,255,255,255,255,255,237,227,223,222,230,232,224,239,255,255,255,255,255,251,246,248,231,233,231,236,231,236,232,233,247,250,251,255,255,246,222,218,220,218,220,226,215,213,218,221,223,213,242,255,255,252,243,244,231,219,223,224,221,219,215,231,243,241,251,255,255,255,255,255,255,252,254,253,252,252,254,254,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255,255];

export async function ehAvisoNsfw(img) {
  const px = await sharp(img).resize(16, 16, { fit: 'fill' }).grayscale().raw().toBuffer();
  let dif = 0;
  for (let i = 0; i < px.length; i++) dif += Math.abs(px[i] - AVISO_NSFW[i]);
  return dif / px.length < 8;
}

let clientePromessa = null;
function cliente() {
  if (!clientePromessa) {
    const token = process.env.HF_TOKEN || undefined;
    // events: sem 'status', o cliente engole os erros do Space (cota, fila) e só termina mudo.
    clientePromessa = Client.connect(SPACE, { events: ['data', 'status'], ...(token ? { token } : {}) }).catch((e) => {
      clientePromessa = null; // tenta conectar de novo na próxima prova
      throw traduzir(e);
    });
  }
  return clientePromessa;
}

// Mensagens do Gradio/ZeroGPU que indicam fila cheia ou cota acabada.
function traduzir(e) {
  if (e instanceof ErroMotor) return e;
  const msg = String(e?.message || e?.title || e || '');
  if (/ZeroGPU quota|quota exceeded/i.test(msg))
    return new ErroMotor('lotado', 'O provador gratuito atingiu o limite de uso de hoje. Tente de novo mais tarde.', msg);
  if (/quota|exceeded|GPU.*(limit|task)|rate.?limit|too many|queue.*full|429/i.test(msg))
    return new ErroMotor('lotado', 'O provador gratuito está lotado agora. Tente de novo em alguns minutos.', msg);
  if (/sleep|building|starting|runtime_error|paused|not.*running|could not.*connect|fetch failed|ECONN|ENOTFOUND/i.test(msg))
    return new ErroMotor('indisponivel', 'O provador gratuito está fora do ar agora. Tente de novo mais tarde.', msg);
  return new ErroMotor('falha', 'Não conseguimos gerar a imagem. Tente outra foto ou outra peça.', msg);
}

/**
 * @param {Buffer} fotoPessoa JPEG já normalizado
 * @param {Buffer} fotoRoupa  JPEG da peça em fundo liso
 * @param {{tipo?: 'upper'|'lower'|'overall', signal?: AbortSignal}} opcoes
 * @returns {Promise<Buffer>} imagem pronta
 */
export async function provar(fotoPessoa, fotoRoupa, { tipo = 'upper', signal } = {}) {
  const app = await cliente();
  const { width, height } = await sharp(fotoPessoa).metadata();
  // O ImageEditor do Space espera uma camada de máscara; uma camada vazia faz ele
  // usar a máscara automática (DensePose + SCHP).
  const camadaVazia = await sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();

  const job = app.submit(ENDPOINT, [
    { background: handle_file(new Blob([fotoPessoa], { type: 'image/jpeg' })), layers: [handle_file(new Blob([camadaVazia], { type: 'image/png' }))], composite: null },
    handle_file(new Blob([fotoRoupa], { type: 'image/jpeg' })),
    tipo,
    PASSOS,
    2.5, // guidance
    42, // seed fixa: mesmo pedido, mesmo resultado
    'result only',
  ]);
  const cancelar = () => job.cancel().catch(() => {});
  signal?.addEventListener('abort', cancelar, { once: true });

  try {
    for await (const ev of job) {
      if (ev.type === 'status' && ev.stage === 'error') throw traduzir(`${ev.title || ''} ${ev.message || 'erro no Space'}`);
      if (ev.type === 'data') {
        const saida = Array.isArray(ev.data) ? ev.data[0] : ev.data;
        if (!saida?.url) throw new ErroMotor('falha', 'O motor não devolveu imagem.', JSON.stringify(ev.data).slice(0, 200));
        const headers = process.env.HF_TOKEN ? { Authorization: `Bearer ${process.env.HF_TOKEN}` } : {};
        const r = await fetch(saida.url, { headers, signal });
        if (!r.ok) throw new ErroMotor('falha', 'Não conseguimos baixar a imagem pronta.', `HTTP ${r.status}`);
        const img = Buffer.from(await r.arrayBuffer());
        if (await ehAvisoNsfw(img))
          throw new ErroMotor('recusado', 'O provador não conseguiu gerar esta prova. Tente uma foto de frente, com roupa justa ao corpo e fundo simples.', 'filtro NSFW do Space');
        return img;
      }
    }
    throw new ErroMotor('falha', 'O motor terminou sem devolver imagem.');
  } catch (e) {
    if (signal?.aborted) throw signal.reason;
    throw traduzir(e);
  } finally {
    signal?.removeEventListener('abort', cancelar);
  }
}

export const nome = `CatVTON (${SPACE})`;
export const provedor = 'Hugging Face';
