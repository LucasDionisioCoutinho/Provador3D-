// Avisos para o dono da Vestiia: loja nova (site ou Nuvemshop), metade e fim das provas,
// pagamentos, desinstalação, demo no teto do dia.
//
// Vão por e-mail (Resend, a mesma chave dos e-mails para as lojas) para AVISO_EMAIL, padrão
// contato@vestiia.com.br (AVISO_EMAIL=off desliga). Opcional: AVISO_URL, um endereço que recebe o
// texto por POST (ex.: tópico do ntfy.sh). Sem e-mail configurado, o aviso fica só no log.
import { PLANOS } from './planos.js';
import { criarEmail } from './email.js';

const log = (...a) => console.log(new Date().toISOString(), ...a);

/**
 * Confere se a prova que acabou de ser registrada fez a loja cruzar um dos avisos do plano.
 * Dispara uma vez por aviso: só quando o total do mês é exatamente o número do aviso.
 * @returns {string|null} o texto enviado (para testes)
 */
export function conferirAviso(loja, uso, enviar = enviarAviso) {
  const plano = PLANOS[loja.plano];
  for (const f of plano?.avisos || []) {
    if (uso.provas !== Math.ceil(uso.limite * f)) continue;
    const teste = loja.plano === 'teste';
    const texto = f >= 1
      ? (teste
        ? `${loja.nome} (${plano.nome}) usou as ${uso.limite} provas do teste. O botão saiu do site até a loja assinar.`
        : `${loja.nome} (${plano.nome}) usou as ${uso.limite} provas do mês.${loja.extra ? ' Segue cobrando prova extra.' : ' O botão saiu do site até virar o mês.'}`)
      : `${loja.nome} (${plano.nome}) usou ${uso.provas} de ${uso.limite} provas ${teste ? 'do teste' : 'do mês'} (${Math.round(f * 100)}%).`;
    enviar(texto, loja.plano === 'teste' ? 'Teste grátis em uso: hora de oferecer o plano' : 'Uso do plano');
    return texto;
  }
  return null;
}

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Manda o aviso (sem esperar: quem chama segue na hora). `email` troca o envio nos testes. */
export function enviarAviso(texto, titulo = 'Vestiia', { email = criarEmail() } = {}) {
  log(`[aviso] ${texto}`);
  const para = process.env.AVISO_EMAIL || 'contato@vestiia.com.br';
  if (email.ativo && para !== 'off') {
    const quando = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
    email.enviar({
      para,
      assunto: `Aviso Vestiia: ${titulo}`,
      html: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#0b0b0f"><p style="margin:0 0 12px">${esc(texto)}</p><p style="margin:0;font-size:12px;color:#666">${esc(quando)} · aviso automático do servidor da Vestiia</p></div>`,
      texto: `${texto}\n\n${quando} · aviso automático do servidor da Vestiia`,
    }).catch((e) => log(`[aviso] e-mail não enviado: ${e.message}`));
  }
  const url = process.env.AVISO_URL;
  if (!url) return;
  fetch(url, { method: 'POST', body: texto, // cabeçalho só aceita ASCII: título sem acento
    headers: { Title: titulo.normalize('NFD').replace(/[^\x20-\x7e]/g, ''), Tags: 'shirt' }, signal: AbortSignal.timeout(8000) })
    .catch((e) => log(`[aviso] não enviado: ${e.message}`));
}
