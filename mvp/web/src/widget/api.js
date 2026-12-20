// Chamadas ao back-end. `base` vazio = mesmo domínio.

function visitante() {
  const k = 'provador.visitante';
  try {
    let id = localStorage.getItem(k);
    if (!id) { id = crypto.randomUUID(); localStorage.setItem(k, id); }
    return id;
  } catch {
    return '';
  }
}

// Código da loja cliente (data-loja-id na tag do site). Vai em toda chamada: o servidor confere
// se a loja está ativa, se o pedido veio do site dela e se ainda há provas no plano do mês.
let lojaId = '';
export function usarLoja(id) { lojaId = String(id || ''); }
const cabecalhos = () => ({ 'X-Visitante': visitante(), ...(lojaId ? { 'X-Loja': lojaId } : {}) });

/** A loja pode mostrar o botão? (ativa, no site certo, com provas no mês). Sem código: null. */
export async function buscarLoja(base = '') {
  // Pergunta sempre: sem código, o servidor diz se aceita sites sem cadastro (EXIGIR_LOJA).
  try {
    const r = await fetch(`${base}/api/loja${lojaId ? `?loja=${encodeURIComponent(lojaId)}` : ''}`);
    return r.ok ? await r.json() : { disponivel: false };
  } catch {
    return { disponivel: false };
  }
}

/** Contador para o relatório da loja (botão visto, provador aberto, compra depois da prova). */
export function registrarEvento(base, tipo, peca = '') {
  if (!lojaId || !navigator.sendBeacon) return;
  try {
    navigator.sendBeacon(`${base}/api/evento`, new Blob([JSON.stringify({ loja: lojaId, tipo, peca })], { type: 'text/plain' }));
  } catch { /* número a menos no relatório não atrapalha a cliente */ }
}

export async function buscarCatalogo(base = '') {
  const r = await fetch(`${base}/api/catalogo`);
  if (!r.ok) throw new Error('Não conseguimos carregar o catálogo.');
  return (await r.json()).map((p) => ({ ...p, imagem: base + p.imagem }));
}

export async function buscarLimite(base = '') {
  const r = await fetch(`${base}/api/limite`, { headers: cabecalhos() });
  return r.ok ? r.json() : null;
}

/**
 * Envia foto + peça. Devolve { blob, restantes } ou lança Error com mensagem para a cliente.
 */
export async function provar({ base = '', foto, roupa, peca, recorte, signal }) {
  const form = new FormData();
  // Peça da página da loja (URL da foto + tipo) ou do catálogo do servidor (id).
  if (peca?.url) {
    form.append('roupaUrl', peca.url); form.append('tipo', peca.tipo); form.append('nome', peca.nome || '');
  } else form.append('roupa', roupa);
  // Onde cortar a foto da peça (sem os pés da modelo): veja analisarPeca em checarFoto.js.
  if (recorte) form.append('recorte', recorte);
  // Versão do aviso de privacidade que a cliente viu (clicar em Provar é a concordância).
  form.append('aceite', 'widget-2026-12-19');
  form.append('foto', foto);
  let r;
  try {
    r = await fetch(`${base}/api/provar`, { method: 'POST', body: form, headers: cabecalhos(), signal });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new Error('Sem conexão com o provador. Confira sua internet e tente de novo.');
  }
  const restantes = r.headers.get('X-Provas-Restantes');
  if (!r.ok) {
    const corpo = await r.json().catch(() => ({}));
    const erro = new Error(corpo.mensagem || 'Algo deu errado. Tente de novo.');
    erro.codigo = corpo.erro;
    erro.restantes = restantes == null ? null : Number(restantes);
    throw erro;
  }
  return { blob: await r.blob(), restantes: restantes == null ? null : Number(restantes) };
}
