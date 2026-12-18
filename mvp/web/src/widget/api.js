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

export async function buscarCatalogo(base = '') {
  const r = await fetch(`${base}/api/catalogo`);
  if (!r.ok) throw new Error('Não conseguimos carregar o catálogo.');
  return (await r.json()).map((p) => ({ ...p, imagem: base + p.imagem }));
}

export async function buscarLimite(base = '') {
  const r = await fetch(`${base}/api/limite`, { headers: { 'X-Visitante': visitante() } });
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
  // Onde cortar a foto da peça (só a roupa, sem rosto e pés da modelo): veja recortePeca.
  if (recorte) form.append('recorte', recorte);
  form.append('foto', foto);
  let r;
  try {
    r = await fetch(`${base}/api/provar`, { method: 'POST', body: form, headers: { 'X-Visitante': visitante() }, signal });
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
