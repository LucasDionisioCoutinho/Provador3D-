// O que as páginas "Criar conta" e "Instalar" usam em comum.

// No computador (ou pela rede de casa): servidor local e chave de teste da Cloudflare.
const LOCAL = /^(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/.test(location.hostname);
export const API = LOCAL ? `http://${location.hostname}:3001` : 'https://api.vestiia.com.br';
export const TURNSTILE_SITEKEY = LOCAL ? '1x00000000000000000000AA' : '0x4AAAAAAG-ziOEZIf-yhcwV';
// Endereço do servidor que vai no código colado no site da loja (sempre o de produção).
export const API_PUBLICA = 'https://api.vestiia.com.br';

/** Links de WhatsApp: quem está criando a conta ou instalando fala com implantação e suporte. */
export function ligarWhatsApp() {
  for (const a of document.querySelectorAll('[data-wa]')) {
    a.href = `https://wa.me/5511916776355?text=${encodeURIComponent(a.dataset.wa)}`;
    a.target = '_blank';
    a.rel = 'noopener';
  }
}
