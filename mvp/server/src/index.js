import 'dotenv/config';
import { criarApp } from './app.js';
import { escolherMotor, escolherMotorReserva } from '../motores/index.js';
import { abrirBanco, lerLojasConfig } from './lojas.js';
import { criarEspelho } from './espelho.js';

const porta = Number(process.env.PORT || 3001);
const motor = escolherMotor();
const reserva = escolherMotorReserva(motor);
const motores = reserva ? `${motor.nome}; reserva: ${reserva.nome}` : motor.nome;
// Lojas da variável LOJAS (painel da hospedagem): criadas ou atualizadas a cada início.
// Com TURSO_URL e TURSO_TOKEN, os dados ficam guardados no Turso e voltam a cada início.
const turso = process.env.TURSO_URL && process.env.TURSO_TOKEN ? criarEspelho({ url: process.env.TURSO_URL, token: process.env.TURSO_TOKEN }) : null;
const lojas = abrirBanco(undefined, turso);
if (turso) {
  try {
    const n = await lojas.carregar();
    console.log(`[turso] dados carregados: ${n.lojas} loja(s), ${n.eventos} contador(es), ${n.aceites} aceite(s)`);
  } catch (e) {
    // Sem os dados guardados, o servidor contaria provas do zero e perderia lojas instaladas.
    console.error(`[turso] não foi possível carregar os dados: ${e.message}`);
    process.exit(1);
  }
} else console.warn('[turso] TURSO_URL/TURSO_TOKEN não configurados: os dados ficam só neste disco.');
const daConfig = lojas.sincronizar(lerLojasConfig(process.env.LOJAS)).length;
const servidor = criarApp({ motor, lojas }).listen(porta, (erro) => erro || console.log(`Provador em http://localhost:${porta}  (motor: ${motores}; lojas cadastradas: ${daConfig})`));
servidor.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE'
    ? `A porta ${porta} já está em uso: o provador já está rodando em outro terminal. Feche aquele (Ctrl+C) ou use outra PORT no .env.`
    : `Não foi possível iniciar o servidor: ${e.message}`);
  process.exit(1);
});
