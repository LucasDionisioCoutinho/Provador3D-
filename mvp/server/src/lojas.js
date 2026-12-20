// Lojas clientes, uso do mês e números para o relatório, num arquivo SQLite (node:sqlite,
// embutido no Node 22: sem banco pago e sem dependência). Em hospedagem, o arquivo precisa
// ficar num disco que sobreviva a reinícios (BANCO=/caminho/do/disco/talyo.db).
//
// Privacidade: aqui só há contadores por loja e por dia (quantas vezes o botão apareceu,
// quantas provas, de qual peça). Nada de foto, IP ou identificação de cliente.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { PLANOS, PRECO_EXTRA, planoValido } from './planos.js';

export const EVENTOS = ['botao', 'abriu', 'provou', 'falhou', 'comprou_apos_prova'];
// Mês e dia no horário de Brasília (UTC-3, sem horário de verão desde 2019): a prova das 22h
// do dia 31 conta no mês certo.
const brasilia = (d) => new Date(d.getTime() - 3 * 3600 * 1000).toISOString();
const mesDe = (d = new Date()) => brasilia(d).slice(0, 7); // AAAA-MM
const diaDe = (d = new Date()) => brasilia(d).slice(0, 10);

export function abrirBanco(arquivo = process.env.BANCO || 'dados/talyo.db') {
  if (arquivo !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(arquivo)), { recursive: true });
  const db = new DatabaseSync(arquivo);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS lojas (
      id TEXT PRIMARY KEY,            -- código público que vai na tag do site (data-loja-id)
      nome TEXT NOT NULL,
      dominios TEXT NOT NULL,         -- domínios do site da loja, separados por vírgula
      plano TEXT NOT NULL,
      extra INTEGER NOT NULL DEFAULT 0,  -- 1 = passa do limite cobrando prova extra
      ativa INTEGER NOT NULL DEFAULT 1,
      criada_em TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS eventos (
      loja TEXT NOT NULL, dia TEXT NOT NULL, tipo TEXT NOT NULL, peca TEXT NOT NULL DEFAULT '',
      qtd INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (loja, dia, tipo, peca)
    );
    -- Registro de cada concordância com o uso da foto (aceite.js). Sem dado da pessoa.
    CREATE TABLE IF NOT EXISTS aceites (
      quando TEXT NOT NULL,   -- data e hora (UTC, ISO)
      canal TEXT NOT NULL,    -- 'demo' ou o código da loja
      versao TEXT NOT NULL,   -- versão do texto aceito (TEXTOS_ACEITE)
      prova TEXT NOT NULL     -- id da prova, o mesmo dos logs
    );
  `);
  return criarLojas(db);
}

function criarLojas(db) {
  const q = {
    loja: db.prepare('SELECT * FROM lojas WHERE id = ?'),
    todas: db.prepare('SELECT * FROM lojas ORDER BY id'),
    inserir: db.prepare('INSERT INTO lojas (id, nome, dominios, plano, extra, ativa, criada_em) VALUES (?, ?, ?, ?, ?, 1, ?)'),
    evento: db.prepare(`INSERT INTO eventos (loja, dia, tipo, peca, qtd) VALUES (?, ?, ?, ?, 1)
                        ON CONFLICT (loja, dia, tipo, peca) DO UPDATE SET qtd = qtd + 1`),
    provasMes: db.prepare("SELECT COALESCE(SUM(qtd), 0) AS n FROM eventos WHERE loja = ? AND tipo = 'provou' AND dia LIKE ?"),
    porTipo: db.prepare('SELECT tipo, SUM(qtd) AS n FROM eventos WHERE loja = ? AND dia LIKE ? GROUP BY tipo'),
    aceite: db.prepare('INSERT INTO aceites (quando, canal, versao, prova) VALUES (?, ?, ?, ?)'),
    aceitesMes: db.prepare('SELECT quando, canal, versao, prova FROM aceites WHERE quando LIKE ? ORDER BY quando'),
    porPeca: db.prepare("SELECT peca, SUM(qtd) AS n FROM eventos WHERE loja = ? AND dia LIKE ? AND tipo = 'provou' GROUP BY peca ORDER BY n DESC LIMIT ?"),
  };
  const ler = (l) => l && { ...l, dominios: l.dominios.split(',').filter(Boolean), extra: !!l.extra, ativa: !!l.ativa };

  return {
    buscar: (id) => ler(q.loja.get(String(id || ''))),
    listar: () => q.todas.all().map(ler),

    criar({ id, nome, dominios, plano, extra = false }) {
      if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(id || '')) throw new Error('código inválido: use letras minúsculas, números e hífen (ex.: minha-loja)');
      if (!planoValido(plano)) throw new Error(`plano inválido: use ${Object.keys(PLANOS).join(', ')}`);
      const lista = normalizarDominios(dominios);
      if (!lista.length) throw new Error('informe ao menos um domínio (ex.: minhaloja.com.br)');
      q.inserir.run(id, String(nome || id), lista.join(','), plano, extra ? 1 : 0, new Date().toISOString());
      return this.buscar(id);
    },

    /** Muda plano, domínios, nome, extra ou ativa. */
    atualizar(id, campos) {
      const atual = q.loja.get(id);
      if (!atual) throw new Error(`loja não encontrada: ${id}`);
      if (campos.plano !== undefined && !planoValido(campos.plano)) throw new Error(`plano inválido: use ${Object.keys(PLANOS).join(', ')}`);
      const novo = {
        nome: campos.nome ?? atual.nome,
        dominios: campos.dominios !== undefined ? normalizarDominios(campos.dominios).join(',') : atual.dominios,
        plano: campos.plano ?? atual.plano,
        extra: campos.extra !== undefined ? (campos.extra ? 1 : 0) : atual.extra,
        ativa: campos.ativa !== undefined ? (campos.ativa ? 1 : 0) : atual.ativa,
      };
      db.prepare('UPDATE lojas SET nome = ?, dominios = ?, plano = ?, extra = ?, ativa = ? WHERE id = ?')
        .run(novo.nome, novo.dominios, novo.plano, novo.extra, novo.ativa, id);
      return this.buscar(id);
    },

    /**
     * Lojas da configuração (variável LOJAS): cria as que faltam e atualiza as que já existem.
     * Em hospedagem sem disco (o banco some quando o servidor reinicia), é daqui que elas voltam.
     */
    sincronizar(lista) {
      for (const l of lista) {
        if (q.loja.get(l.id)) this.atualizar(l.id, { nome: l.nome, dominios: l.dominios, plano: l.plano, extra: l.extra, ativa: l.ativa });
        else {
          this.criar(l);
          if (l.ativa === false) this.atualizar(l.id, { ativa: false });
        }
      }
      return this.listar();
    },

    /**
     * Apaga a loja e os números dela (pedido de apagar dados da Nuvemshop). Os registros de aceite
     * ficam: não têm dado de ninguém e são a prova de que cada foto foi enviada com concordância.
     */
    apagar(id) {
      db.prepare('DELETE FROM eventos WHERE loja = ?').run(id);
      db.prepare('DELETE FROM lojas WHERE id = ?').run(id);
    },

    registrarAceite(canal, versao, prova, quando = new Date()) {
      q.aceite.run(quando.toISOString(), String(canal).slice(0, 40), String(versao).slice(0, 40), String(prova).slice(0, 16));
    },
    /** Aceites de um mês (AAAA-MM, em UTC), para mostrar em caso de questionamento. */
    aceites: (mes = new Date().toISOString().slice(0, 7)) => q.aceitesMes.all(`${mes}%`),

    registrar(loja, tipo, peca = '', quando = new Date()) {
      if (!EVENTOS.includes(tipo)) return;
      q.evento.run(loja, diaDe(quando), tipo, String(peca).slice(0, 120));
    },

    /** Situação do mês: provas feitas, limite do plano e se ainda pode provar. */
    uso(loja, quando = new Date()) {
      const plano = PLANOS[loja.plano];
      const provas = q.provasMes.get(loja.id, `${mesDe(quando)}-%`).n;
      const restantes = Math.max(0, plano.provas - provas);
      return { mes: mesDe(quando), provas, limite: plano.provas, restantes, disponivel: loja.ativa && (restantes > 0 || loja.extra) };
    },

    relatorio(loja, mes = mesDe()) {
      const plano = PLANOS[loja.plano];
      const tipos = Object.fromEntries(EVENTOS.map((t) => [t, 0]));
      for (const { tipo, n } of q.porTipo.all(loja.id, `${mes}-%`)) tipos[tipo] = n;
      const extras = Math.max(0, tipos.provou - plano.provas);
      const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
      return {
        loja: loja.nome, mes, plano: plano.nome, limite: plano.provas,
        ...tipos,
        taxaAbertura: pct(tipos.abriu, tipos.botao),            // % das páginas com botão em que a cliente abriu o provador
        taxaCompraAposProva: pct(tipos.comprou_apos_prova, tipos.provou),
        pecas: q.porPeca.all(loja.id, `${mes}-%`, 10),
        cobranca: { plano: plano.preco, extras, valorExtras: Math.round(extras * PRECO_EXTRA * 100) / 100, total: Math.round((plano.preco + extras * PRECO_EXTRA) * 100) / 100 },
      };
    },
  };
}

// "https://www.Loja.com.br/x, loja.com.br" -> ["www.loja.com.br", "loja.com.br"]
function normalizarDominios(texto) {
  const lista = Array.isArray(texto) ? texto : String(texto || '').split(',');
  return [...new Set(lista.map((d) => d.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/:].*$/, '')).filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)))];
}

/** O pedido veio do site da loja? Aceita o domínio e seus subdomínios (www., loja.). */
/**
 * Lê a variável LOJAS: uma lista JSON, por exemplo
 *   [{"id":"loja-a","nome":"Loja A","dominios":"loja-a.com.br","plano":"essencial"},
 *    {"id":"loja-b","dominios":["lojab.com.br","lojab.lojavirtualnuvem.com.br"],"plano":"profissional","extra":true}]
 * Vazia: lista vazia. Inválida: erro (melhor o servidor não subir do que subir sem as lojas).
 */
export function lerLojasConfig(texto) {
  if (!texto || !String(texto).trim()) return [];
  let lista;
  try { lista = JSON.parse(texto); } catch (e) { throw new Error(`LOJAS não é um JSON válido: ${e.message}`); }
  if (!Array.isArray(lista)) throw new Error('LOJAS precisa ser uma lista: [{"id": ..., "dominios": ..., "plano": ...}]');
  return lista;
}

export function origemDaLoja(loja, origem) {
  let host;
  try { host = new URL(origem).hostname.toLowerCase(); } catch { return false; }
  return loja.dominios.some((d) => host === d || host.endsWith('.' + d));
}
