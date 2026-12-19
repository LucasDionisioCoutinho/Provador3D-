// Chamada comum aos modelos do fal.ai (FASHN, Nano Banana): envia o pedido, traduz os erros para
// mensagens da cliente e devolve a imagem pronta. Chave em https://fal.ai/dashboard/keys
import { ErroMotor } from './erros.js';

export const dataUri = (jpeg) => `data:image/jpeg;base64,${jpeg.toString('base64')}`;

/**
 * @param {string} url endpoint (https://fal.run/...)
 * @param {object} corpo JSON do pedido (com as imagens em data URI)
 * @param {AbortSignal} [signal]
 * @returns {Promise<Buffer>} primeira imagem da resposta
 */
export async function chamarFal(url, corpo, signal) {
  const chave = process.env.FAL_KEY;
  if (!chave) throw new ErroMotor('config', 'O provador não está configurado.', 'FAL_KEY ausente');

  let r;
  try {
    r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Key ${chave}` },
      body: JSON.stringify(corpo),
      signal,
    });
  } catch (e) {
    if (signal?.aborted) throw signal.reason;
    throw new ErroMotor('indisponivel', 'O provador está fora do ar agora. Tente de novo mais tarde.', e.message);
  }

  const json = await r.json().catch(() => ({}));
  const msg = JSON.stringify(json?.detail ?? json?.error ?? json).slice(0, 300);
  if (r.status === 401 || r.status === 403)
    throw new ErroMotor('config', 'O provador não está configurado.', `chave recusada (${r.status}): confira FAL_KEY. ${msg}`);
  if (r.status === 402 || /balance|billing|credit|exhausted/i.test(msg))
    throw new ErroMotor('config', 'O provador não está configurado.', `sem saldo no fal.ai: ${msg}`);
  if (r.status === 429 || r.status === 503)
    throw new ErroMotor('lotado', 'O provador está com muita procura agora. Tente de novo em alguns minutos.', msg);
  if (r.status === 422 || r.status === 400) {
    if (/pose|person|human|body|detect/i.test(msg))
      throw new ErroMotor('recusado', 'Não encontramos uma pessoa bem visível na foto. Envie uma foto de frente, do quadril para cima ou de corpo inteiro.', msg);
    if (/nsfw|moderat|safety|content/i.test(msg))
      throw new ErroMotor('recusado', 'O provador recusou esta foto. Tente uma foto de frente, com roupa, em lugar claro.', msg);
    throw new ErroMotor('falha', 'Não conseguimos gerar a imagem. Tente outra foto ou outra peça.', `HTTP ${r.status} ${msg}`);
  }
  if (!r.ok) throw new ErroMotor('falha', 'Não conseguimos gerar a imagem. Tente outra foto ou outra peça.', `HTTP ${r.status} ${msg}`);
  if (json.has_nsfw_concepts?.[0])
    throw new ErroMotor('recusado', 'O provador recusou esta foto. Tente uma foto de frente, com roupa, em lugar claro.', 'nsfw no resultado');

  const imagem = json.images?.[0]?.url;
  if (!imagem) throw new ErroMotor('falha', 'O motor não devolveu imagem.', msg);
  if (imagem.startsWith('data:')) return Buffer.from(imagem.slice(imagem.indexOf(',') + 1), 'base64');

  // Se o fal devolver uma URL em vez de data URI, baixa a imagem.
  const img = await fetch(imagem, { signal }).catch((e) => {
    if (signal?.aborted) throw signal.reason;
    throw new ErroMotor('falha', 'Não conseguimos baixar a imagem pronta.', e.message);
  });
  if (!img.ok) throw new ErroMotor('falha', 'Não conseguimos baixar a imagem pronta.', `HTTP ${img.status}`);
  return Buffer.from(await img.arrayBuffer());
}
