// Erro padronizado dos motores. `tipo` decide o status HTTP e a mensagem para a cliente;
// `detalhe` vai só para o log do servidor (nunca contém imagem).
export class ErroMotor extends Error {
  constructor(tipo, mensagem, detalhe = '') {
    super(mensagem);
    this.tipo = tipo; // 'lotado' | 'indisponivel' | 'recusado' | 'falha' | 'config'
    this.detalhe = String(detalhe).slice(0, 300);
  }
}
