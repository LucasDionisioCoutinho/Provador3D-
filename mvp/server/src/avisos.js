// Avisos para o dono da Vestiia quando uma loja chega a uma parte do limite do mês
// (ex.: teste grátis com metade usada = hora de oferecer o plano pago).
//
// AVISO_URL: endereço que recebe o texto por POST. O mais simples é um tópico do ntfy.sh
// (grátis, sem conta): AVISO_URL=https://ntfy.sh/um-nome-dificil-de-adivinhar e instale o
// app ntfy no celular inscrito no mesmo tópico. Sem AVISO_URL, o aviso só vai para o log.
import { PLANOS } from './planos.js';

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
    enviar(texto, loja.plano === 'teste' ? 'Teste gratis em uso: hora de oferecer o plano' : 'Uso do plano');
    return texto;
  }
  return null;
}

export function enviarAviso(texto, titulo = 'Vestiia') {
  log(`[aviso] ${texto}`);
  const url = process.env.AVISO_URL;
  if (!url) return;
  fetch(url, { method: 'POST', body: texto, // cabeçalho só aceita ASCII: título sem acento
    headers: { Title: titulo, Tags: 'shirt' }, signal: AbortSignal.timeout(8000) })
    .catch((e) => log(`[aviso] não enviado: ${e.message}`));
}
