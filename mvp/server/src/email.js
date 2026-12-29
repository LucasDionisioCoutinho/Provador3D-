// E-mails para o lojista, enviados pela Resend (resend.com, plano grátis): boas-vindas, teste
// grátis acabando, teste acabou e relatório do mês. A rotina (rotinaEmails) roda a cada 15 min e
// nunca manda o mesmo e-mail duas vezes (tabela "emails" em lojas.js).
//
// Configuração: RESEND_API_KEY (chave com "Sending access" do domínio vestiia.com.br).
// Opcionais: EMAIL_DE (padrão "Vestiia <contato@vestiia.com.br>"), EMAILS=off (desliga tudo).
// Sem a chave, nada é enviado e o servidor segue normal.
import { PLANOS } from './planos.js';
import { fimDoTeste } from './lojas.js';

const URL_RESEND = 'https://api.resend.com/emails';
const log = (...a) => console.log(...a);
const site = () => process.env.SITE_URL || 'https://vestiia.com.br';

export class ErroEmail extends Error {
  constructor(status, mensagem) { super(mensagem); this.status = status; }
}

export const emailValido = (e) => typeof e === 'string' && e.length <= 120 && /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[a-z]{2,}$/i.test(e.trim());

/** Cliente da Resend. `http` troca o fetch nos testes. */
export function criarEmail({ chave = process.env.RESEND_API_KEY, de = process.env.EMAIL_DE || 'Vestiia <contato@vestiia.com.br>', http = fetch } = {}) {
  const ativo = !!chave && process.env.EMAILS !== 'off';
  return {
    ativo,
    /** Envia um e-mail. `chaveUnica` evita duplicar se a mesma chamada for repetida. */
    async enviar({ para, assunto, html, texto, chaveUnica }) {
      if (!ativo) throw new ErroEmail(503, 'e-mail não configurado (RESEND_API_KEY)');
      const r = await http(URL_RESEND, {
        method: 'POST',
        headers: { Authorization: `Bearer ${chave}`, 'Content-Type': 'application/json', ...(chaveUnica ? { 'Idempotency-Key': chaveUnica.slice(0, 256) } : {}) },
        body: JSON.stringify({ from: de, to: [para], reply_to: 'contato@vestiia.com.br', subject: assunto, html, text: texto }),
        signal: AbortSignal.timeout(15000),
      });
      const corpo = await r.json().catch(() => ({}));
      if (!r.ok) throw new ErroEmail(r.status, corpo.message || corpo.error || `HTTP ${r.status}`);
      return corpo.id;
    },
  };
}

// ---------- Textos ----------

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const nomeDoMes = (mes) => `${MESES[Number(mes.slice(5, 7)) - 1]} de ${mes.slice(0, 4)}`;
const dataCurta = (iso) => new Date(new Date(iso).getTime() - 3 * 3600e3).toISOString().slice(0, 10).split('-').reverse().slice(0, 2).join('/');
const linkAssinar = (loja) => `${site()}/assinar.html?loja=${encodeURIComponent(loja.id)}`;
const linkInstalar = (loja) => `${site()}/instalar.html?loja=${encodeURIComponent(loja.id)}`;
// Lojas da Nuvemshop (ns-123) recebem o botão pelo app; as outras colam o código no site.
const pelaNuvemshop = (loja) => /^ns-\d+$/.test(loja.id);

