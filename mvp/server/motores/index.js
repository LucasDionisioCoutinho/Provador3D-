// Escolhe o motor pela variável de ambiente MOTOR. Para criar um motor novo, ponha um
// arquivo nesta pasta exportando `provar(fotoPessoa, fotoRoupa, opcoes)` e `nome`,
// e registre-o abaixo.
import * as catvton from './catvton.js';
import * as fashn from './fashn.js';
import * as gemini from './gemini.js';
import * as teste from './teste.js';

export const MOTORES = { fashn, catvton, gemini, teste };

export function escolherMotor(nome = process.env.MOTOR || 'fashn') {
  const motor = MOTORES[nome.toLowerCase()];
  if (!motor) throw new Error(`MOTOR desconhecido: "${nome}". Use: ${Object.keys(MOTORES).join(', ')}`);
  return motor;
}
