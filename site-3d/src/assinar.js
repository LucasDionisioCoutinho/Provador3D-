// Página "Assinar": manda os dados para a API, que cria a assinatura no Asaas e devolve o link
// da fatura. O pagamento (Pix ou cartão) acontece na página do Asaas, não aqui.
import '@fontsource/figtree/latin-400.css';
import '@fontsource/figtree/latin-500.css';
import '@fontsource/figtree/latin-600.css';
import '@fontsource/sora/latin-600.css';
import '@fontsource/sora/latin-700.css';
import './estilo.css';
import './fundo.css';
import './privacidade.css';
import './assinar.css';

// No computador (ou pela rede de casa): servidor local e chave de teste da Cloudflare.
const LOCAL = /^(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/.test(location.hostname);
const API = LOCAL ? `http://${location.hostname}:3001` : 'https://api.vestiia.com.br';
const TURNSTILE_SITEKEY = LOCAL ? '1x00000000000000000000AA' : '0x4AAAAAAG-ziOEZIf-yhcwV';

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const form = $('#form');

for (const a of document.querySelectorAll('[data-wa]')) {
  a.href = `https://wa.me/5511940387779?text=${encodeURIComponent(a.dataset.wa)}`;
  a.target = '_blank';
  a.rel = 'noopener';
}

if (params.has('ok')) {
  form.hidden = true;
  $('#ok').hidden = false;
} else {
  iniciar();
}

function iniciar() {
  // Plano vindo do site (?plano=start) e loja vinda da página "instalado" (?loja=ns-123).
  const plano = form.querySelector(`input[name="plano"][value="${CSS.escape(params.get('plano') || '')}"]`);
  if (plano) plano.checked = true;
  const loja = (params.get('loja') || '').slice(0, 40);
  if (loja) {
    $('#campo-site').hidden = true;
    $('#loja-identificada').hidden = false;
  }

  // CPF (000.000.000-00) ou CNPJ (00.000.000/0000-00) enquanto digita.
  const doc = form.elements.documento;
  doc.addEventListener('input', () => {
    const n = doc.value.replace(/\D/g, '').slice(0, 14);
    doc.value = n.length <= 11
      ? n.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2')
      : n.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d{1,2})$/, '$1-$2');
  });

  // "Não sou um robô" (Cloudflare Turnstile).
  let token = '', captchaId = null;
  window.aoCarregarTurnstile = () => {
    captchaId = window.turnstile.render('#captcha', {
      sitekey: TURNSTILE_SITEKEY, language: 'pt-br', theme: 'dark',
      callback: (t) => { token = t; },
      'expired-callback': () => { token = ''; },
    });
  };
  const s = document.createElement('script');
  s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=aoCarregarTurnstile';
  s.async = true;
  document.head.append(s);

  const erro = $('#erro');
  const mostrarErro = (texto, campo) => {
    erro.textContent = texto;
    erro.hidden = false;
    (campo || erro).scrollIntoView({ behavior: 'smooth', block: 'center' });
    campo?.focus({ preventScroll: true });
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    erro.hidden = true;
    const f = form.elements;
    const dados = {
      plano: f.plano.value, forma: f.forma.value, loja: loja || undefined, site: loja ? undefined : f.site.value.trim(),
      nome: f.nome.value.trim(), documento: f.documento.value, email: f.email.value.trim(), captcha: token,
    };
    if (!loja && !dados.site) return mostrarErro('Informe o endereço do site da sua loja.', f.site);
    if (dados.nome.length < 3) return mostrarErro('Informe o nome ou a razão social.', f.nome);
    if (![11, 14].includes(dados.documento.replace(/\D/g, '').length)) return mostrarErro('Confira o CPF ou CNPJ.', f.documento);
    if (!f.email.checkValidity() || !dados.email) return mostrarErro('Confira o e-mail.', f.email);
    if (!token) return mostrarErro('Confirme que você não é um robô.');

    const botao = $('#enviar');
    botao.disabled = true;
    botao.textContent = 'Preparando o pagamento…';
    try {
      const r = await fetch(`${API}/api/assinar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dados) });
      const corpo = await r.json().catch(() => ({}));
      if (r.ok && corpo.url) { location.href = corpo.url; return; }
      mostrarErro(corpo.mensagem || 'Não foi possível continuar agora. Tente de novo em alguns minutos.');
    } catch {
      mostrarErro('Sem conexão com a Vestiia agora. Confira a internet e tente de novo.');
    }
    botao.disabled = false;
    botao.textContent = 'Ir para o pagamento';
    token = '';
    if (window.turnstile && captchaId) window.turnstile.reset(captchaId);
  });
}
