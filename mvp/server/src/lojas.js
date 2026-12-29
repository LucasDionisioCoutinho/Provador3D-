// Lojas clientes, uso do mês e números para o relatório, num arquivo SQLite (node:sqlite,
// embutido no Node 22: sem banco pago e sem dependência). Em hospedagem sem disco que sobreviva
// a reinícios (Render grátis), cada gravação também vai para o Turso (espelho.js) e o servidor
// baixa tudo de lá ao subir (carregar).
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

// As tabelas (as mesmas no arquivo local e no Turso).
const ESQUEMA = [`
    CREATE TABLE IF NOT EXISTS lojas (
      id TEXT PRIMARY KEY,            -- código público que vai na tag do site (data-loja-id)
      nome TEXT NOT NULL,
      dominios TEXT NOT NULL,         -- domínios do site da loja, separados por vírgula
      plano TEXT NOT NULL,
      extra INTEGER NOT NULL DEFAULT 0,  -- 1 = passa do limite cobrando prova extra
      ativa INTEGER NOT NULL DEFAULT 1,
      criada_em TEXT NOT NULL
    )`, `
    CREATE TABLE IF NOT EXISTS eventos (
      loja TEXT NOT NULL, dia TEXT NOT NULL, tipo TEXT NOT NULL, peca TEXT NOT NULL DEFAULT '',
      qtd INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (loja, dia, tipo, peca)
    )`, `
    -- Registro de cada concordância com o uso da foto (aceite.js). Sem dado da pessoa.
    CREATE TABLE IF NOT EXISTS aceites (
      quando TEXT NOT NULL,   -- data e hora (UTC, ISO)
      canal TEXT NOT NULL,    -- 'demo' ou o código da loja
      versao TEXT NOT NULL,   -- versão do texto aceito (TEXTOS_ACEITE)
      prova TEXT NOT NULL     -- id da prova, o mesmo dos logs
    )`, `
    -- Assinatura paga pelo Asaas (asaas.js). Só os códigos do Asaas: nome, CPF/CNPJ, e-mail e
    -- dados de pagamento da loja ficam no Asaas, não aqui.
    CREATE TABLE IF NOT EXISTS assinaturas (
      loja TEXT PRIMARY KEY,
      cliente TEXT NOT NULL,          -- cus_... no Asaas
      assinatura TEXT NOT NULL,       -- sub_... no Asaas
      plano TEXT NOT NULL,            -- plano assinado (vira o plano da loja quando o pagamento cai)
      forma TEXT NOT NULL,            -- 'pix' ou 'cartao'
      situacao TEXT NOT NULL,         -- aguardando, em_dia, atrasada, cancelada
      pago_ate TEXT NOT NULL DEFAULT '',  -- AAAA-MM-DD: até quando o que foi pago cobre
      criada_em TEXT NOT NULL
    )`, `
    -- Provas extras já cobradas (uma cobrança por loja e por mês).
    CREATE TABLE IF NOT EXISTS extras_cobrados (
      loja TEXT NOT NULL, mes TEXT NOT NULL, pagamento TEXT NOT NULL, valor REAL NOT NULL,
      PRIMARY KEY (loja, mes)
    )`, `
    -- Ajustes para lojas fora da Nuvemshop cujo site a leitura automática não entende (JSON):
    -- seletores CSS de foto, nome, "Comprar" e lugar do botão, e domínios extras de imagem.
    CREATE TABLE IF NOT EXISTS ajustes (
      loja TEXT PRIMARY KEY,
      dados TEXT NOT NULL
    )`, `
    -- E-mail de contato do lojista (da conta na Nuvemshop, da assinatura ou do cadastro), só
    -- para os avisos do teste, a cobrança e o relatório do mês (email.js).
    CREATE TABLE IF NOT EXISTS contatos (
      loja TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      origem TEXT NOT NULL,           -- nuvemshop, assinatura ou cadastro
      atualizado_em TEXT NOT NULL
    )`, `
    -- E-mails já enviados (cada um uma vez só). chave: '' ou o mês do relatório.
    CREATE TABLE IF NOT EXISTS emails (
      loja TEXT NOT NULL, tipo TEXT NOT NULL, chave TEXT NOT NULL,
      quando TEXT NOT NULL, situacao TEXT NOT NULL DEFAULT 'enviado',
      PRIMARY KEY (loja, tipo, chave)
    )`, `
    -- Cadastro pelo site (cadastro.js): a loja informa nome, site e e-mail e confirma o e-mail
    -- pelo link. Só o resumo (SHA-256) do código do link fica aqui, nunca o código.
    CREATE TABLE IF NOT EXISTS cadastros (
      token TEXT PRIMARY KEY,         -- SHA-256 do código do link de confirmação
      nome TEXT NOT NULL,
      dominio TEXT NOT NULL,
      email TEXT NOT NULL,
      criado_em TEXT NOT NULL,
      loja TEXT NOT NULL DEFAULT '',          -- código da loja criada ao confirmar
      confirmado_em TEXT NOT NULL DEFAULT '',
      visto_em TEXT NOT NULL DEFAULT ''       -- primeira vez que o código apareceu no site da loja
    )`];