// Moldura comum: texto simples, cores da marca, um botão. Funciona nos leitores de e-mail comuns.
function moldura({ titulo, paragrafos, botao, depois = '', textoDepois = '' }) {
  const html = `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#f5f5f7;font-family:Arial,Helvetica,sans-serif;color:#0b0b0f">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f7;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden">
<tr><td style="background:#0b0b0f;padding:20px 28px;color:#ffffff;font-size:20px;font-weight:bold;letter-spacing:.5px">Vestiia<span style="color:#7a00ff">.</span></td></tr>
<tr><td style="padding:28px">
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3">${titulo}</h1>
${paragrafos.map((p) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.6">${p}</p>`).join('\n')}
${botao ? `<p style="margin:24px 0"><a href="${esc(botao.url)}" style="display:inline-block;background:#7a00ff;color:#ffffff;text-decoration:none;font-weight:bold;padding:14px 24px;border-radius:10px">${esc(botao.texto)}</a></p>` : ''}
${depois}
</td></tr>
<tr><td style="padding:18px 28px;border-top:1px solid #eee;font-size:12px;line-height:1.5;color:#666">Vestiia · Vista antes de comprar.<br>Dúvidas? É só responder este e-mail ou chamar no WhatsApp (11) 91677-6355.</td></tr>
</table></td></tr></table></body></html>`;
  const texto = [titulo, '', ...paragrafos.map((p) => p.replace(/<[^>]+>/g, '')), botao ? `\n${botao.texto}: ${botao.url}` : '', textoDepois,
    '', 'Vestiia · Vista antes de comprar. Dúvidas? Responda este e-mail ou chame no WhatsApp (11) 91677-6355.'].join('\n');
  return { html, texto };
}

/** Link para confirmar o e-mail do cadastro feito no site (cadastro.js). */
export function emailConfirmarCadastro({ nome, link }) {
  return {
    assunto: 'Confirme seu e-mail para começar o teste grátis',
    ...moldura({
      titulo: 'Falta só confirmar o seu e-mail',
      paragrafos: [
        `Recebemos o cadastro da <b>${esc(nome)}</b> na Vestiia. Clique no botão abaixo para confirmar o e-mail e ver o código do provador para colar no seu site.`,
        'O teste grátis (7 dias ou 30 provas, o que acabar primeiro) começa quando você confirmar. O link vale por 48 horas.',
        '<span style="color:#666;font-size:13px">Não foi você? É só ignorar este e-mail: nada é criado sem a confirmação.</span>',
      ],
      botao: { texto: 'Confirmar e-mail', url: link },
      textoDepois: '',
    }),
  };
}

export function emailBoasVindas(loja) {
  const { provas } = PLANOS.teste;
  const teste = loja.plano === 'teste';
  if (!pelaNuvemshop(loja)) {
    return {
      assunto: teste ? 'Seu teste grátis da Vestiia começou' : 'Sua conta na Vestiia está pronta',
      ...moldura({
        titulo: `Bem-vinda à Vestiia, ${esc(loja.nome)}!`,
        paragrafos: [
          'Falta um passo para o botão <b>"Provar em mim"</b> aparecer nas páginas de roupa da sua loja: colar o código do provador no seu site. Leva 2 minutos e o passo a passo está no botão abaixo.',
          ...(teste ? [`O seu teste grátis vai até <b>${dataCurta(fimDoTeste(loja))}</b>, com até <b>${provas} provas</b>. Não precisa cadastrar cartão.`] : []),
          'Se preferir, a gente instala para você: é só responder este e-mail ou chamar no WhatsApp.',
        ],
        botao: { texto: 'Ver como instalar', url: linkInstalar(loja) },
        depois: teste ? `<p style="margin:0;font-size:14px;line-height:1.6">Gostou? <a href="${esc(linkAssinar(loja))}" style="color:#7a00ff">Assine quando quiser</a>, por Pix ou cartão, sem fidelidade.</p>` : '',
        textoDepois: teste ? `Assinar: ${linkAssinar(loja)}` : '',
      }),
    };
  }
  return {
    assunto: 'Seu provador virtual já está no ar',
    ...moldura({
      titulo: `Bem-vinda à Vestiia, ${esc(loja.nome)}!`,
      paragrafos: [
        'O botão <b>"Provar em mim"</b> já aparece nas páginas de roupa da sua loja. A sua cliente envia uma foto e vê a peça vestida nela em cerca de 15 segundos.',
        ...(teste ? [
          `Você tem <b>7 dias grátis, com até ${provas} provas</b>, para ver o resultado. Não precisa cadastrar cartão.`,
          'Gostou? Assine quando quiser, por Pix ou cartão, sem fidelidade. Assim o botão continua no ar depois do teste.',
        ] : []),
      ],
      botao: teste ? { texto: 'Ver planos e assinar', url: linkAssinar(loja) } : null,
    }),
  };
}

export function emailTesteAcabando(loja, uso) {
  const porProvas = uso.restantes <= 5;
  return {
    assunto: 'Seu teste grátis da Vestiia está acabando',
    ...moldura({
      titulo: 'Seu teste grátis está quase no fim',
      paragrafos: [
        porProvas
          ? `As clientes da <b>${esc(loja.nome)}</b> já fizeram <b>${uso.provas} das ${uso.limite} provas</b> do teste. Restam ${uso.restantes}.`
          : `O teste grátis da <b>${esc(loja.nome)}</b> acaba em <b>${dataCurta(uso.fimTeste)}</b>. Até agora foram <b>${uso.provas} provas</b>.`,
        'Quando o teste acaba, o botão "Provar em mim" sai do site até a loja assinar. Para as suas clientes não ficarem sem ele, assine um plano. Leva 2 minutos, por Pix ou cartão.',
      ],
      botao: { texto: 'Assinar agora', url: linkAssinar(loja) },
    }),
  };
}

export function emailTesteAcabou(loja, uso) {
  return {
    assunto: 'O teste grátis acabou: o provador saiu do seu site',
    ...moldura({
      titulo: 'Seu teste grátis acabou',
      paragrafos: [
        `No teste, as clientes da <b>${esc(loja.nome)}</b> fizeram <b>${uso.provas} provas</b>. Agora o botão "Provar em mim" saiu do site.`,
        'Para ele voltar, é só assinar um plano. Assim que o pagamento é confirmado, o botão volta sozinho, sem instalar nada de novo.',
      ],
      botao: { texto: 'Assinar e voltar o provador', url: linkAssinar(loja) },
    }),
  };
}

const num = (x) => Number(x || 0).toLocaleString('pt-BR');

export function emailRelatorio(loja, rel) {
  const linha = (rotulo, valor) => `<tr><td style="padding:8px 0;border-bottom:1px solid #eee;font-size:14px">${rotulo}</td><td align="right" style="padding:8px 0;border-bottom:1px solid #eee;font-size:16px;font-weight:bold">${valor}</td></tr>`;
  const tabela = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 18px">
${linha('Vezes que o botão apareceu', num(rel.botao))}
${linha('Vezes que abriram o provador', `${num(rel.abriu)}${rel.taxaAbertura ? ` <span style="font-weight:normal;color:#666;font-size:13px">(${String(rel.taxaAbertura).replace('.', ',')}%)</span>` : ''}`)}
${linha('Provas feitas', num(rel.provou))}
${linha('Compras depois da prova', `${num(rel.comprou_apos_prova)}${rel.taxaCompraAposProva ? ` <span style="font-weight:normal;color:#666;font-size:13px">(${String(rel.taxaCompraAposProva).replace('.', ',')}% das provas)</span>` : ''}`)}
</table>`;
  const pecas = rel.pecas.filter((p) => p.peca).slice(0, 5);
  const listaPecas = pecas.length
    ? `<p style="margin:0 0 6px;font-size:15px;font-weight:bold">Peças mais provadas</p><ol style="margin:0 0 18px;padding-left:20px;font-size:14px;line-height:1.7">${pecas.map((p) => `<li>${esc(p.peca)} (${p.n})</li>`).join('')}</ol>`
    : '';
  const { html, texto } = moldura({
    titulo: `Relatório de ${nomeDoMes(rel.mes)}`,
    paragrafos: [`Veja como o provador virtual foi usado na <b>${esc(loja.nome)}</b> no mês passado.`],
    depois: tabela + listaPecas + (loja.plano === 'teste' ? '' : `<p style="margin:0;font-size:13px;color:#666">Plano ${esc(rel.plano)}: ${rel.provou} de ${rel.limite} provas no mês.</p>`),
    textoDepois: [`Botão apareceu: ${rel.botao}`, `Abriram o provador: ${rel.abriu}`, `Provas: ${rel.provou}`, `Compras depois da prova: ${rel.comprou_apos_prova}`,
      ...pecas.map((p, i) => `${i + 1}. ${p.peca} (${p.n})`)].join('\n'),
  });
  return { assunto: `Vestiia: o provador na ${loja.nome} em ${nomeDoMes(rel.mes)}`, html, texto };
}

