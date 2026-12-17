import 'dotenv/config';
import { criarApp } from './app.js';
import { escolherMotor } from '../motores/index.js';

const porta = Number(process.env.PORT || 3001);
const motor = escolherMotor();
const servidor = criarApp({ motor }).listen(porta, (erro) => erro || console.log(`Provador em http://localhost:${porta}  (motor: ${motor.nome})`));
servidor.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE'
    ? `A porta ${porta} já está em uso: o provador já está rodando em outro terminal. Feche aquele (Ctrl+C) ou use outra PORT no .env.`
    : `Não foi possível iniciar o servidor: ${e.message}`);
  process.exit(1);
});
