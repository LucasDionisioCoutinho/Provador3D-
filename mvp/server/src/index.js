import 'dotenv/config';
import { criarApp } from './app.js';
import { escolherMotor, escolherMotorReserva } from '../motores/index.js';
import { abrirBanco, lerLojasConfig } from './lojas.js';
import { criarEspelho } from './espelho.js';
import { criarAsaas, cobrarExtras } from './asaas.js';
import { criarEmail, rotinaEmails } from './email.js';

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
// Provas extras do mês anterior viram cobrança no Asaas. Confere ao subir e a cada 6 horas
// (no Render grátis o servidor dorme; a conta é feita quando ele acorda). Não cobra duas vezes.
const asaas = criarAsaas();
if (asaas.ativo) {
  const cobrar = () => cobrarExtras({ lojas, asaas })
    .then((f) => f.length && console.log(`[asaas] provas extras cobradas: ${f.map((x) => `${x.loja} ${x.mes} R$ ${x.valor}`).join('; ')}`))
    .catch((e) => console.error(`[asaas] cobrança de extras falhou: ${e.message}`));
  setTimeout(cobrar, 60e3);
  setInterval(cobrar, 6 * 3600e3).unref();
}
// E-mails para os lojistas (boas-vindas, fim do teste, relatório do mês): confere a cada 15 min.
const email = criarEmail();
if (email.ativo) {
  const conferirEmails = () => rotinaEmails({ lojas, email })
    .catch((e) => console.error(`[email] rotina falhou: ${e.message}`));
  setTimeout(conferirEmails, 90e3);
  setInterval(conferirEmails, 15 * 60e3).unref();
} else console.warn('[email] RESEND_API_KEY não configurada: e-mails para lojistas desligados.');
servidor.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE'
    ? `A porta ${porta} já está em uso: o provador já está rodando em outro terminal. Feche aquele (Ctrl+C) ou use outra PORT no .env.`
    : `Não foi possível iniciar o servidor: ${e.message}`);
  process.exit(1);
});
