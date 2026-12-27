import { useEffect, useRef, useState } from 'react';
import { checarFoto, FotoRuim, analisarPeca } from './checarFoto.js';
import { buscarCatalogo, buscarLimite, provar } from './api.js';

/**
 * Modal do provador virtual.
 * @param {{ aberto: boolean, onFechar: () => void, api?: string, roupaInicial?: string, loja?: string,
 *   pecaExterna?: { nome: string, imagem: string, url: string, tipo: 'upper'|'lower'|'overall' } }} props
 *   pecaExterna: a peça lida da página de produto da loja (sem catálogo no servidor).
 *   marca: mostra a assinatura discreta "Provador por Vestiia" no rodapé.
 *   onProvou: chamada quando uma prova fica pronta (o embed usa para o relatório da loja).
 *   compra: em página de produto da loja, { tamanhos(), comprar(tamanho) } para escolher o
 *     tamanho e pôr no carrinho direto do resultado (usa o "Comprar" da própria loja).
 */
// O que a tela diz enquanto a IA trabalha, pelo tempo de espera.
function etapa(s) {
  if (s < 4) return 'Analisando sua foto…';
  if (s < 9) return 'Encontrando seu corpo e sua pose…';
  if (s < 16) return 'Vestindo a peça em você…';
  if (s < 25) return 'Ajustando caimento e detalhes…';
  return 'Quase pronto…';
}

