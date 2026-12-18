// Planos da TALYO AI (preços de dez/2026). "provas" = imagens entregues por mês; prova que
// falha ou que o próprio sistema refaz não conta. Ao passar do limite, a loja escolhe:
// o botão some até virar o mês, ou cada prova a mais é cobrada a PRECO_EXTRA.
export const PLANOS = {
  piloto: { nome: 'Piloto (30 dias)', provas: 150, preco: 0 },
  essencial: { nome: 'Essencial', provas: 150, preco: 199.9 },
  profissional: { nome: 'Profissional', provas: 500, preco: 449.9 },
  avancado: { nome: 'Avançado', provas: 1500, preco: 1149.9 },
};
export const PRECO_EXTRA = 1.5;

export const planoValido = (p) => Object.hasOwn(PLANOS, p);
