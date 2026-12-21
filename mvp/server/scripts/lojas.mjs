// Cadastro das lojas clientes e relatório do mês. Rode no servidor (usa o mesmo BANCO do .env):
//
//   npm run lojas -- listar
//   npm run lojas -- criar minha-loja --nome "Minha Loja" --dominios minhaloja.com.br --plano piloto
//   npm run lojas -- plano minha-loja essencial
//   npm run lojas -- extra minha-loja sim          (passa do limite cobrando R$ 1,50 por prova)
//   npm run lojas -- dominios minha-loja minhaloja.com.br,minha-loja.lojavirtualnuvem.com.br
//   npm run lojas -- desativar minha-loja          (o botão some do site) | ativar minha-loja
//   npm run lojas -- relatorio minha-loja [2026-12]
//   npm run lojas -- aceites [2026-12]            (registro das concordâncias com o uso da foto)
//
// Com TURSO_URL e TURSO_TOKEN, lê e grava no Turso (o banco do servidor no ar). O servidor que já
// está rodando só vê mudanças de loja (plano, domínios, ativa) depois de reiniciar.
import 'dotenv/config';
import { abrirBanco } from '../src/lojas.js';
import { criarEspelho } from '../src/espelho.js';
import { PLANOS, PRECO_EXTRA } from '../src/planos.js';
import { TEXTOS_ACEITE } from '../src/aceite.js';

const [comando, id, ...resto] = process.argv.slice(2);
const opcao = (nome) => { const i = resto.indexOf(`--${nome}`); return i >= 0 ? resto[i + 1] : undefined; };
const reais = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const sim = (v) => /^(sim|s|on|1|true)$/i.test(String(v));
const turso = process.env.TURSO_URL && process.env.TURSO_TOKEN ? criarEspelho({ url: process.env.TURSO_URL, token: process.env.TURSO_TOKEN }) : null;
const lojas = abrirBanco(turso ? ':memory:' : undefined, turso);
await lojas.carregar();

function mostrar(l) {
  const u = lojas.uso(l);
  console.log(`${l.id.padEnd(16)} ${l.nome.padEnd(20)} ${PLANOS[l.plano].nome.padEnd(16)} ${String(u.provas).padStart(5)}/${u.limite} no mês`
    + `${l.extra ? '  +extra' : ''}${l.ativa ? '' : '  (DESATIVADA)'}   ${l.dominios.join(', ')}`);
}
function exigir(l) { if (!l) { console.error(`Loja não encontrada: ${id}`); process.exit(1); } return l; }

try {
  switch (comando) {
    case 'listar': {
      const todas = lojas.listar();
      if (!todas.length) console.log('Nenhuma loja cadastrada.');
      todas.forEach(mostrar);
      break;
    }
    case 'criar':
      mostrar(lojas.criar({ id, nome: opcao('nome'), dominios: opcao('dominios'), plano: opcao('plano') || 'teste', extra: sim(opcao('extra')) }));
      console.log(`\nTag para o site da loja:\n<script src="https://SEU-SERVIDOR/widget/provador-widget.js" data-api="https://SEU-SERVIDOR" data-loja-id="${id}"></script>`);
      break;
    case 'plano': mostrar(lojas.atualizar(id, { plano: resto[0] })); break;
    case 'extra': mostrar(lojas.atualizar(id, { extra: sim(resto[0]) })); break;
    case 'dominios': mostrar(lojas.atualizar(id, { dominios: resto[0] })); break;
    case 'nome': mostrar(lojas.atualizar(id, { nome: resto.join(' ') })); break;
    case 'ativar': mostrar(lojas.atualizar(id, { ativa: true })); break;
    case 'desativar': mostrar(lojas.atualizar(id, { ativa: false })); break;
    case 'aceites': {
      // Aqui o "id" é o mês (AAAA-MM).
      const lista = lojas.aceites(id);
      console.log(`${lista.length} aceite(s)${id ? ' em ' + id : ' neste mês'} (horário UTC)\n`);
      for (const a of lista) console.log(`${a.quando}  ${a.canal.padEnd(16)} ${a.versao}  prova ${a.prova}`);
      const versoes = [...new Set(lista.map((a) => a.versao))];
      for (const v of versoes) console.log(`\nTexto ${v}:\n  ${TEXTOS_ACEITE[v] || '(versão desconhecida)'}`);
      break;
    }
    case 'relatorio': {
      const r = lojas.relatorio(exigir(lojas.buscar(id)), resto[0]);
      console.log(`\n${r.loja} · ${r.mes} · plano ${r.plano} (${r.limite} provas)\n`);
      console.log(`  Páginas com o botão      ${r.botao}`);
      console.log(`  Abriram o provador       ${r.abriu}   (${r.taxaAbertura}% das páginas)`);
      console.log(`  Provas entregues         ${r.provou}   de ${r.limite}`);
      console.log(`  Provas que falharam      ${r.falhou}   (não contam)`);
      console.log(`  Clicaram em Comprar      ${r.comprou_apos_prova}   depois de provar (${r.taxaCompraAposProva}% das provas)`);
      if (r.pecas.length) {
        console.log('\n  Peças mais provadas');
        for (const p of r.pecas) console.log(`    ${String(p.n).padStart(4)}  ${p.peca}`);
      }
      console.log(`\n  Cobrança: plano ${reais(r.cobranca.plano)}`
        + (r.cobranca.extras ? ` + ${r.cobranca.extras} provas extras × ${reais(PRECO_EXTRA)} = ${reais(r.cobranca.valorExtras)}` : '')
        + `  →  total ${reais(r.cobranca.total)}\n`);
      break;
    }
    default:
      console.log('Comandos: listar | criar <código> --nome --dominios --plano [--extra sim] | plano | extra | dominios | nome | ativar | desativar | relatorio <código> [AAAA-MM]');
      console.log(`Planos: ${Object.entries(PLANOS).map(([k, p]) => `${k} (${p.provas} provas, ${reais(p.preco)})`).join(', ')}`);
  }
  await lojas.esvaziar();
} catch (e) {
  console.error(`Erro: ${e.message}`);
  process.exit(1);
}