const TABELAS = {
  lojas: ['id', 'nome', 'dominios', 'plano', 'extra', 'ativa', 'criada_em'], eventos: ['loja', 'dia', 'tipo', 'peca', 'qtd'], aceites: ['quando', 'canal', 'versao', 'prova'],
  assinaturas: ['loja', 'cliente', 'assinatura', 'plano', 'forma', 'situacao', 'pago_ate', 'criada_em'], extras_cobrados: ['loja', 'mes', 'pagamento', 'valor'],
  ajustes: ['loja', 'dados'],
  contatos: ['loja', 'email', 'origem', 'atualizado_em'], emails: ['loja', 'tipo', 'chave', 'quando', 'situacao'],
  cadastros: ['token', 'nome', 'dominio', 'email', 'criado_em', 'loja', 'confirmado_em', 'visto_em'],
};
// Dias depois do fim do período pago em que o botão ainda fica no ar (tempo para o Pix cair).
export const CARENCIA_DIAS = Number(process.env.CARENCIA_DIAS || 5);
// Teste grátis: acaba em TESTE_DIAS dias a contar da instalação ou nas provas do plano 'teste'
// (contadas no total, não por mês), o que vier primeiro. Reinstalar não reinicia o teste.
export const TESTE_DIAS = Number(process.env.TESTE_DIAS || 7);

/** Até quando vai o teste grátis da loja (data e hora, ISO). */
export function fimDoTeste(loja) {
  const fim = new Date(loja.criada_em);
  fim.setUTCDate(fim.getUTCDate() + TESTE_DIAS);
  return fim.toISOString();
}

/**
 * @param {string} [arquivo] caminho do SQLite local (':memory:' nos testes)
 * @param {ReturnType<import('./espelho.js').criarEspelho>} [espelho] cópia no Turso
 */
export function abrirBanco(arquivo = process.env.BANCO || 'dados/talyo.db', espelho = null) {
  if (arquivo !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(arquivo)), { recursive: true });
  const db = new DatabaseSync(arquivo);
  db.exec('PRAGMA journal_mode = WAL;');
  for (const sql of ESQUEMA) db.exec(sql);
  return criarLojas(db, espelho);
}

