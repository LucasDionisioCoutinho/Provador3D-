// Copia os arquivos WebAssembly do MediaPipe para public/, para a checagem de pose
// rodar sem depender de CDN.
import fs from 'node:fs';
const de = 'node_modules/@mediapipe/tasks-vision/wasm';
const para = 'public/mediapipe/wasm';
fs.mkdirSync(para, { recursive: true });
for (const f of fs.readdirSync(de)) fs.copyFileSync(`${de}/${f}`, `${para}/${f}`);
console.log('MediaPipe copiado para', para);
