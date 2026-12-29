// Página "Criar conta": manda nome, site e e-mail para a API, que envia o link de confirmação.
// O link volta aqui (?confirmar=código): a API cria a loja e esta página leva para instalar.html.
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
import { API, TURNSTILE_SITEKEY, ligarWhatsApp } from './conta-comum.js';

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const form = $('#form');
ligarWhatsApp();

const token = params.get('confirmar');
if (token) confirmar(token);
else iniciar();

async function confirmar(codigo) {
  form.hidden = true;
  $('#confirmando').hidden = false;
  // O código sai da barra de endereço (não fica no histórico nem é copiado junto com o link).
  history.replaceState(null, '', location.pathname);
  const falhar = (texto) => {
    $('#confirmando').querySelector('.selo-ok').classList.add('falhou');
    $('#confirmando-titulo').textContent = 'Não deu para confirmar';
    $('#confirmando-texto').textContent = texto;
    $('#confirmando-acoes').hidden = false;
  };
  try {
    const r = await fetch(`${API}/api/cadastro/confirmar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: codigo }) });
    const corpo = await r.json().catch(() => ({}));
    if (r.ok && corpo.loja) { location.replace(`/instalar.html?loja=${encodeURIComponent(corpo.loja)}&novo=1`); return; }
    falhar(corpo.mensagem || 'Tente de novo em alguns minutos.');
  } catch {
    falhar('Sem conexão com a Vestiia agora. Confira a internet e abra o link do e-mail de novo.');
  }
}

function iniciar() {
  // "Não sou um robô" (Cloudflare Turnstile).
  let captcha = '', captchaId = null;
  window.aoCarregarTurnstile = () => {
    captchaId = window.turnstile.render('#captcha', {
      sitekey: TURNSTILE_SITEKEY, language: 'pt-br', theme: 'dark',
      callback: (t) => { captcha = t; },
      'expired-callback': () => { captcha = ''; },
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
  const f = form.elements;

  $('#corrigir').addEventListener('click', () => {
    $('#enviado').hidden = true;
    form.hidden = false;
    f.email.focus();
    f.email.select();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    erro.hidden = true;
    const dados = { nome: f.nome.value.trim(), site: f.site.value.trim(), email: f.email.value.trim(), captcha };
    if (dados.nome.length < 2) return mostrarErro('Informe o nome da loja.', f.nome);
    if (!/[a-z0-9-]+\.[a-z]{2,}/i.test(dados.site)) return mostrarErro('Informe o endereço do site da loja (ex.: minhaloja.com.br).', f.site);
    if (!f.email.checkValidity() || !dados.email) return mostrarErro('Confira o e-mail.', f.email);
    if (!captcha) return mostrarErro('Confirme que você não é um robô.');

    const botao = $('#enviar');
    botao.disabled = true;
    botao.textContent = 'Criando…';
    try {
      const r = await fetch(`${API}/api/cadastro`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dados) });
      const corpo = await r.json().catch(() => ({}));
      if (r.ok && corpo.ok) {
        $('#para').textContent = corpo.email || dados.email;
        form.hidden = true;
        $('#enviado').hidden = false;
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        mostrarErro(corpo.mensagem || 'Não foi possível criar a conta agora. Tente de novo em alguns minutos.', corpo.campo ? f[corpo.campo] : null);
      }
    } catch {
      mostrarErro('Sem conexão com a Vestiia agora. Confira a internet e tente de novo.');
    }
    botao.disabled = false;
    botao.textContent = 'Criar conta grátis';
    captcha = '';
    if (window.turnstile && captchaId) window.turnstile.reset(captchaId);
  });
}