function criarLojas(db, espelho) {
  const q = {
    loja: db.prepare('SELECT * FROM lojas WHERE id = ?'),
    todas: db.prepare('SELECT * FROM lojas ORDER BY id'),
    inserir: db.prepare('INSERT INTO lojas (id, nome, dominios, plano, extra, ativa, criada_em) VALUES (?, ?, ?, ?, ?, 1, ?)'),
    evento: db.prepare(`INSERT INTO eventos (loja, dia, tipo, peca, qtd) VALUES (?, ?, ?, ?, 1)
                        ON CONFLICT (loja, dia, tipo, peca) DO UPDATE SET qtd = qtd + 1`),
    provasTotal: db.prepare("SELECT COALESCE(SUM(qtd), 0) AS n FROM eventos WHERE loja = ? AND tipo = 'provou'"),
    provasMes: db.prepare("SELECT COALESCE(SUM(qtd), 0) AS n FROM eventos WHERE loja = ? AND tipo = 'provou' AND dia LIKE ?"),
    porTipo: db.prepare('SELECT tipo, SUM(qtd) AS n FROM eventos WHERE loja = ? AND dia LIKE ? GROUP BY tipo'),
    aceite: db.prepare('INSERT INTO aceites (quando, canal, versao, prova) VALUES (?, ?, ?, ?)'),
    aceitesMes: db.prepare('SELECT quando, canal, versao, prova FROM aceites WHERE quando LIKE ? ORDER BY quando'),
    mudar: db.prepare('UPDATE lojas SET nome = ?, dominios = ?, plano = ?, extra = ?, ativa = ? WHERE id = ?'),
    apagarEventos: db.prepare('DELETE FROM eventos WHERE loja = ?'),
    apagarLoja: db.prepare('DELETE FROM lojas WHERE id = ?'),
    assinatura: db.prepare('SELECT * FROM assinaturas WHERE loja = ?'),
    assinaturaPorId: db.prepare('SELECT * FROM assinaturas WHERE assinatura = ?'),
    assinaturas: db.prepare('SELECT * FROM assinaturas ORDER BY loja'),
    salvarAssinatura: db.prepare(`INSERT INTO assinaturas (loja, cliente, assinatura, plano, forma, situacao, pago_ate, criada_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT (loja) DO UPDATE SET cliente = excluded.cliente, assinatura = excluded.assinatura, plano = excluded.plano,
                        forma = excluded.forma, situacao = excluded.situacao, pago_ate = excluded.pago_ate, criada_em = excluded.criada_em`),
    apagarAssinatura: db.prepare('DELETE FROM assinaturas WHERE loja = ?'),
    extra: db.prepare('SELECT * FROM extras_cobrados WHERE loja = ? AND mes = ?'),
    registrarExtra: db.prepare('INSERT OR IGNORE INTO extras_cobrados (loja, mes, pagamento, valor) VALUES (?, ?, ?, ?)'),
    ajustes: db.prepare('SELECT dados FROM ajustes WHERE loja = ?'),
    salvarAjustes: db.prepare('INSERT INTO ajustes (loja, dados) VALUES (?, ?) ON CONFLICT (loja) DO UPDATE SET dados = excluded.dados'),
    apagarAjustes: db.prepare('DELETE FROM ajustes WHERE loja = ?'),
    contato: db.prepare('SELECT * FROM contatos WHERE loja = ?'),
    salvarContato: db.prepare('INSERT INTO contatos (loja, email, origem, atualizado_em) VALUES (?, ?, ?, ?) ON CONFLICT (loja) DO UPDATE SET email = excluded.email, origem = excluded.origem, atualizado_em = excluded.atualizado_em'),
    apagarContato: db.prepare('DELETE FROM contatos WHERE loja = ?'),
    emailEnviado: db.prepare('SELECT * FROM emails WHERE loja = ? AND tipo = ? AND chave = ?'),
    registrarEmail: db.prepare('INSERT OR IGNORE INTO emails (loja, tipo, chave, quando, situacao) VALUES (?, ?, ?, ?, ?)'),
    apagarEmails: db.prepare('DELETE FROM emails WHERE loja = ?'),
    contatoPorEmail: db.prepare('SELECT loja FROM contatos WHERE email = ? LIMIT 1'),
    cadastro: db.prepare('SELECT * FROM cadastros WHERE token = ?'),
    cadastroDaLoja: db.prepare("SELECT * FROM cadastros WHERE loja = ? AND loja <> ''"),
    cadastroConfirmadoPorEmail: db.prepare("SELECT loja FROM cadastros WHERE email = ? AND loja <> '' LIMIT 1"),
    apagarPendentes: db.prepare("DELETE FROM cadastros WHERE loja = '' AND (email = ? OR dominio = ? OR criado_em < ?)"),
    pendenteRecente: db.prepare("SELECT criado_em FROM cadastros WHERE loja = '' AND email = ? AND dominio = ? ORDER BY criado_em DESC LIMIT 1"),
    inserirCadastro: db.prepare('INSERT INTO cadastros (token, nome, dominio, email, criado_em) VALUES (?, ?, ?, ?, ?)'),
    confirmarCadastro: db.prepare("UPDATE cadastros SET loja = ?, confirmado_em = ? WHERE token = ? AND loja = ''"),
    marcarVisto: db.prepare("UPDATE cadastros SET visto_em = ? WHERE loja = ? AND visto_em = ''"),
    apagarCadastros: db.prepare('DELETE FROM cadastros WHERE loja = ?'),
    porPeca: db.prepare("SELECT peca, SUM(qtd) AS n FROM eventos WHERE loja = ? AND dia LIKE ? AND tipo = 'provou' GROUP BY peca ORDER BY n DESC LIMIT ?"),
  };
  // Grava no arquivo local e manda a mesma gravação para o Turso (se houver).
  const gravar = (stmt, args) => { stmt.run(...args); espelho?.gravar(stmt.sourceSQL, args); };
  const ler = (l) => l && { ...l, dominios: l.dominios.split(',').filter(Boolean), extra: !!l.extra, ativa: !!l.ativa };

  return {
    /**
     * Baixa do Turso tudo o que já foi gravado (ao subir o servidor). O Turso é a fonte da
     * verdade: as tabelas locais são substituídas pelo conteúdo de lá.
     */
    async carregar() {
      if (!espelho) return { lojas: q.todas.all().length };
      await espelho.consultar(ESQUEMA.map((sql) => ({ sql })));
      const nomes = Object.keys(TABELAS);
      const resultados = await espelho.consultar(nomes.map((t) => ({ sql: `SELECT ${TABELAS[t].join(', ')} FROM ${t}` })));
      db.exec('BEGIN');
      try {
        nomes.forEach((t, i) => {
          db.exec(`DELETE FROM ${t}`);
          const ins = db.prepare(`INSERT INTO ${t} (${TABELAS[t].join(', ')}) VALUES (${TABELAS[t].map(() => '?').join(', ')})`);
          for (const linha of resultados[i]) ins.run(...TABELAS[t].map((c) => linha[c]));
        });
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
      return Object.fromEntries(nomes.map((t, i) => [t, resultados[i].length]));
    },
    /** Espera as gravações pendentes chegarem ao Turso (scripts, antes de sair). */
    esvaziar: () => espelho?.esvaziar(),

    buscar: (id) => ler(q.loja.get(String(id || ''))),
    listar: () => q.todas.all().map(ler),

    criar({ id, nome, dominios, plano, extra = false }) {
      if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(id || '')) throw new Error('código inválido: use letras minúsculas, números e hífen (ex.: minha-loja)');
      if (!planoValido(plano)) throw new Error(`plano inválido: use ${Object.keys(PLANOS).join(', ')}`);
      const lista = normalizarDominios(dominios);
      if (!lista.length) throw new Error('informe ao menos um domínio (ex.: minhaloja.com.br)');
      gravar(q.inserir, [id, String(nome || id), lista.join(','), plano, extra ? 1 : 0, new Date().toISOString()]);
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
      gravar(q.mudar, [novo.nome, novo.dominios, novo.plano, novo.extra, novo.ativa, id]);
      return this.buscar(id);
    },

    /**
     * Lojas da configuração (variável LOJAS): cria as que faltam e atualiza as que já existem.
     * Em hospedagem sem disco (o banco some quando o servidor reinicia), é daqui que elas voltam.
     */
    sincronizar(lista) {
      for (const l of lista) {
        // Loja com assinatura paga (Asaas) em dia ou em atraso: o plano é o que ela assinou, não o da lista.
        const assinou = ['em_dia', 'atrasada'].includes(q.assinatura.get(l.id)?.situacao);
        if (q.loja.get(l.id)) this.atualizar(l.id, { nome: l.nome, dominios: l.dominios, plano: assinou ? undefined : l.plano, extra: l.extra, ativa: l.ativa });
        else {
          this.criar(l);
          if (l.ativa === false) this.atualizar(l.id, { ativa: false });
        }
        if (l.ajustes !== undefined) this.salvarAjustes(l.id, l.ajustes || {});
        if (l.email) this.salvarContato(l.id, l.email, 'cadastro');
      }
      return this.listar();
    },

    /**
     * Apaga a loja e os números dela (pedido de apagar dados da Nuvemshop). Os registros de aceite
     * ficam: não têm dado de ninguém e são a prova de que cada foto foi enviada com concordância.
     */
    apagar(id) {
      gravar(q.apagarCadastros, [id]);
      gravar(q.apagarEmails, [id]);
      gravar(q.apagarContato, [id]);
      gravar(q.apagarAjustes, [id]);
      gravar(q.apagarAssinatura, [id]);
      gravar(q.apagarEventos, [id]);
      gravar(q.apagarLoja, [id]);
    },

    /** Ajustes da loja (objeto; vazio se não tiver). */
    ajustes(id) {
      const linha = q.ajustes.get(String(id || ''));
      try { return linha ? JSON.parse(linha.dados) : {}; } catch { return {}; }
    },
    /** Grava os ajustes (validados). Objeto vazio apaga. */
    salvarAjustes(id, dados) {
      if (!q.loja.get(id)) throw new Error(`loja não encontrada: ${id}`);
      const limpos = validarAjustes(dados);
      if (!Object.keys(limpos).length) gravar(q.apagarAjustes, [id]);
      else gravar(q.salvarAjustes, [id, JSON.stringify(limpos)]);
      return limpos;
    },

    contato: (id) => q.contato.get(String(id || '')) || null,
    /** Guarda o e-mail de contato da loja (ignora endereço inválido). */
    salvarContato(id, email, origem) {
      const e = String(email || '').trim().toLowerCase();
      if (!q.loja.get(id) || !/^[^\s@<>"',;]+@[^\s@<>"',;]+\.[a-z]{2,}$/.test(e) || e.length > 120) return null;
      const atual = q.contato.get(id);
      // Prioridade: o informado na assinatura > o do cadastro (LOJAS) > o da conta na Nuvemshop.
      const peso = { nuvemshop: 1, cadastro: 2, assinatura: 3 };
      if (atual && (peso[atual.origem] || 0) > (peso[origem] || 0)) return atual;
      gravar(q.salvarContato, [id, e, origem, new Date().toISOString()]);
      return q.contato.get(id);
    },
    /** O e-mail já é contato de alguma loja (ou já confirmou um cadastro)? */
    emailEmUso: (email) => !!(q.contatoPorEmail.get(String(email || '').toLowerCase()) || q.cadastroConfirmadoPorEmail.get(String(email || '').toLowerCase())),

    // ---------- Cadastro pelo site (cadastro.js) ----------
    /** Guarda um cadastro esperando a confirmação do e-mail (troca o anterior do mesmo e-mail ou site). */
    salvarCadastro({ token, nome, dominio, email }, quando = new Date()) {
      const velho = new Date(quando.getTime() - 7 * 24 * 3600e3).toISOString(); // limpa pendentes antigos
      gravar(q.apagarPendentes, [email, dominio, velho]);
      gravar(q.inserirCadastro, [token, nome, dominio, email, quando.toISOString()]);
    },
    /** Quando foi o último pedido ainda pendente deste e-mail para este site (ou null). */
    pendenteRecente: (email, dominio) => q.pendenteRecente.get(email, dominio)?.criado_em || null,
    cadastro: (token) => q.cadastro.get(String(token || '')) || null,
    cadastroDaLoja: (loja) => q.cadastroDaLoja.get(String(loja || '')) || null,
    confirmarCadastro(token, loja, quando = new Date()) { gravar(q.confirmarCadastro, [loja, quando.toISOString(), token]); },
    /** O código da loja apareceu no site dela (a 1ª vez fica registrada; as outras não gravam nada). */
    marcarVisto(loja, quando = new Date()) {
      const c = q.cadastroDaLoja.get(loja);
      if (c && !c.visto_em) gravar(q.marcarVisto, [quando.toISOString(), loja]);
    },

    emailEnviado: (loja, tipo, chave = '') => !!q.emailEnviado.get(loja, tipo, chave),
    registrarEmail: (loja, tipo, chave = '', quando = new Date(), situacao = 'enviado') => gravar(q.registrarEmail, [loja, tipo, chave, quando.toISOString(), situacao]),

    registrarAceite(canal, versao, prova, quando = new Date()) {
      gravar(q.aceite, [quando.toISOString(), String(canal).slice(0, 40), String(versao).slice(0, 40), String(prova).slice(0, 16)]);
    },
    /** Aceites de um mês (AAAA-MM, em UTC), para mostrar em caso de questionamento. */
    aceites: (mes = new Date().toISOString().slice(0, 7)) => q.aceitesMes.all(`${mes}%`),

    registrar(loja, tipo, peca = '', quando = new Date()) {
      if (!EVENTOS.includes(tipo)) return;
      gravar(q.evento, [loja, diaDe(quando), tipo, String(peca).slice(0, 120)]);
    },

    /**
     * Situação do mês: provas feitas, limite do plano e se ainda pode provar. Loja que assina pelo
     * Asaas sai do ar quando o período pago acaba há mais de CARENCIA_DIAS (pagamento em atraso
     * ou assinatura cancelada). Lojas sem assinatura (teste grátis, piloto, combinadas à parte)
     * não passam por essa conta.
     */
    uso(loja, quando = new Date()) {
      const plano = PLANOS[loja.plano];
      if (loja.plano === 'teste') {
        const provas = q.provasTotal.get(loja.id).n;
        const fim = fimDoTeste(loja);
        const restantes = quando > new Date(fim) ? 0 : Math.max(0, plano.provas - provas);
        // Sem prova extra no teste: acabou, o botão sai até a loja assinar.
        return { mes: mesDe(quando), provas, limite: plano.provas, restantes, pagamentoEmDia: true, fimTeste: fim, disponivel: loja.ativa && restantes > 0 };
      }
      const provas = q.provasMes.get(loja.id, `${mesDe(quando)}-%`).n;
      const restantes = Math.max(0, plano.provas - provas);
      const pagamentoEmDia = pagoEmDia(q.assinatura.get(loja.id), quando);
      return { mes: mesDe(quando), provas, limite: plano.provas, restantes, pagamentoEmDia, disponivel: loja.ativa && pagamentoEmDia && (restantes > 0 || loja.extra) };
    },

    assinatura: (lojaId) => q.assinatura.get(String(lojaId)) || null,
    assinaturaPorId: (id) => q.assinaturaPorId.get(String(id)) || null,
    assinaturas: () => q.assinaturas.all(),
    salvarAssinatura(a) {
      gravar(q.salvarAssinatura, [a.loja, a.cliente, a.assinatura, a.plano, a.forma, a.situacao, a.pago_ate || '', a.criada_em || new Date().toISOString()]);
      return q.assinatura.get(a.loja);
    },
    extraCobrado: (lojaId, mes) => q.extra.get(lojaId, mes) || null,
    registrarExtra: (lojaId, mes, pagamento, valor) => gravar(q.registrarExtra, [lojaId, mes, pagamento, valor]),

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

/**
 * A loja está com o pagamento em dia? Sem assinatura, ou com a primeira cobrança ainda em aberto
 * (pago_ate vazio: segue no plano que já tinha), sim. Com período pago, até pago_ate + carência.
 */
export function pagoEmDia(assinatura, quando = new Date()) {
  if (!assinatura || !assinatura.pago_ate) return true;
  const limite = new Date(`${assinatura.pago_ate}T23:59:59-03:00`);
  limite.setUTCDate(limite.getUTCDate() + CARENCIA_DIAS);
  return quando <= limite;
}

// "https://www.Loja.com.br/x, loja.com.br" -> ["www.loja.com.br", "loja.com.br"]
export function normalizarDominios(texto) {
  const lista = Array.isArray(texto) ? texto : String(texto || '').split(',');
  return [...new Set(lista.map((d) => d.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/:].*$/, '')).filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)))];
}

