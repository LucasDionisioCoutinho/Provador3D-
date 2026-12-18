// Baixa as fotos de teste e gera as variações "ruins". Elas ficam em test/fotos/
// (fora do git: são fotos de pessoas e não devem ir para o repositório).
//   - modelos: exemplos do projeto CatVTON no Hugging Face (imagens geradas por IA, licença CC BY-NC-SA;
//     só para teste local, ficam fora do git)
//   - de lado: foto de rua do Wikimedia Commons (CC BY-SA 2.0)
import fs from 'node:fs';
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';

const PASTA = new URL('./fotos/', import.meta.url);
fs.mkdirSync(PASTA, { recursive: true });
const CAT = 'https://huggingface.co/spaces/Naren-hug/CatVTON-zerogpu/resolve/main/resource/demo/example/person';
const FONTES = {
  'mulher.png': `${CAT}/women/1-model_3.png`,
  'homem.png': `${CAT}/men/model_5.png`,
  'mulher2.png': `${CAT}/women/model_8.png`,
  'lado.jpg': 'https://upload.wikimedia.org/wikipedia/commons/thumb/6/6f/Blonde_Woman_on_Street_-_Fergana_-_Uzbekistan_%287535869864%29.jpg/960px-Blonde_Woman_on_Street_-_Fergana_-_Uzbekistan_%287535869864%29.jpg',
};
const caminho = (n) => fileURLToPath(new URL(n, PASTA));

for (const [nome, url] of Object.entries(FONTES)) {
  if (fs.existsSync(caminho(nome))) continue;
  const r = await fetch(url, { headers: { 'User-Agent': 'provador-mvp-testes/1.0' } });
  if (!r.ok) throw new Error(`falhou ao baixar ${nome}: HTTP ${r.status}`);
  fs.writeFileSync(caminho(nome), Buffer.from(await r.arrayBuffer()));
  console.log('baixada', nome);
}

const mulher = fs.readFileSync(caminho('mulher.png'));
const homem = fs.readFileSync(caminho('homem.png'));
// escura: a mesma foto com 15% do brilho
await sharp(mulher).modulate({ brightness: 0.15 }).jpeg().toFile(caminho('escura.jpg'));
// cortada: só do peito para baixo (sem cabeça)
const m = await sharp(homem).metadata();
await sharp(homem).extract({ left: 0, top: Math.round(m.height * 0.42), width: m.width, height: Math.round(m.height * 0.58) }).resize({ width: 768 }).jpeg().toFile(caminho('cortada.jpg'));
// grande demais: PNG de 6+ MB (ruído não comprime)
const ruido = Buffer.alloc(1800 * 1400 * 3);
for (let i = 0; i < ruido.length; i++) ruido[i] = (Math.random() * 256) | 0;
fs.writeFileSync(caminho('grande.png'), await sharp(ruido, { raw: { width: 1800, height: 1400, channels: 3 } }).png({ compressionLevel: 0 }).toBuffer());
// foto de celular grande (7+ MB): a mesma pessoa ampliada, para testar a redução no aparelho
fs.writeFileSync(caminho('celular-grande.png'), await sharp(homem).resize({ width: 2400 }).png({ compressionLevel: 0 }).toBuffer());
// grande demais até para o celular reduzir (26+ MB)
fs.writeFileSync(caminho('enorme.png'), await sharp(homem).resize({ width: 3600 }).png({ compressionLevel: 0 }).toBuffer());
// formatos errados
fs.writeFileSync(caminho('foto.webp'), await sharp(mulher).webp().toBuffer());
fs.writeFileSync(caminho('foto.gif'), await sharp(mulher).resize({ width: 500 }).gif().toBuffer());
fs.writeFileSync(caminho('documento.jpg'), Buffer.from('%PDF-1.4 isto não é uma foto'));
console.log('fotos de teste prontas em test/fotos/:', fs.readdirSync(PASTA).join(', '));