// ---------- Rotina ----------

const DIA = 24 * 3600e3;
const mesAnterior = (agora) => {
  const b = new Date(agora.getTime() - 3 * 3600e3); // Brasília
  const d = new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth() - 1, 1));
  return d.toISOString().slice(0, 7);
};
const diaDoMes = (agora) => new Date(agora.getTime() - 3 * 3600e3).getUTCDate();

/**
 * Manda o que estiver pendente para cada loja ativa com e-mail de contato. Devolve a lista do que
 * foi enviado. Uma falha num e-mail não para os outros; erro definitivo (endereço inválido) é
 * marcado para não tentar de novo a cada 15 min.
 */
export async function rotinaEmails({ lojas, email, agora = new Date() }) {
  if (!email.ativo) return [];
  const enviados = [];
  const mandar = async (loja, para, tipo, chave, montar) => {
    if (lojas.emailEnviado(loja.id, tipo, chave)) return;
    const m = montar();
    try {
      await email.enviar({ para, assunto: m.assunto, html: m.html, texto: m.texto, chaveUnica: `${loja.id}:${tipo}:${chave}` });
      lojas.registrarEmail(loja.id, tipo, chave, agora);
      enviados.push({ loja: loja.id, tipo, chave });
      log(`[email] ${tipo}${chave ? ` ${chave}` : ''} enviado para ${loja.id}`);
    } catch (e) {
      log(`[email] ${tipo} para ${loja.id} falhou: ${e.message}`);
      if (e instanceof ErroEmail && e.status >= 400 && e.status < 500 && e.status !== 429) lojas.registrarEmail(loja.id, tipo, chave, agora, 'erro');
    }
  };

  for (const loja of lojas.listar()) {
    if (!loja.ativa) continue;
    const para = lojas.contato(loja.id)?.email;
    if (!para) continue;

    // Boas-vindas: só para loja nova (não manda para quem já estava cadastrado antes do e-mail existir).
    if (agora - new Date(loja.criada_em) < 3 * DIA) await mandar(loja, para, 'boas_vindas', '', () => emailBoasVindas(loja));

    if (loja.plano === 'teste') {
      const uso = lojas.uso(loja, agora);
      const fim = new Date(uso.fimTeste || fimDoTeste(loja));
      if (!uso.disponivel) {
        await mandar(loja, para, 'teste_acabou', '', () => emailTesteAcabou(loja, uso));
      } else if (fim - agora < 1.5 * DIA || uso.restantes <= 5) {
        await mandar(loja, para, 'teste_acabando', '', () => emailTesteAcabando(loja, uso));
      }
    }

    // Relatório do mês anterior, do dia 1 ao 5, para loja que teve o botão no ar.
    if (diaDoMes(agora) <= 5) {
      const mes = mesAnterior(agora);
      if (!lojas.emailEnviado(loja.id, 'relatorio', mes)) {
        const rel = lojas.relatorio(loja, mes);
        if (rel.botao > 0) await mandar(loja, para, 'relatorio', mes, () => emailRelatorio(loja, rel));
      }
    }
  }
  return enviados;
}
