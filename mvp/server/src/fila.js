// Fila simples: no máximo `concorrencia` provas rodando e `maximo` esperando.
// Se a fila estiver cheia, recusa na hora (melhor do que deixar a cliente esperando à toa).
export class FilaCheia extends Error {}

export function criarFila({ concorrencia = 1, maximo = 5 } = {}) {
  let rodando = 0;
  const espera = [];

  function proxima() {
    while (rodando < concorrencia && espera.length) {
      const { tarefa, ok, falha, signal } = espera.shift();
      if (signal?.aborted) { falha(signal.reason); continue; }
      rodando++;
      // Libera a vaga quando a tarefa termina OU quando o pedido é cancelado (timeout):
      // um motor travado que ignora o cancelamento não pode prender a fila para sempre.
      let livre = false;
      const liberar = () => { if (livre) return; livre = true; signal?.removeEventListener('abort', aoAbortar); rodando--; proxima(); };
      const aoAbortar = () => { falha(signal.reason); liberar(); };
      signal?.addEventListener('abort', aoAbortar, { once: true });
      Promise.resolve().then(tarefa).then(ok, falha).finally(liberar);
    }
  }

  return {
    get tamanho() { return espera.length; },
    get ocupados() { return rodando; },
    /** Põe a tarefa na fila; se `signal` abortar enquanto espera, sai da fila. */
    entrar(tarefa, signal) {
      if (espera.length >= maximo && rodando >= concorrencia) return Promise.reject(new FilaCheia());
      return new Promise((ok, falha) => {
        const item = { tarefa, ok, falha, signal };
        espera.push(item);
        signal?.addEventListener('abort', () => {
          const i = espera.indexOf(item);
          if (i >= 0) { espera.splice(i, 1); falha(signal.reason); }
        }, { once: true });
        proxima();
      });
    },
  };
}
