// Cena 3D do fundo: anéis de luz girando em volta do espelho da abertura, partículas e um chão em
// grade que corre para a câmera. A página diz onde ficam os anéis (definirAlvo, com mundo() para
// converter um ponto da tela) e o mouse inclina tudo de leve (mouse).
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

const ROXO = 0x7a00ff, AZUL = 0x00a3ff, GELO = 0xf5f5f7, FUNDO = 0x0b0b0f;

function textura(desenhar, tam = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = tam;
  desenhar(c.getContext('2d'), tam);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const bolinha = () => textura((g, t) => {
  const r = g.createRadialGradient(t / 2, t / 2, 0, t / 2, t / 2, t / 2);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.35, 'rgba(255,255,255,.55)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, t, t);
});
const brilho = (cor) => textura((g, t) => {
  const r = g.createRadialGradient(t / 2, t / 2, 0, t / 2, t / 2, t / 2);
  r.addColorStop(0, cor); r.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = r; g.fillRect(0, 0, t, t);
}, 256);

function criarAneis() {
  const grupo = new THREE.Group();
  const defs = [[1.95, ROXO, 0.55, 1.2, 0.3], [2.3, AZUL, 0.45, -0.5, 0.9], [2.65, GELO, 0.18, 0.4, -0.6]];
  for (const [raio, cor, opacidade, rx, ry] of defs) {
    const anel = new THREE.Mesh(
      new THREE.TorusGeometry(raio, 0.006, 6, 220),
      new THREE.MeshBasicMaterial({ color: cor, transparent: true, opacity: opacidade, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    anel.rotation.set(rx, ry, 0);
    grupo.add(anel);
  }
  return grupo;
}

function criarParticulas(qtd) {
  const pos = new Float32Array(qtd * 3), cores = new Float32Array(qtd * 3);
  const paleta = [new THREE.Color(ROXO), new THREE.Color(AZUL), new THREE.Color(0x9a45ff), new THREE.Color(GELO)];
  for (let i = 0; i < qtd; i++) {
    pos[i * 3] = (Math.random() - 0.5) * 26;
    pos[i * 3 + 1] = (Math.random() - 0.5) * 16;
    pos[i * 3 + 2] = -12 + Math.random() * 15;
    const c = paleta[Math.random() < 0.08 ? 3 : Math.floor(Math.random() * 3)];
    cores.set([c.r, c.g, c.b], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(cores, 3));
  return new THREE.Points(geo, new THREE.PointsMaterial({
    size: 0.06, map: bolinha(), vertexColors: true, transparent: true, opacity: 0.85,
    depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
  }));
}

function criarChao() {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTempo: { value: 0 }, uRoxo: { value: new THREE.Color(ROXO) }, uAzul: { value: new THREE.Color(AZUL) } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      varying vec2 vUv; uniform float uTempo; uniform vec3 uRoxo; uniform vec3 uAzul;
      float linha(float v, float l){ float d = abs(fract(v) - 0.5); return 1.0 - smoothstep(0.0, l, 0.5 - d); }
      void main(){
        vec2 g = vUv * vec2(40.0, 40.0) + vec2(0.0, uTempo * 0.6);
        float l = max(linha(g.x, 0.035), linha(g.y, 0.035));
        float centro = 1.0 - smoothstep(0.0, 0.5, distance(vUv, vec2(0.5, 0.62)));
        vec3 cor = mix(uAzul, uRoxo, vUv.x);
        gl_FragColor = vec4(cor * l * centro * 0.9, l * centro * 0.55);
      }`,
  });
  const chao = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), mat);
  chao.rotation.x = -Math.PI / 2;
  chao.position.set(0, -2.8, -6);
  return chao;
}

export function criarCena(canvas, { leve = false, parado = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !leve, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, leve ? 1.25 : 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const cena = new THREE.Scene();
  cena.background = new THREE.Color(FUNDO);
  cena.fog = new THREE.Fog(FUNDO, 9, 24);
  const pmrem = new THREE.PMREMGenerator(renderer);
  cena.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
  camera.position.set(0, 0, 10);

  cena.add(new THREE.AmbientLight(0xffffff, 0.25));
  const luzRoxa = new THREE.PointLight(ROXO, 40, 20); luzRoxa.position.set(-4, 2.5, 4); cena.add(luzRoxa);
  const luzAzul = new THREE.PointLight(AZUL, 40, 20); luzAzul.position.set(4, -1.5, 4); cena.add(luzAzul);
  const sol = new THREE.DirectionalLight(0xffffff, 1.4); sol.position.set(2, 4, 6); cena.add(sol);

  // Anéis e brilhos ficam num grupo só, para mover junto com o espelho.
  const conjunto = new THREE.Group();
  const aneis = criarAneis();
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: brilho('rgba(122,0,255,0.55)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  halo.scale.set(7, 7, 1); halo.position.z = -1.2;
  const halo2 = new THREE.Sprite(new THREE.SpriteMaterial({ map: brilho('rgba(0,163,255,0.4)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  halo2.scale.set(5, 5, 1); halo2.position.set(0.9, -0.8, -1.4);
  conjunto.add(halo, halo2, aneis);
  cena.add(conjunto);

  const particulas = criarParticulas(leve ? 700 : 1800);
  cena.add(particulas);
  const chao = criarChao();
  cena.add(chao);

  // Estado: onde os anéis devem estar (alvo) e onde está agora (atual), suavizado a cada quadro.
  const alvo = { x: 2.6, y: 0.1, s: 1.1 }, atual = { ...alvo };
  const mouse = { x: 0, y: 0 }, mouseSuave = { x: 0, y: 0 };
  let progresso = 0, rodando = true, quadro = 0;
  const relogio = new THREE.Clock();

  function redimensionar() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Em tela estreita os anéis precisam caber: afasta a câmera.
    camera.position.z = w / h < 0.8 ? 13 : 10;
    camera.updateProjectionMatrix();
  }

  function desenhar() {
    const dt = Math.min(relogio.getDelta(), 0.05);
    const t = relogio.elapsedTime;
    const k = 1 - Math.pow(0.0015, dt); // suavização independente do FPS
    for (const c of ['x', 'y', 's']) atual[c] += (alvo[c] - atual[c]) * k;
    mouseSuave.x += (mouse.x - mouseSuave.x) * k; mouseSuave.y += (mouse.y - mouseSuave.y) * k;

    const flutua = parado ? 0 : Math.sin(t * 0.9) * 0.08;
    conjunto.position.set(atual.x, atual.y + flutua, 0);
    conjunto.scale.setScalar(Math.max(atual.s, 0.0001));
    conjunto.visible = atual.s > 0.01;
    conjunto.rotation.set(-mouseSuave.y * 0.2, mouseSuave.x * 0.3, 0);
    aneis.rotation.z = parado ? 0 : t * 0.15;
    aneis.children.forEach((a, i) => { a.rotation.y += parado ? 0 : dt * (0.2 + i * 0.12); });

    particulas.rotation.y = (parado ? 0 : t * 0.02) + mouseSuave.x * 0.05;
    particulas.position.y = progresso * 3;
    chao.material.uniforms.uTempo.value = parado ? 0 : t;

    camera.position.x = mouseSuave.x * 0.4;
    camera.position.y = mouseSuave.y * 0.25 - progresso * 0.6;
    camera.lookAt(0, -progresso * 0.6, 0);
    renderer.render(cena, camera);
  }

  function laco() {
    if (!rodando) return;
    quadro = requestAnimationFrame(laco);
    desenhar();
  }

  redimensionar();
  window.addEventListener('resize', redimensionar);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { rodando = false; cancelAnimationFrame(quadro); }
    else if (!parado) { rodando = true; relogio.getDelta(); laco(); }
  });
  if (parado) { for (let i = 0; i < 3; i++) desenhar(); } else laco();

  return {
    definirAlvo(a) { Object.assign(alvo, a); if (parado) { Object.assign(atual, a); desenhar(); } },
    mouse(x, y) { mouse.x = x; mouse.y = y; },
    // Converte um ponto da tela (-1 a 1) para o plano dos anéis; "altura" é a altura visível da tela nesse plano.
    mundo(nx, ny) {
      const altura = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.z;
      return { x: (nx * altura * camera.aspect) / 2, y: (ny * altura) / 2, altura };
    },
    progresso(p) { progresso = p; if (parado) desenhar(); },
  };
}
