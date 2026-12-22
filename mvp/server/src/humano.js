// Confere o "não sou um robô" (Cloudflare Turnstile, grátis) da demonstração do site.
// Cada prova da demo custa para a Vestiia: o captcha impede que um robô gaste o teto do dia.
// Sem TURNSTILE_SECRET (desenvolvimento), não confere.
const URL_TURNSTILE = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export async function ehHumano(token, ip) {
  const segredo = process.env.TURNSTILE_SECRET;
  if (!segredo) return true;
  if (!token) return false;
  try {
    const corpo = new URLSearchParams({ secret: segredo, response: String(token).slice(0, 2048) });
    if (ip) corpo.set('remoteip', ip);
    const r = await fetch(URL_TURNSTILE, { method: 'POST', body: corpo, signal: AbortSignal.timeout(8000) });
    return (await r.json()).success === true;
  } catch {
    return false; // sem resposta da Cloudflare: melhor recusar do que deixar passar
  }
}
