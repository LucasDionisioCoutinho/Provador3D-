// Página "Instalar": mostra o código do provador da loja (?loja=código), o passo a passo por
// plataforma e, perguntando à API de tempos em tempos, se o código já apareceu no site.
import '@fontsource/figtree/latin-400.css';
import '@fontsource/figtree/latin-500.css';
import '@fontsource/figtree/latin-600.css';
import '@fontsource/sora/latin-600.css';
import '@fontsource/sora/latin-700.css';
import './estilo.css';
import './fundo.css';
import './privacidade.css';
import './assinar.css';
import './conta.css';
import { API, API_PUBLICA, ligarWhatsApp } from './conta-comum.js';

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const loja = (params.get('loja') || '').toLowerCase();
ligarWhatsApp();

const codigoDoSite = (id) =>
  `<script src="${API_PUBLICA}/widget/provador-widget.js" data-api="${API_PUBLICA}" data-loja-id="${id}" data-vestiia-widget defer></script>`;
const dataCurta = (iso) => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' });

if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(loja)) mostrarErro();
else iniciar();

function mostrarErro(texto) {
  $('#pagina').hidden = true;
  $('#erro').hidden = false;
  if (texto) $('#erro-texto').textContent = texto;
}

async function situacao() {
  const r = await fetch(`${API}/api/cadastro/situacao?loja=${encodeURIComponent(loja)}`);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

async function iniciar() {
  let s;
  try {
    s = await situacao();
  } catch {
    return mostrarErro('Sem conexão com a Vestiia agora. Confira a internet e recarregue a página.');
  }
  if (!s) return mostrarErro();

  $('#pagina').hidden = false;
  $('#ola').textContent = params.has('novo') ? 'E-mail confirmado. Conta criada!' : s.nome;
  $('#dominio').textContent = s.dominio;
  $('#codigo').textContent = codigoDoSite(s.loja);
  $('#assinar').href = `/assinar.html?loja=${encodeURIComponent(s.loja)}`;
  if (s.nuvemshop) trocarAba($('#aba-nuvemshop'));
  mostrarSituacao(s);

  // Enquanto o código não aparece no site, pergunta a cada 8 segundos (só com a aba visível).
  if (!s.instalado) {
    const vigiar = setInterval(async () => {
      if (document.hidden) return;
      try {
        const nova = await situacao();
        if (!nova) return;
        mostrarSituacao(nova);
        if (nova.instalado) clearInterval(vigiar);
      } catch { /* sem conexão agora: tenta na próxima */ }
    }, 8000);
  }
}

function mostrarSituacao(s) {
  const caixa = $('#situacao');
  if (s.instalado && s.disponivel) {
    caixa.classList.add('ok');
    $('#situacao-titulo').textContent = 'Tudo certo: o provador já está no seu site';
    $('#situacao-texto').textContent = 'Abra uma página de roupa da sua loja para ver o botão “Provar em mim”.';
  } else if (s.instalado) {
    caixa.classList.add('parado');
    $('#situacao-titulo').textContent = 'O código está no site, mas o botão está fora do ar';
    $('#situacao-texto').textContent = s.plano === 'teste' ? 'O teste grátis acabou. Assine um plano para o botão voltar.' : 'Fale com a gente no WhatsApp para resolver.';
  }

  const info = $('#teste-info');
  if (s.teste) {
    info.hidden = false;
    const acabou = !s.disponivel;
    $('#teste-titulo').textContent = acabou ? 'O teste grátis acabou' : `Teste grátis até ${dataCurta(s.teste.fim)}`;
    $('#teste-texto').textContent = acabou
      ? ' Assine para o botão voltar. Leva 2 minutos, por Pix ou cartão.'
      : ` ${s.teste.restantes} de ${s.teste.limite} provas restantes. Gostou? Assine quando quiser, sem fidelidade.`;
  } else if (s.assinatura) info.hidden = true;
}

// Copiar o código (com plano B para navegadores sem a área de transferência).
$('#copiar').addEventListener('click', async () => {
  const texto = $('#codigo').textContent;
  const botao = $('#copiar');
  try {
    await navigator.clipboard.writeText(texto);
  } catch {
    const sel = getSelection(), r = document.createRange();
    r.selectNodeContents($('#codigo'));
    sel.removeAllRanges();
    sel.addRange(r);
    document.execCommand('copy');
  }
  botao.textContent = 'Copiado!';
  setTimeout(() => { botao.textContent = 'Copiar código'; }, 2200);
});

// Abas das plataformas (setas do teclado trocam de aba).
const abas = [...document.querySelectorAll('[role="tab"]')];
function trocarAba(aba) {
  for (const a of abas) {
    const ativa = a === aba;
    a.setAttribute('aria-selected', String(ativa));
    a.tabIndex = ativa ? 0 : -1;
    document.getElementById(a.getAttribute('aria-controls')).hidden = !ativa;
  }
}
for (const a of abas) {
  a.addEventListener('click', () => trocarAba(a));
  a.addEventListener('keydown', (e) => {
    const i = abas.indexOf(a);
    const proxima = { ArrowRight: abas[(i + 1) % abas.length], ArrowLeft: abas[(i - 1 + abas.length) % abas.length] }[e.key];
    if (proxima) { e.preventDefault(); trocarAba(proxima); proxima.focus(); }
  });
}
