import 'dotenv/config';
import { criarApp } from './app.js';
import { escolherMotor, escolherMotorLargas } from '../motores/index.js';

const porta = Number(process.env.PORT || 3001);
const motor = escolherMotor();
const motorLargas = escolherMotorLargas(motor);
const motores = motorLargas === motor ? motor.nome : `${motor.nome}; peças largas: ${motorLargas.nome}`;
const servidor = criarApp({ motor, motorLargas }).listen(porta, (erro) => erro || console.log(`Provador em http://localhost:${porta}  (motor: ${motores})`));
servidor.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE'
    ? `A porta ${porta} já está em uso: o provador já está rodando em outro terminal. Feche aquele (Ctrl+C) ou use outra PORT no .env.`
    : `Não foi possível iniciar o servidor: ${e.message}`);
  process.exit(1);
});
