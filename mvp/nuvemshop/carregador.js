// Script do aplicativo Vestiia na Nuvemshop. Este é o conteúdo cadastrado no portal de parceiros
// (app > Scripts), com instalação automática: a Nuvemshop o coloca em toda loja que instala o app
// e acrescenta ?store=<número da loja> ao endereço dele.
// Ele só carrega o widget do nosso servidor com o código da loja ("ns-<número>"), então cada
// melhoria do widget chega às lojas sem mexer no portal. Sem jQuery nem nada do tema (regra da
// Nuvemshop). Mudou este arquivo? Suba uma versão nova do script no portal.
(function () {
  var API = 'https://api.vestiia.com.br';
  if (document.querySelector('script[data-vestiia-widget]')) return; // já carregado
  var proprio = document.currentScript && document.currentScript.src;
  var achado = proprio && /[?&]store=(\d+)/.exec(proprio);
  var loja = achado ? achado[1] : (window.LS && LS.store && LS.store.id);
  if (!loja) return;
  var s = document.createElement('script');
  s.src = API + '/widget/provador-widget.js';
  s.async = true;
  s.setAttribute('data-api', API);
  s.setAttribute('data-loja-id', 'ns-' + String(loja).replace(/\D/g, ''));
  s.setAttribute('data-vestiia-widget', '');
  (document.head || document.documentElement).appendChild(s);
})();
