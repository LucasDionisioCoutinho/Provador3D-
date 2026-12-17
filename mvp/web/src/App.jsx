import { useEffect, useState } from 'react';
import { Provador } from './widget/Provador.jsx';
import { buscarCatalogo } from './widget/api.js';
import './widget/provador.css';
import './loja.css';

// Página de demonstração: uma vitrine simples com o botão "Provar" em cada peça.
export default function App() {
  const [produtos, setProdutos] = useState([]);
  const [provando, setProvando] = useState(null);
  const [erro, setErro] = useState('');

  useEffect(() => { buscarCatalogo().then(setProdutos).catch((e) => setErro(e.message)); }, []);
  const preco = (v) => v?.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

  return (
    <div className="loja">
      <header className="loja-topo"><b>Loja Demo</b><span>Provador virtual · MVP</span></header>
      <main>
        <h1>Novidades</h1>
        <p className="loja-sub">Clique em <b>Provar em mim</b> para ver a peça vestida numa foto sua.</p>
        {erro && <p className="loja-erro">{erro} O servidor está rodando? (cd mvp/server && npm start)</p>}
        <div className="loja-grade">
          {produtos.map((p) => (
            <article key={p.id} className="loja-card">
              <img src={p.imagem} alt={p.nome} />
              <h2>{p.nome}</h2>
              <p>{preco(p.preco)}</p>
              <button type="button" onClick={() => setProvando(p.id)}>Provar em mim</button>
            </article>
          ))}
        </div>
      </main>
      <Provador aberto={!!provando} roupaInicial={provando} loja="Loja Demo" onFechar={() => setProvando(null)} />
    </div>
  );
}
