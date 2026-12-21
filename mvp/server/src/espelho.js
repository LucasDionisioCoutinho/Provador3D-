// Cópia do banco no Turso (SQLite na nuvem, plano grátis), para os dados sobreviverem quando o
// servidor reinicia ou é atualizado (no Render grátis, o disco é apagado a cada vez).
//
// O banco do dia a dia continua sendo o SQLite local (rápido e síncrono). Cada gravação também
// vai para o Turso, em fila e em ordem, com novas tentativas se a rede falhar. Quando o servidor
// sobe, ele baixa tudo do Turso antes de atender (carregar).
//
// Sem dependência: fala com o Turso pela API HTTP dele (POST /v2/pipeline).
// Configuração: TURSO_URL (libsql://... ou https://...) e TURSO_TOKEN.

const TENTATIVAS = 5;

// Valor do JavaScript -> valor da API do Turso.
function valor(v) {
  if (v === null || v === undefined) return { type: 'null' };
  if (typeof v === 'number' && Number.isInteger(v)) return { type: 'integer', value: String(v) };
  if (typeof v === 'number') return { type: 'float', value: v };
  if (typeof v === 'boolean') return { type: 'integer', value: v ? '1' : '0' };
  return { type: 'text', value: String(v) };
}
// Valor da API do Turso -> JavaScript.
function lerValor(v) {
  if (!v || v.type === 'null') return null;
  if (v.type === 'integer') return Number(v.value);
  return v.value;
}

/**
 * @param {{ url: string, token: string, http?: typeof fetch, esperar?: (ms: number) => Promise<void> }} opcoes
 */
export function criarEspelho({ url, token, http = fetch, esperar = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const base = String(url).replace(/^libsql:\/\//, 'https://').replace(/\/+$/, '');
  let fila = [];
  let enviando = null;

  async function pipeline(comandos) {
    const r = await http(`${base}/v2/pipeline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requests: [...comandos.map(({ sql, args = [] }) => ({ type: 'execute', stmt: { sql, args: args.map(valor) } })), { type: 'close' }],
      }),
    });
    if (!r.ok) throw new Error(`Turso respondeu ${r.status}`);
    const { results = [] } = await r.json();
    const erro = results.find((x) => x.type === 'error');
    if (erro) throw new Error(`Turso: ${erro.error?.message || 'erro'}`);
    return results.slice(0, comandos.length).map((x) => {
      const res = x.response?.result;
      if (!res) return [];
      const cols = res.cols.map((c) => c.name);
      return res.rows.map((linha) => Object.fromEntries(linha.map((v, i) => [cols[i], lerValor(v)])));
    });
  }

  // Manda o que estiver na fila, em ordem. Se falhar, tenta de novo com espera crescente;
  // depois de várias falhas, registra no log e desiste daquele lote (o servidor segue no ar).
  async function enviar() {
    while (fila.length) {
      const lote = fila;
      fila = [];
      for (let t = 1; ; t++) {
        try { await pipeline(lote); break; } catch (e) {
          if (t >= TENTATIVAS) { console.error(`[turso] ${lote.length} gravação(ões) perdida(s): ${e.message}`); break; }
          await esperar(500 * 2 ** t);
        }
      }
    }
    enviando = null;
  }

  return {
    /** Executa já e devolve as linhas de cada comando (usado ao subir o servidor). */
    consultar: (comandos) => pipeline(comandos),
    /** Põe uma gravação na fila (não espera a rede). */
    gravar(sql, args) {
      fila.push({ sql, args });
      enviando ||= enviar();
    },
    /** Espera a fila esvaziar (antes de encerrar um script). */
    async esvaziar() { while (enviando) await enviando; },
  };
}
