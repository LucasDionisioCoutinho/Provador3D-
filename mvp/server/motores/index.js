// Escolhe o motor pela variável de ambiente MOTOR. Para criar um motor novo, ponha um
// arquivo nesta pasta exportando `provar(fotoPessoa, fotoRoupa, opcoes)` e `nome`,
// e registre-o abaixo.
import * as fashn from './fashn.js';
import * as flux from './flux.js';
import * as teste from './teste.js';

export const MOTORES = { fashn, flux, teste };

export function escolherMotor(nome = process.env.MOTOR || 'fashn') {
  const motor = MOTORES[nome.toLowerCase()];
  if (!motor) throw new Error(`MOTOR desconhecido: "${nome}". Use: ${Object.keys(MOTORES).join(', ')}`);
  return motor;
}

/**
 * Motor das peças largas/compridas (pantalona, vestido, saia, macacão). Padrão: FLUX quando o
 * motor principal é o FASHN (os dois usam a mesma FAL_KEY); senão, o próprio motor principal.
 * Para trocar: MOTOR_LARGAS=fashn (desliga a separação), flux, etc.
 */
export function escolherMotorLargas(principal, nome = process.env.MOTOR_LARGAS) {
  if (nome) return escolherMotor(nome);
  return principal === fashn ? flux : principal;
}
