// Planos da Vestiia (preços de lançamento, dez/2026; garantidos por 12 meses a quem assinar agora). "provas" = imagens entregues por mês; prova que
// falha ou que o próprio sistema refaz não conta. Ao passar do limite, a loja escolhe:
// o botão some até virar o mês, ou cada prova a mais é cobrada a PRECO_EXTRA.
// "avisos": frações do limite em que o dono da Vestiia recebe um aviso (avisos.js).
export const PLANOS = {
  // Teste grátis do site: 30 provas. Com metade usada, é hora de oferecer o plano pago.
  teste: { nome: 'Teste grátis', provas: 30, preco: 0, avisos: [0.5, 1] },
  // Lojas piloto combinadas à parte (30 dias).
  piloto: { nome: 'Piloto (30 dias)', provas: 150, preco: 0, avisos: [0.5, 1] },
  start: { nome: 'Start', provas: 80, preco: 79.9, avisos: [0.8, 1] },
  essencial: { nome: 'Essencial', provas: 200, preco: 149.9, avisos: [0.8, 1] },
  profissional: { nome: 'Profissional', provas: 500, preco: 299.9, avisos: [0.8, 1] },
  // Avançado: no site aparece "sob consulta"; este é o preço de referência, ajustável por loja.
  avancado: { nome: 'Avançado', provas: 1500, preco: 799.9, avisos: [0.8, 1] },
};
export const PRECO_EXTRA = 1.5;

export const planoValido = (p) => Object.hasOwn(PLANOS, p);