// Ajustes aceitos. Seletores CSS vão para o widget (são públicos, como o resto da página);
// "imagens": domínios extras de onde a foto da peça pode ser baixada (CDN próprio da loja).
const SELETORES = ['produto', 'foto', 'nome', 'comprar', 'lugar', 'tamanho', 'areaProduto'];
export function validarAjustes(dados) {
  if (!dados || typeof dados !== 'object' || Array.isArray(dados)) throw new Error('ajustes precisa ser um objeto: {"foto": ".produto img", ...}');
  const limpos = {};
  for (const [k, v] of Object.entries(dados)) {
    if (SELETORES.includes(k)) {
      if (typeof v !== 'string' || !v.trim() || v.length > 300) throw new Error(`ajustes.${k}: um seletor CSS de até 300 caracteres`);
      limpos[k] = v.trim();
    } else if (k === 'tipo') {
      if (!['upper', 'lower', 'overall'].includes(v)) throw new Error('ajustes.tipo: upper, lower ou overall');
      limpos.tipo = v;
    } else if (k === 'imagens') {
      const lista = normalizarDominios(v);
      if (lista.length) limpos.imagens = lista;
    } else throw new Error(`ajustes: campo desconhecido "${k}" (use ${[...SELETORES, 'tipo', 'imagens'].join(', ')})`);
  }
  return limpos;
}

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
