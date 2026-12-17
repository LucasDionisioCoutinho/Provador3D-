// Motor B: Gemini (Google AI Studio), modelo de edição de imagem, via API REST.
import { ErroMotor } from './erros.js';

const MODELO = process.env.GEMINI_MODEL || 'gemini-2.5-flash-image';
const PROMPT = 'Vista a roupa da segunda imagem na pessoa da primeira, mantendo rosto, corpo, pose e fundo iguais';

/**
 * @param {Buffer} fotoPessoa JPEG já normalizado
 * @param {Buffer} fotoRoupa  JPEG da peça em fundo liso
 * @param {{signal?: AbortSignal}} opcoes
 * @returns {Promise<Buffer>} imagem pronta
 */
export async function provar(fotoPessoa, fotoRoupa, { signal } = {}) {
  const chave = process.env.GEMINI_API_KEY;
  if (!chave) throw new ErroMotor('config', 'O provador não está configurado.', 'GEMINI_API_KEY ausente');

  const corpo = {
    contents: [{
      role: 'user',
      parts: [
        { inline_data: { mime_type: 'image/jpeg', data: fotoPessoa.toString('base64') } },
        { inline_data: { mime_type: 'image/jpeg', data: fotoRoupa.toString('base64') } },
        { text: PROMPT },
      ],
    }],
    generationConfig: { responseModalities: ['IMAGE'] },
  };

  let r;
  try {
    r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODELO}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': chave },
      body: JSON.stringify(corpo),
      signal,
    });
  } catch (e) {
    if (signal?.aborted) throw signal.reason;
    throw new ErroMotor('indisponivel', 'O provador está fora do ar agora. Tente de novo mais tarde.', e.message);
  }
  corpo.contents = null; // solta as imagens em base64

  const json = await r.json().catch(() => ({}));
  if (r.status === 429 && /limit: 0\b/.test(json?.error?.message || ''))
    throw new ErroMotor('config', 'O provador não está configurado.', 'cota zero: o nível gratuito não gera imagens; ative o faturamento no projeto do Google AI Studio');
  if (r.status === 429 || r.status === 503)
    throw new ErroMotor('lotado', 'O provador está com muita procura agora. Tente de novo em alguns minutos.', json?.error?.message);
  if (r.status === 404 || r.status === 400 && /model/i.test(json?.error?.message || ''))
    throw new ErroMotor('config', 'O provador não está configurado.', `modelo "${MODELO}" não encontrado: ajuste GEMINI_MODEL (${json?.error?.message || ''})`);
  if (r.status === 401 || r.status === 403)
    throw new ErroMotor('config', 'O provador não está configurado.', `chave recusada (${r.status}): confira GEMINI_API_KEY`);
  if (!r.ok)
    throw new ErroMotor('falha', 'Não conseguimos gerar a imagem. Tente outra foto ou outra peça.', `HTTP ${r.status} ${json?.error?.message || ''}`);

  if (json.promptFeedback?.blockReason)
    throw new ErroMotor('recusado', 'O provador recusou esta foto. Tente uma foto de frente, com roupa, em lugar claro.', json.promptFeedback.blockReason);
  const partes = json.candidates?.[0]?.content?.parts || [];
  const img = partes.find((p) => p.inlineData || p.inline_data);
  if (!img) {
    const motivo = json.candidates?.[0]?.finishReason || partes.map((p) => p.text).join(' ');
    throw new ErroMotor('recusado', 'O provador não conseguiu vestir esta peça nesta foto. Tente outra foto.', motivo);
  }
  return Buffer.from((img.inlineData || img.inline_data).data, 'base64');
}

export const nome = `Gemini (${MODELO})`;
export const provedor = 'Google Gemini';
