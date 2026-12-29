import { defineConfig } from 'vite';

// As duas fontes que aparecem já na abertura (título em Sora 700 e texto em Figtree 400)
// são pedidas junto com a página, sem esperar o CSS chegar: o texto aparece mais cedo.
const FONTES_DA_ABERTURA = [/sora-latin-700-normal-.*\.woff2$/, /figtree-latin-400-normal-.*\.woff2$/];

const preCarregarFontes = () => ({
  name: 'pre-carregar-fontes',
  apply: 'build',
  transformIndexHtml(html, { bundle }) {
    const arquivos = Object.keys(bundle || {}).filter((n) => FONTES_DA_ABERTURA.some((r) => r.test(n)));
    return arquivos.map((n) => ({
      tag: 'link',
      attrs: { rel: 'preload', href: `/${n}`, as: 'font', type: 'font/woff2', crossorigin: '' },
      injectTo: 'head-prepend',
    }));
  },
});

export default defineConfig({
  plugins: [preCarregarFontes()],
  build: {
    // O 3D fica num arquivo à parte, baixado depois da abertura; o aviso de tamanho não se aplica.
    chunkSizeWarningLimit: 600,
    // Páginas: o site, a que a Nuvemshop abre depois de instalar o app, privacidade, assinar,
    // criar conta (cadastro pelo site) e instalar (código para colar no site da loja).
    rolldownOptions: {
      input: { site: 'index.html', instalado: 'instalado.html', privacidade: 'privacidade.html', assinar: 'assinar.html', criarConta: 'criar-conta.html', instalar: 'instalar.html' },
    },
  },
});