export function Provador({ aberto, onFechar, api = '', roupaInicial, pecaExterna, loja = 'esta loja', marca = true, onProvou, compra }) {
  const dialogo = useRef(null);
  const [catalogo, setCatalogo] = useState([]);
  const [roupa, setRoupa] = useState(roupaInicial || null);
  const [foto, setFoto] = useState(null); // { arquivo, url }
  const [checando, setChecando] = useState(false);
  const [erroFoto, setErroFoto] = useState('');
  const [aviso, setAviso] = useState('');
  const [fase, setFase] = useState('montar'); // montar | provando | pronto
  const [erro, setErro] = useState('');
  const [resultado, setResultado] = useState(null); // url do blob
  const [restantes, setRestantes] = useState(null);
  const [segundos, setSegundos] = useState(0);
  const [provedor, setProvedor] = useState('');
  const [tamanhos, setTamanhos] = useState(null); // tamanhos da página da loja
  const [tamanho, setTamanho] = useState('');
  const pedido = useRef(null);

  useEffect(() => {
    const d = dialogo.current;
    if (aberto && !d.open) d.showModal();
    if (!aberto && d.open) d.close();
  }, [aberto]);

  useEffect(() => {
    if (!aberto) return;
    if (!pecaExterna) buscarCatalogo(api).then(setCatalogo).catch((e) => setErro(e.message));
    buscarLimite(api).then((l) => l && setRestantes(l.restantes)).catch(() => {});
    fetch(`${api}/api/saude`).then((r) => r.json()).then((s) => setProvedor(s.provedor || '')).catch(() => {});
  }, [aberto, api, pecaExterna]);

  useEffect(() => { if (roupaInicial) setRoupa(roupaInicial); }, [roupaInicial]);

  // Ao mostrar o resultado, volta a janela para o topo (senão abre rolada no meio da imagem).
  useEffect(() => { if (fase === 'pronto' && dialogo.current) dialogo.current.scrollTop = 0; }, [fase]);

  useEffect(() => {
    if (fase !== 'provando') return;
    setSegundos(0);
    const t = setInterval(() => setSegundos((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [fase]);

  // Ao fechar, a foto e o resultado somem da memória da página.
  function limpar() {
    pedido.current?.abort();
    if (foto) URL.revokeObjectURL(foto.url);
    if (resultado) URL.revokeObjectURL(resultado);
    setFoto(null); setResultado(null); setErro(''); setErroFoto(''); setAviso(''); setFase('montar');
  }
  function fechar() { limpar(); onFechar?.(); }

  async function escolherFoto(e) {
    const arquivo = e.target.files?.[0];
    e.target.value = '';
    if (arquivo) await conferir(arquivo);
  }

  async function conferir(arquivo) {
    if (foto) URL.revokeObjectURL(foto.url);
    setFoto(null); setErroFoto(''); setAviso(''); setErro(''); setChecando(true);
    try {
      const r = await checarFoto(arquivo, tipoPeca);
      setFoto({ arquivo: r.arquivo, url: URL.createObjectURL(r.arquivo) });
      if (r.aviso) setAviso(r.aviso);
    } catch (err) {
      setErroFoto(err instanceof FotoRuim ? err.message : 'Não conseguimos ler esta foto. Tente outra.');
    } finally {
      setChecando(false);
    }
  }

  async function enviar() {
    setErro(''); setFase('provando');
    pedido.current = new AbortController();
    try {
      const pecaAtual = pecaExterna || catalogo.find((p) => p.id === roupa);
      const { recorte } = pecaAtual ? await analisarPeca(pecaAtual.url || pecaAtual.imagem) : {};
      const r = await provar({ base: api, foto: foto.arquivo, roupa, peca: pecaExterna, recorte, signal: pedido.current.signal });
      if (resultado) URL.revokeObjectURL(resultado);
      setResultado(URL.createObjectURL(r.blob));
      if (r.restantes != null) setRestantes(r.restantes);
      setTamanhos(compra?.tamanhos() || null); setTamanho('');
      setFase('pronto');
      onProvou?.(pecaAtual);
    } catch (err) {
      if (err.name === 'AbortError') return;
      if (err.restantes != null) setRestantes(err.restantes);
      setErro(err.message); setFase('montar');
    }
  }

  const peca = pecaExterna || catalogo.find((p) => p.id === roupa);
  const tipoPeca = peca?.tipo || 'upper';
  // Aberto pelo botão de um produto: a peça já está escolhida, não mostra a lista.
  const pecaFixa = !!roupaInicial || !!pecaExterna;
  const tipoConferido = useRef(tipoPeca);
  useEffect(() => {
    if (tipoConferido.current === tipoPeca) return;
    tipoConferido.current = tipoPeca;
    if (foto) conferir(foto.arquivo);
  }, [tipoPeca]); // eslint-disable-line react-hooks/exhaustive-deps
  const semProvas = restantes === 0;
  const precisaTamanho = !!tamanhos?.opcoes.length;
  const esgotado = precisaTamanho && tamanhos.opcoes.every((o) => !o.disponivel);
  async function porNoCarrinho() {
    fechar(); // fecha o provador para a cliente ver o carrinho da loja abrir
    await compra.comprar(precisaTamanho ? tamanho : '');
  }
  const podeProvar = foto && peca && !checando && !semProvas;

  return (
    <dialog ref={dialogo} className={fase === 'pronto' && resultado ? 'pv pv-fixo pv-modo-resultado' : fase === 'montar' && pecaFixa ? 'pv pv-fixo pv-modo-montar' : 'pv'} onClose={fechar} aria-labelledby="pv-titulo">
      <header className="pv-topo">
        <h2 id="pv-titulo">Provador virtual</h2>
        <button type="button" className="pv-x" onClick={fechar} aria-label="Fechar">×</button>
      </header>

      {fase === 'pronto' && resultado ? (
        // Tudo cabe na tela sem rolar: a foto ocupa o espaço que sobra (provador.css, .pv-modo-resultado)
        // e a peça da loja fica pequena no canto dela.
        <section className="pv-corpo pv-resultado">
          <div className="pv-comparar">
            <img src={resultado} alt={`Você vestindo ${peca?.nome}`} className="pv-final" />
            <figure className="pv-mini"><img src={peca?.imagem} alt={`Foto da loja: ${peca?.nome}`} className="pv-produto" /><figcaption>Na loja</figcaption></figure>
          </div>
          <div className="pv-lado">
          <p className="pv-nota">Imagem criada por IA para você ter uma ideia de cor e estilo. O caimento na vida real pode variar um pouco. Para o tamanho, confira a tabela de medidas da loja.</p>
          {compra && !esgotado && (
            <div className="pv-compra">
              {precisaTamanho && (
                <fieldset className="pv-tamanhos">
                  <legend>{tamanhos.rotulo}</legend>
                  {tamanhos.opcoes.map((o) => (
                    <label key={o.valor} className={o.disponivel ? '' : 'pv-indisponivel'}>
                      <input type="radio" name="pv-tamanho" value={o.valor} disabled={!o.disponivel}
                        checked={tamanho === o.valor} onChange={() => setTamanho(o.valor)} />
                      <span>{o.texto || o.valor}</span>
                    </label>
                  ))}
                </fieldset>
              )}
              <button type="button" className="pv-btn pv-carrinho" disabled={precisaTamanho && !tamanho} onClick={porNoCarrinho}>
                {precisaTamanho && !tamanho ? `Escolha o ${tamanhos.rotulo.toLowerCase()}` : 'Adicionar ao carrinho'}
              </button>
            </div>
          )}
          <div className="pv-acoes">
            <a className={compra && !esgotado ? 'pv-btn pv-sec' : 'pv-btn'} href={resultado} download={`provador-${peca?.id || 'resultado'}.jpg`}>Baixar</a>
            <button type="button" className="pv-btn pv-sec" onClick={() => setFase('montar')}>{pecaFixa ? 'Provar com outra foto' : 'Provar outra peça'}</button>
          </div>
          {restantes != null && <p className="pv-cota">{restantes > 0 ? `Você ainda pode fazer ${restantes} ${restantes === 1 ? 'prova' : 'provas'} hoje.` : 'Você usou todas as provas de hoje.'}</p>}
          </div>
        </section>
      ) : fase === 'provando' && foto ? (
        <section className="pv-corpo pv-carregando" role="status" aria-live="polite">
          {/* A foto da cliente sendo "escaneada" enquanto a IA trabalha. */}
          <div className="pv-scan">
            <img src={foto.url} alt="Sua foto" />
            <span className="pv-scan-luz" aria-hidden="true" />
            <span className="pv-scan-canto pv-c1" aria-hidden="true" /><span className="pv-scan-canto pv-c2" aria-hidden="true" />
            <span className="pv-scan-canto pv-c3" aria-hidden="true" /><span className="pv-scan-canto pv-c4" aria-hidden="true" />
            <span className="pv-scan-etiqueta"><i aria-hidden="true" />{segundos < 4 ? 'Analisando' : segundos < 20 ? 'Provando' : 'Finalizando'}</span>
            {peca && <img className="pv-scan-peca" src={peca.imagem} alt="" />}
          </div>
          <p className="pv-scan-texto"><b>{etapa(segundos)}</b><br />
            <small>{segundos <= 25 ? `Leva de 10 a 25 segundos · ${segundos}s` : 'Está levando um pouco mais que o normal. Falta pouco!'}</small></p>
          <div className="pv-barra" aria-hidden="true"><span style={{ width: `${Math.min(95, (segundos / 22) * 90)}%` }} /></div>
          <button type="button" className="pv-btn pv-sec" onClick={() => { pedido.current?.abort(); setFase('montar'); }}>Cancelar</button>
        </section>
      ) : (
        // Aberto num produto (peça já escolhida): cabe na tela sem rolar, a foto encolhe (pv-montar).
        <section className={pecaFixa ? 'pv-corpo pv-montar' : 'pv-corpo'}>
          <div className="pv-passo pv-passo-foto">
            <h3>1. Sua foto</h3>
            <p className="pv-regra"><b>Envie uma foto sua de frente</b>, em um lugar bem iluminado.</p>
            
            <label className="pv-upload">
              <input type="file" accept="image/jpeg,image/png" onChange={escolherFoto} disabled={checando} />
              {foto ? <img src={foto.url} alt="Sua foto" /> : <span>{checando ? 'Conferindo a foto…' : 'Toque aqui para tirar ou escolher uma foto'}</span>}
            </label>
            {foto && !checando && <p className="pv-ok">Foto OK. <label className="pv-link">Trocar<input type="file" hidden accept="image/jpeg,image/png" onChange={escolherFoto} /></label></p>}
            {erroFoto && <p className="pv-erro" role="alert">{erroFoto}</p>}
            {aviso && <p className="pv-aviso">{aviso}</p>}
          </div>

          {pecaFixa ? (
          <div className="pv-passo">
            <h3>2. A peça</h3>
            {peca && (
              <div className="pv-escolhida">
                <img src={peca.imagem} alt="" />
                <span>{peca.nome}</span>
              </div>
            )}
          </div>
          ) : (
          <div className="pv-passo">
            <h3>2. A peça</h3>
            <div className="pv-pecas" role="radiogroup" aria-label="Peças">
              {catalogo.map((p) => (
                <button key={p.id} type="button" role="radio" aria-checked={p.id === roupa} className="pv-peca" onClick={() => setRoupa(p.id)}>
                  <img src={p.imagem} alt="" />
                  <span>{p.nome}</span>
                </button>
              ))}
            </div>
          </div>
          )}

          {erro && <p className="pv-erro" role="alert">{erro}</p>}
          <div className="pv-acoes">
            <button type="button" className="pv-btn" disabled={!podeProvar || fase === 'provando'} onClick={enviar}>Provar</button>
            <span className="pv-cota pv-tempo">Leva de 10 a 25 segundos.</span>
            {restantes != null && <span className="pv-cota">{semProvas ? 'Você usou as provas de hoje. Volte amanhã!' : `${restantes} ${restantes === 1 ? 'prova restante' : 'provas restantes'} hoje`}</span>}
          </div>
          {/* LGPD: aviso curto; clicar em Provar é a concordância. O texto completo fica em "Saiba mais". */}
          <details className="pv-lgpd">
            <summary>Ao clicar em Provar, você concorda em enviar sua foto para gerar a simulação. Ela é apagada logo em seguida. <span className="pv-link">Saiba mais</span></summary>
            <p>Sua foto vai para o servidor de {loja} e para o serviço de inteligência artificial {provedor ? `(${provedor}) ` : ''}só
              para gerar esta prova. Não guardamos a foto: ela é apagada assim que a imagem pronta chega para você.
              Não envie fotos de outras pessoas nem de menores de idade.</p>
          </details>
        </section>
      )}
      {marca && <p className="pv-marca">Provador por <b>Vestiia</b></p>}
    </dialog>
  );
}
