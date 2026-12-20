// Concordância com o uso da foto (LGPD: quem trata o dado precisa conseguir mostrar que houve
// consentimento). A página manda a versão do texto que a pessoa viu; o servidor só aceita
// versões conhecidas e registra cada aceite: data e hora, versão e canal (demo ou código da
// loja). Nada que identifique a pessoa: nem foto, nem IP, nem o id do navegador.
//
// Mudou o texto na página? Crie uma versão nova aqui (não edite a antiga): o registro precisa
// apontar para o texto exato que foi aceito.
export const TEXTOS_ACEITE = {
  // site/index.html, demonstração: caixa de marcar, obrigatória.
  'demo-2026-12-19': 'A foto é minha e concordo que ela seja usada só para gerar esta prova. Ela é apagada em seguida.',
  // Widget das lojas (Provador.jsx): clicar em Provar é a concordância.
  'widget-2026-12-19': 'Ao clicar em Provar, você concorda em enviar sua foto para gerar a simulação. Ela é apagada logo em seguida. '
    + '[Saiba mais] Sua foto vai para o servidor da loja e para o serviço de inteligência artificial só para gerar esta prova. '
    + 'Não guardamos a foto: ela é apagada assim que a imagem pronta chega para você. Não envie fotos de outras pessoas nem de menores de idade.',
};

export const aceiteValido = (versao) => Object.hasOwn(TEXTOS_ACEITE, String(versao || ''));
