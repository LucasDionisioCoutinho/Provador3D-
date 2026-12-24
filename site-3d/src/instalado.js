// Página "Provador instalado": mesmas fontes e estilos do site, sem a cena 3D.
import '@fontsource/figtree/latin-400.css';
import '@fontsource/figtree/latin-500.css';
import '@fontsource/figtree/latin-600.css';
import '@fontsource/sora/latin-600.css';
import '@fontsource/sora/latin-700.css';
import './estilo.css';
import './fundo.css';
import './instalado.css';

// ?erro=1: a Nuvemshop voltou sem terminar a instalação.
if (new URLSearchParams(location.search).has('erro')) {
  document.getElementById('ok').hidden = true;
  document.getElementById('erro').hidden = false;
}

// A instalação manda o código da loja (?loja=ns-123): a página de assinar já sabe qual é a loja.
const loja = new URLSearchParams(location.search).get('loja');
if (loja && /^[a-z0-9-]{2,40}$/.test(loja)) document.getElementById('assinar').href = `/assinar.html?loja=${loja}`;

// Quem acabou de instalar fala com o WhatsApp de implantação e suporte.
for (const a of document.querySelectorAll('[data-wa]')) {
  a.href = `https://wa.me/5511916776355?text=${encodeURIComponent(a.dataset.wa)}`;
  a.target = '_blank';
  a.rel = 'noopener';
}
