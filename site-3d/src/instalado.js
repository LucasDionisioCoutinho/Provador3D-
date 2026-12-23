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

// Quem acabou de instalar fala com o WhatsApp de implantação e suporte.
for (const a of document.querySelectorAll('[data-wa]')) {
  a.href = `https://wa.me/5511916776355?text=${encodeURIComponent(a.dataset.wa)}`;
  a.target = '_blank';
  a.rel = 'noopener';
}
