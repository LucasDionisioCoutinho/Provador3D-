// Escolhe o motor pela variável de ambiente MOTOR. Para criar um motor novo, ponha um
// arquivo nesta pasta exportando `provar(fotoPessoa, fotoRoupa, opcoes)` e `nome`,
// e registre-o abaixo.
import * as fashn from './fashn.js';
import * as nanobanana from './nanobanana.js';
import * as teste from './teste.js';

export const MOTORES = { fashn, nanobanana, teste };

export function escolherMotor(nome = process.env.MOTOR || 'nanobanana') {
  const motor = MOTORES[nome.toLowerCase()];
  if (!motor) throw new Error(`MOTOR desconhecido: "${nome}". Use: ${Object.keys(MOTORES).join(', ')}`);
  return motor;
}

/**
 * Motor de reserva: entra quando o principal falha (fora do ar, recusou, trocou o cenário).
 * Padrão: FASHN quando o principal é o Nano Banana (mesma FAL_KEY); nos outros, nenhum.
 * MOTOR_RESERVA=nenhum desliga.
 */
export function escolherMotorReserva(principal, nome = process.env.MOTOR_RESERVA) {
  if (nome === 'nenhum') return null;
  if (nome) return escolherMotor(nome);
  return principal === nanobanana ? fashn : null;
}
