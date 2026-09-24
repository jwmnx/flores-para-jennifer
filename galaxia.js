import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

/* =========================================================
   CONFIGURACIÓN (edita aquí textos y fotos)
========================================================= */

const RING_TEXTS = [
  { text: "ESTAS FLORES SÍ TRAEN NOTA", radius: 12.5, height: 1.25, speed: .05 },
  { text: "PARA JENNIFER  ✦  DEL ANÓNIMO AMARILLO", radius: 20, height: 1.6, speed: -.035 },
  { text: "FELIZ DÍA DE LAS FLORES AMARILLAS", radius: 28, height: 1.9, speed: .025 }
];

const PHOTOS = [
  { src: "./ramo-girasoles.jpg", caption: "Esta vez sí con nota" },
  // Without src the bubble draws the emoji instead of a photo.
  { emoji: "☕", caption: "¿Un café sin prisa?" },
  { emoji: "🌻", caption: "El misterio continúa" }
];

const CAPTIONS = [
  "Esta vez sí con nota", "El misterio continúa", "Un buen anónimo no revela secretos",
  "¿Un café sin prisa?", "Con vista al VRAEM", "Anónimo amarillo",
  "Una excusa para escribirte", "Una sonrisa", "Entre flores y estrellas", "Para Kelly",
  "Tentador…", "Motivación extra", "Luz en mis días", "Qué bonito coincidir",
  "Flores para ti", "Otro misterio"
];

/* =========================================================
   BASE
========================================================= */

const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const mobile = Math.min(innerWidth, innerHeight) < 700;
const budget = mobile ? .5 : 1;

const rand = (a, b) => Math.random() * (b - a) + a;
const clamp01 = v => Math.min(1, Math.max(0, v));
const smooth = t => t * t * (3 - 2 * t);
const easeInOut = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
const color = hex => new THREE.Color(hex);

const stage = document.getElementById("stage");
const pixelRatio = Math.min(devicePixelRatio || 1, mobile ? 1.5 : 2);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(pixelRatio);
renderer.setSize(innerWidth, innerHeight);
renderer.setClearColor(0x030104);
stage.append(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, .1, 2500);
const target = new THREE.Vector3(0, 8.5, 0);

// Portrait phones need more distance so the whole flower fits.
function homeDistance() {
  const aspect = innerWidth / innerHeight;
  return 46 * (aspect < 1 ? Math.min(1.7, Math.pow(1 / aspect, .6)) : 1);
}

function homePosition(distance = homeDistance()) {
  const elevation = THREE.MathUtils.degToRad(16);
  return new THREE.Vector3(0, Math.sin(elevation) * distance, Math.cos(elevation) * distance).add(target);
}

camera.position.set(0, 80, 150);
camera.lookAt(target);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.copy(target);
controls.enableDamping = true;
controls.dampingFactor = .06;
controls.enablePan = false;
controls.autoRotate = !reduceMotion;
controls.autoRotateSpeed = .45;
controls.minDistance = 16;
controls.maxDistance = 110;
controls.maxPolarAngle = THREE.MathUtils.degToRad(96);
controls.rotateSpeed = .6;
controls.enabled = false;

const composer = new EffectComposer(
  renderer,
  new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: mobile ? 0 : 4 })
);
composer.setPixelRatio(pixelRatio);
composer.setSize(innerWidth, innerHeight);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), .7, .5, .42);
composer.addPass(bloom);
composer.addPass(new OutputPass());

const shared = {
  uTime: { value: 0 },
  uPR: { value: pixelRatio }
};

/* =========================================================
   SHADERS
========================================================= */

const pointFragment = /* glsl */`
  uniform float uOpacity;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - .5);
    if (d > .5) discard;
    float a = pow(1. - d * 2., 1.7);
    gl_FragColor = vec4(vColor, a * vAlpha * uOpacity);
  }
`;

// Orbiting disc particles: each one keeps its radius and spins around the black hole.
const orbitVertex = /* glsl */`
  uniform float uTime, uIntro, uPR, uSpin, uDiff, uSize;
  attribute vec3 aOrbit;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aSeed;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float grow = clamp(uIntro * 1.35 - aSeed * .35, 0., 1.);
    grow = grow * grow * (3. - 2. * grow);
    float r = aOrbit.x * grow;
    float ang = aOrbit.y + uTime * (uSpin + uDiff / (aOrbit.x + 1.5)) + (1. - grow) * 4.;
    vec3 p = vec3(cos(ang) * r, aOrbit.z * grow, sin(ang) * r);
    vec4 mv = modelViewMatrix * vec4(p, 1.);
    gl_Position = projectionMatrix * mv;
    float tw = .7 + .3 * sin(uTime * (1.5 + aSeed * 3.) + aSeed * 60.);
    gl_PointSize = uSize * aSize * tw * uPR * (40. / -mv.z);
    vColor = aColor;
    vAlpha = tw * (.2 + .8 * grow);
  }
`;

// Flower particles travel from the galaxy floor to their place in the sunflower.
const morphVertex = /* glsl */`
  uniform float uTime, uProgress, uPR, uSize;
  attribute vec3 aStart;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aSeed;
  attribute float aDelay;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float k = clamp((uProgress - aDelay) / .55, 0., 1.);
    k = k * k * (3. - 2. * k);
    vec3 swirl = vec3(sin(k * 3.14159 + aSeed * 9.), 0., cos(k * 3.14159 + aSeed * 9.)) * sin(k * 3.14159) * 4.;
    vec3 p = mix(aStart, position, k) + swirl;
    p += vec3(sin(uTime * .8 + aSeed * 40.), cos(uTime * .7 + aSeed * 30.), sin(uTime * .6 + aSeed * 20.)) * .05;
    vec4 mv = modelViewMatrix * vec4(p, 1.);
    gl_Position = projectionMatrix * mv;
    float tw = .78 + .22 * sin(uTime * 2.2 + aSeed * 80.);
    gl_PointSize = uSize * aSize * tw * uPR * (40. / -mv.z);
    vColor = aColor;
    vAlpha = mix(.45, 1., k) * step(.001, uProgress);
  }
`;

const starVertex = /* glsl */`
  uniform float uTime, uPR;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aSeed;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.);
    gl_Position = projectionMatrix * mv;
    float tw = .55 + .45 * sin(uTime * (.6 + aSeed * 1.8) + aSeed * 50.);
    gl_PointSize = aSize * uPR * (.8 + tw * .4);
    vColor = aColor;
    vAlpha = tw;
  }
`;

// Pollen that rises from the disc and fades at the top.
const pollenVertex = /* glsl */`
  uniform float uTime, uPR, uIntro;
  attribute vec3 aOrbit;
  attribute float aSeed;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float h = 26.;
    float y = mod(aOrbit.z * h + uTime * (.5 + aSeed * .9), h);
    float ang = aOrbit.y + uTime * .04 + sin(uTime * .5 + aSeed * 20.) * .05;
    vec3 p = vec3(cos(ang) * aOrbit.x, y, sin(ang) * aOrbit.x);
    vec4 mv = modelViewMatrix * vec4(p, 1.);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = (1.2 + aSeed * 2.2) * uPR * (40. / -mv.z);
    vColor = mix(vec3(1., .72, .18), vec3(1., .93, .6), aSeed);
    vAlpha = sin(3.14159 * y / h) * .8 * uIntro;
  }
`;

function pointsMaterial(vertexShader, uniforms = {}, blending = THREE.AdditiveBlending) {
  return new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader: pointFragment,
    uniforms: { ...shared, uOpacity: { value: 1 }, ...uniforms },
    transparent: true,
    depthWrite: false,
    blending
  });
}

function pointsFrom(attributes, material, count) {
  const geometry = new THREE.BufferGeometry();
  if (!attributes.position) {
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  }
  for (const [name, [array, size]] of Object.entries(attributes)) {
    geometry.setAttribute(name, new THREE.BufferAttribute(array, size));
  }
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  return points;
}

function lerpColor(stops, t) {
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) {
      const [t0, c0] = stops[i - 1];
      const [t1, c1] = stops[i];
      return c0.clone().lerp(c1, (t - t0) / (t1 - t0));
    }
  }
  return stops[stops.length - 1][1].clone();
}

/* =========================================================
   GALAXIA
========================================================= */

const GALAXY_RADIUS = 34;
const galaxyMaterials = [];

function orbitCloud(count, fill, uniforms) {
  const orbit = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const seeds = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const { r, angle, y, c, size } = fill(i);
    orbit.set([r, angle, y], i * 3);
    colors.set([c.r, c.g, c.b], i * 3);
    sizes[i] = size;
    seeds[i] = Math.random();
  }

  const material = pointsMaterial(orbitVertex, {
    uIntro: { value: 0 },
    uSize: { value: 1 },
    uSpin: { value: .03 },
    uDiff: { value: .12 },
    ...uniforms
  });
  galaxyMaterials.push(material);

  return pointsFrom({
    aOrbit: [orbit, 3],
    aColor: [colors, 3],
    aSize: [sizes, 1],
    aSeed: [seeds, 1]
  }, material, count);
}

function buildGalaxy() {
  const arms = 3;
  const stops = [
    [0, color("#fff3d2")],
    [.18, color("#ffcf4d")],
    [.55, color("#ff9820")],
    [1, color("#9b3a0c")]
  ];

  const spiral = orbitCloud(Math.round(70000 * budget), i => {
    const r = 2.4 + Math.pow(Math.random(), 1.45) * (GALAXY_RADIUS - 2.4);
    const t = r / GALAXY_RADIUS;
    const branch = (i % arms) / arms * Math.PI * 2;
    const scatter = Math.sign(Math.random() - .5) * Math.pow(Math.random(), 2.6) * (1.05 - t * .35);
    const c = lerpColor(stops, t).multiplyScalar(rand(.55, 1.05));
    return {
      r: r + gauss() * .6,
      angle: branch + r * .27 + scatter,
      y: gauss() * .45 * (1.15 - t),
      c,
      size: Math.random() < .015 ? rand(3, 4.5) : rand(.8, 2)
    };
  });

  const dust = orbitCloud(Math.round(26000 * budget), () => {
    const r = 2.5 + Math.sqrt(Math.random()) * GALAXY_RADIUS * 1.05;
    return {
      r,
      angle: rand(0, Math.PI * 2),
      y: gauss() * .35,
      c: color("#d48a26").multiplyScalar(rand(.25, .55)),
      size: rand(.7, 1.4)
    };
  });

  const accretion = orbitCloud(Math.round(8000 * budget), () => {
    const r = 1.75 + Math.pow(Math.random(), 2.2) * 3.4;
    return {
      r,
      angle: rand(0, Math.PI * 2),
      y: gauss() * .07,
      c: lerpColor([[0, color("#ffffff")], [.4, color("#ffd27a")], [1, color("#ff6a10")]], (r - 1.75) / 3.4),
      size: rand(1, 2.2)
    };
  }, { uSpin: { value: .6 }, uDiff: { value: 2.4 } });

  scene.add(spiral, dust, accretion);

  // Black hole: an opaque core hides the light behind it, a sprite fakes the photon ring.
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(1.55, 48, 32),
    new THREE.MeshBasicMaterial({ color: 0x000000 })
  );
  scene.add(core);

  const ringTexture = radialTexture(ctx => {
    const g = ctx.createRadialGradient(256, 256, 0, 256, 256, 256);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(.52, "rgba(0,0,0,0)");
    g.addColorStop(.6, "rgba(255,190,90,.85)");
    g.addColorStop(.64, "rgba(255,245,220,1)");
    g.addColorStop(.7, "rgba(255,150,40,.5)");
    g.addColorStop(1, "rgba(255,90,0,0)");
    return g;
  });
  const photonRing = new THREE.Sprite(new THREE.SpriteMaterial({
    map: ringTexture,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true
  }));
  photonRing.scale.setScalar(6.2);
  scene.add(photonRing);
}

/* =========================================================
   FONDO: ESTRELLAS, NEBULOSAS, POLEN
========================================================= */

function radialTexture(makeGradient, size = 512) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = makeGradient(ctx);
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function buildSky() {
  const count = Math.round(7000 * budget);
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const seeds = new Float32Array(count);
  const palette = [color("#ffffff"), color("#fff1d0"), color("#ffd9a0"), color("#cfe0ff")];

  for (let i = 0; i < count; i++) {
    const v = new THREE.Vector3().randomDirection().multiplyScalar(rand(500, 900));
    positions.set([v.x, v.y, v.z], i * 3);
    const c = palette[Math.floor(Math.random() * palette.length)];
    colors.set([c.r, c.g, c.b], i * 3);
    sizes[i] = Math.random() < .04 ? rand(2.4, 3.6) : rand(.8, 1.8);
    seeds[i] = Math.random();
  }

  scene.add(pointsFrom({
    position: [positions, 3],
    aColor: [colors, 3],
    aSize: [sizes, 1],
    aSeed: [seeds, 1]
  }, pointsMaterial(starVertex), count));

  const glow = radialTexture(ctx => {
    const g = ctx.createRadialGradient(256, 256, 0, 256, 256, 256);
    g.addColorStop(0, "rgba(255,255,255,.9)");
    g.addColorStop(.35, "rgba(255,255,255,.3)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    return g;
  });

  const nebulae = [
    ["#6b2a92", -.9, .25], ["#a3203c", 1.1, .1], ["#2b3f9e", 2.6, .35],
    ["#b25a14", 3.9, -.05], ["#5a1f6e", 5.1, .45]
  ];
  for (const [hex, angle, lift] of nebulae) {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glow,
      color: hex,
      transparent: true,
      opacity: .16,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    }));
    sprite.position.set(Math.cos(angle) * 420, lift * 420, Math.sin(angle) * 420);
    sprite.scale.setScalar(rand(380, 520));
    scene.add(sprite);
  }

  const pollenCount = Math.round(1100 * budget);
  const orbit = new Float32Array(pollenCount * 3);
  const pollenSeeds = new Float32Array(pollenCount);
  for (let i = 0; i < pollenCount; i++) {
    orbit.set([2.5 + Math.sqrt(Math.random()) * 30, rand(0, Math.PI * 2), Math.random()], i * 3);
    pollenSeeds[i] = Math.random();
  }
  const pollenMaterial = pointsMaterial(pollenVertex, { uIntro: { value: 0 } });
  galaxyMaterials.push(pollenMaterial);
  scene.add(pointsFrom({ aOrbit: [orbit, 3], aSeed: [pollenSeeds, 1] }, pollenMaterial, pollenCount));
}

/* =========================================================
   GIRASOL DE PARTÍCULAS
========================================================= */

const HEAD_HEIGHT = 15;
const SEED_RADIUS = 3.7;
const sunflower = new THREE.Group();
const flowerMaterial = pointsMaterial(morphVertex, { uProgress: { value: 0 }, uSize: { value: 1.7 } });
let seedDisc;

function buildSunflower() {
  const targets = [];
  const starts = [];
  const colors = [];
  const sizes = [];
  const delays = [];

  function add(x, y, z, c, size, delay) {
    targets.push(x, y, z);
    const a = rand(0, Math.PI * 2);
    const r = rand(4, 30);
    starts.push(Math.cos(a) * r, -HEAD_HEIGHT + rand(-.2, .6), Math.sin(a) * r);
    colors.push(c.r, c.g, c.b);
    sizes.push(size);
    delays.push(delay);
  }

  // Seeds follow the golden angle, like a real sunflower.
  const seedCount = Math.round(2600 * budget);
  const seedStops = [[0, color("#8a3a0c")], [.6, color("#c25a12")], [.86, color("#e07a1a")], [1, color("#ffb13b")]];
  for (let i = 0; i < seedCount; i++) {
    const t = Math.sqrt((i + .5) / seedCount);
    const r = SEED_RADIUS * t;
    const theta = i * 2.399963;
    const c = Math.random() < .05 ? color("#ffd45c") : lerpColor(seedStops, t);
    add(Math.cos(theta) * r, Math.sin(theta) * r, .6 * (1 - t * t) + .06, c, rand(1.6, 2.5), rand(0, .15));
  }

  // Two rings of petals, the back one longer and darker.
  const petalStops = [[0, color("#ff8a00")], [.35, color("#ffbf10")], [1, color("#ffe86a")]];
  const layers = [
    { count: 22, length: 6.6, width: 1.3, z: 0, turn: 0, light: 1 },
    { count: 22, length: 7.4, width: 1.4, z: -.5, turn: Math.PI / 22, light: .72 }
  ];
  const perPetal = Math.round(560 * budget);

  for (const layer of layers) {
    for (let p = 0; p < layer.count; p++) {
      const angle = p / layer.count * Math.PI * 2 + layer.turn + rand(-.05, .05);
      const length = layer.length * rand(.9, 1.08);
      const curl = rand(-.4, .4);
      for (let k = 0; k < perPetal; k++) {
        const t = Math.pow(Math.random(), .85);
        const half = layer.width * Math.pow(Math.sin(Math.PI * Math.min(1, t * .95 + .05)), .7);
        const s = (Math.random() * 2 - 1) * half;
        const along = SEED_RADIUS * .85 + t * length;
        const x = Math.cos(angle) * along - Math.sin(angle) * s;
        const y = Math.sin(angle) * along + Math.cos(angle) * s;
        const z = layer.z + .9 * t - 1.7 * t * t + Math.abs(s) * .18 + curl * t * t;
        const vein = Math.abs(s) < half * .12 ? 1.25 : 1;
        const c = lerpColor(petalStops, t).multiplyScalar(layer.light * vein * rand(1.1, 1.4));
        add(x, y, z, c, rand(1.2, 2.3), .18 + t * .2 + rand(0, .07));
      }
    }
  }

  // Stem with a soft bend, down into the black hole.
  const stem = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -1, -.7),
    new THREE.Vector3(.7, -5, -.6),
    new THREE.Vector3(-.4, -9.5, -.4),
    new THREE.Vector3(0, -HEAD_HEIGHT + 1.6, -.2)
  ]);
  const stemCount = Math.round(2200 * budget);
  for (let i = 0; i < stemCount; i++) {
    const t = Math.random();
    const p = stem.getPoint(t);
    const a = rand(0, Math.PI * 2);
    const r = Math.sqrt(Math.random()) * .34;
    const c = color("#48b83c").lerp(color("#1d6a22"), t).multiplyScalar(rand(.75, 1.1));
    add(p.x + Math.cos(a) * r, p.y, p.z + Math.sin(a) * r, c, rand(1.1, 1.9), .05 + (1 - t) * .12);
  }

  const leafCount = Math.round(1100 * budget);
  for (const [at, side, lift] of [[.52, 1, .35], [.7, -1, .25]]) {
    const anchor = stem.getPoint(at);
    for (let i = 0; i < leafCount; i++) {
      const u = Math.pow(Math.random(), .8);
      const half = 1.45 * Math.pow(Math.sin(Math.PI * u), .8);
      const s = (Math.random() * 2 - 1) * half;
      const vein = Math.abs(s) < half * .1 ? 1.35 : 1;
      const c = color("#5fcf4d").lerp(color("#2b8a2e"), u).multiplyScalar(vein * rand(.75, 1.05));
      add(
        anchor.x + side * u * 4.4,
        anchor.y + (lift * 4 * u - 2.6 * u * u) + s * .35,
        anchor.z + s,
        c,
        rand(1.1, 1.9),
        .12 + u * .1
      );
    }
  }

  const count = delays.length;
  sunflower.add(pointsFrom({
    position: [new Float32Array(targets), 3],
    aStart: [new Float32Array(starts), 3],
    aColor: [new Float32Array(colors), 3],
    aSize: [new Float32Array(sizes), 1],
    aSeed: [Float32Array.from({ length: count }, Math.random), 1],
    aDelay: [new Float32Array(delays), 1]
  }, flowerMaterial, count));

  // A dark disc gives the seed head body and blocks petals seen through it.
  seedDisc = new THREE.Mesh(
    new THREE.CircleGeometry(SEED_RADIUS * 1.02, 64),
    new THREE.MeshBasicMaterial({ color: 0x160802, transparent: true, opacity: 0 })
  );
  seedDisc.position.z = .02;
  seedDisc.renderOrder = -1;
  sunflower.add(seedDisc);

  sunflower.position.y = HEAD_HEIGHT;
  scene.add(sunflower);
}

/* =========================================================
   ANILLOS DE TEXTO
========================================================= */

const textRings = [];

function buildTextRing({ text, radius, height, speed }) {
  const tile = `${text}   ✦   `;
  const fontSize = 88;
  const measure = document.createElement("canvas").getContext("2d");
  measure.font = `800 ${fontSize}px Cinzel, "Times New Roman", serif`;
  const tileWidth = Math.ceil(measure.measureText(tile).width);

  const canvas = document.createElement("canvas");
  canvas.width = tileWidth;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  ctx.font = measure.font;
  ctx.textBaseline = "middle";
  const gradient = ctx.createLinearGradient(0, 20, 0, 108);
  gradient.addColorStop(0, "#fff4c2");
  gradient.addColorStop(.5, "#ffc93a");
  gradient.addColorStop(1, "#ff9a1a");
  ctx.fillStyle = gradient;
  ctx.shadowColor = "rgba(255,170,20,.9)";
  ctx.shadowBlur = 16;
  ctx.fillText(tile, 0, 66);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();

  // Repeat the phrase as many times as fit without stretching the letters.
  const repeats = Math.max(1, Math.round(2 * Math.PI * radius / (height * tileWidth / 128)));
  const segments = 360;
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let i = 0; i <= segments; i++) {
    const theta = i / segments * Math.PI * 2;
    const u = (1 - i / segments) * repeats;
    for (const [r, v] of [[radius - height / 2, 1], [radius + height / 2, 0]]) {
      positions.push(Math.cos(theta) * r, 0, Math.sin(theta) * r);
      uvs.push(u, v);
    }
    if (i < segments) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);

  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide
  }));
  mesh.position.y = .3;
  scene.add(mesh);
  textRings.push({ mesh, speed });
}

/* =========================================================
   BURBUJAS CON FOTOS
========================================================= */

const bubbles = [];

function loadImage(src) {
  if (!src) return Promise.resolve(null);
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function bubbleTexture(img, emoji = "🌻") {
  const size = 512;
  const r = 206;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  const c = size / 2;

  const halo = ctx.createRadialGradient(c, c, r * .9, c, c, c);
  halo.addColorStop(0, "rgba(255,190,50,.55)");
  halo.addColorStop(1, "rgba(255,120,0,0)");
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.beginPath();
  ctx.arc(c, c, r, 0, Math.PI * 2);
  ctx.clip();
  const bg = ctx.createRadialGradient(c, c * .8, 10, c, c, r);
  bg.addColorStop(0, "#4a2408");
  bg.addColorStop(1, "#120502");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);
  if (img) {
    const scale = Math.max(2 * r / img.width, 2 * r / img.height);
    const w = img.width * scale;
    const h = img.height * scale;
    ctx.drawImage(img, c - w / 2, c - h / 2, w, h);
  } else {
    ctx.font = "220px serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(emoji, c, c + 12);
  }
  // Glass highlight.
  const shine = ctx.createLinearGradient(c - r, c - r, c, c);
  shine.addColorStop(0, "rgba(255,255,255,.35)");
  shine.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = shine;
  ctx.fillRect(0, 0, size, size);
  ctx.restore();

  ctx.lineWidth = 12;
  const rim = ctx.createLinearGradient(0, 0, size, size);
  rim.addColorStop(0, "#fff0b0");
  rim.addColorStop(.5, "#ffc21a");
  rim.addColorStop(1, "#d97a06");
  ctx.strokeStyle = rim;
  ctx.beginPath();
  ctx.arc(c, c, r, 0, Math.PI * 2);
  ctx.stroke();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { texture, dataUrl: img ? img.src : canvas.toDataURL() };
}

async function buildBubbles() {
  const images = await Promise.all(PHOTOS.map(p => loadImage(p.src)));
  const textures = images.map((img, i) => bubbleTexture(img, PHOTOS[i].emoji));
  const count = mobile ? 11 : 16;

  for (let i = 0; i < count; i++) {
    const photo = i % PHOTOS.length;
    const material = new THREE.SpriteMaterial({
      map: textures[photo].texture,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      color: new THREE.Color(.6, .6, .6)
    });
    const sprite = new THREE.Sprite(material);
    const radius = 8 + (i / count) * 20 + rand(-1.5, 1.5);
    const scale = rand(3.2, 4.6);
    sprite.scale.setScalar(scale);
    sprite.userData = {
      image: textures[photo].dataUrl,
      caption: i < PHOTOS.length ? PHOTOS[i].caption : CAPTIONS[i % CAPTIONS.length]
    };
    scene.add(sprite);
    bubbles.push({
      sprite,
      radius,
      angle: i * 2.399963,
      height: rand(1.8, 3.4),
      scale,
      phase: rand(0, Math.PI * 2),
      hover: 0
    });
  }
}

function updateBubbles(time, dt, reveal) {
  for (const b of bubbles) {
    b.angle += dt * (.03 + .12 / (b.radius + 1.5));
    b.sprite.position.set(
      Math.cos(b.angle) * b.radius,
      b.height + Math.sin(time * .7 + b.phase) * .45,
      Math.sin(b.angle) * b.radius
    );
    b.hover += ((b === hoveredBubble ? 1 : 0) - b.hover) * Math.min(1, dt * 10);
    b.sprite.scale.setScalar(b.scale * (1 + b.hover * .22) * (.6 + .4 * reveal));
    b.sprite.material.opacity = reveal;
  }
}

/* =========================================================
   INTRO Y ANIMACIÓN
========================================================= */

const intro = document.getElementById("intro");
const startButton = document.getElementById("startButton");
const portal = document.getElementById("openMessagePortal");
const hint = document.getElementById("hint");
const musicToggle = document.getElementById("musicToggle");
const fullscreenToggle = document.getElementById("fullscreenToggle");
const bgm = document.getElementById("bgm");

let started = false;
let introClock = 0;
let introDone = false;
const cameraFrom = new THREE.Vector3();

function start() {
  if (started) return;
  started = true;
  intro.classList.add("is-gone");
  cameraFrom.copy(camera.position);

  bgm.volume = .7;
  bgm.play().then(() => musicToggle.classList.remove("is-hidden")).catch(() => {});

  if (reduceMotion) introClock = 99;
}

startButton.addEventListener("click", start);

function finishIntro() {
  introDone = true;
  controls.enabled = true;
  controls.update();
  portal.classList.remove("is-hidden");
  hint.classList.add("show");
  setTimeout(() => hint.classList.remove("show"), 6500);
}

function updateIntro(dt) {
  if (!started) return { galaxy: 0, flower: 0, reveal: 0 };
  introClock += dt;
  const t = introClock;

  const galaxy = clamp01(t / 3.6);
  const flower = clamp01((t - 1.4) / 5) * 1.05;
  const reveal = smooth(clamp01((t - 4.2) / 2.2));

  if (!introDone) {
    const k = easeInOut(clamp01(t / 6.8));
    camera.position.lerpVectors(cameraFrom, homePosition(), k);
    camera.lookAt(target);
    if (t >= 6.8) finishIntro();
  }

  return { galaxy, flower, reveal };
}

/* =========================================================
   INTERACCIÓN
========================================================= */

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let hoveredBubble = null;
let downAt = null;

function pick(event) {
  pointer.set(event.clientX / innerWidth * 2 - 1, -(event.clientY / innerHeight) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects([...bubbles.map(b => b.sprite), seedDisc], false);
  return hits[0]?.object ?? null;
}

renderer.domElement.addEventListener("pointerdown", event => {
  downAt = { x: event.clientX, y: event.clientY };
  stage.classList.add("dragging");
});

renderer.domElement.addEventListener("pointermove", event => {
  if (!introDone || event.pointerType === "touch") return;
  const hit = pick(event);
  hoveredBubble = bubbles.find(b => b.sprite === hit) ?? null;
  stage.classList.toggle("pointing", !!hit);
});

renderer.domElement.addEventListener("pointerup", event => {
  stage.classList.remove("dragging");
  if (!introDone || !downAt) return;
  const moved = Math.hypot(event.clientX - downAt.x, event.clientY - downAt.y);
  downAt = null;
  if (moved > 8) return;

  const hit = pick(event);
  if (hit === seedDisc) showMessage();
  else if (hit) openLightbox(hit.userData);
});

const lightbox = document.getElementById("lightbox");
const lightboxImage = document.getElementById("lightboxImage");
const lightboxCaption = document.getElementById("lightboxCaption");

function openLightbox({ image, caption }) {
  lightboxImage.src = image;
  lightboxImage.alt = caption;
  lightboxCaption.textContent = caption;
  lightbox.classList.add("show");
  lightbox.setAttribute("aria-hidden", "false");
}

function closeLightbox() {
  lightbox.classList.remove("show");
  lightbox.setAttribute("aria-hidden", "true");
}

lightbox.addEventListener("click", closeLightbox);

bgm.addEventListener("error", () => musicToggle.classList.add("is-hidden"));

musicToggle.addEventListener("click", () => {
  if (bgm.paused) bgm.play().catch(() => {});
  else bgm.pause();
});
bgm.addEventListener("play", () => {
  musicToggle.classList.remove("is-muted");
  musicToggle.setAttribute("aria-label", "Pausar música");
});
bgm.addEventListener("pause", () => {
  musicToggle.classList.add("is-muted");
  musicToggle.setAttribute("aria-label", "Reanudar música");
});

fullscreenToggle.addEventListener("click", () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.().catch(() => {});
});

/* =========================================================
   CARTA · ESCRITA CON LUZ
   Una pluma de luz escribe la carta fila por fila: cada palabra
   nace dorada cuando la luz pasa, las frases clave se quedan
   doradas y la firma termina con rúbrica y un girasol que florece.
========================================================= */

const finalOverlay = document.getElementById("finalOverlay");
const closeMessage = document.getElementById("closeMessage");
const letterCard = finalOverlay.querySelector(".final-card");
const letterTitle = document.getElementById("finalTitle");
const letterSignature = letterCard.querySelector(".card-signature");

// Seconds. A longer letter is compressed to fit maxTotal (never below minPace).
const LETTER_TIMING = {
  titleAt: .45,
  titleSweep: 1.35,
  afterTitle: .45,
  rowSweep: .42,
  rowSweepFull: .7,
  rowGap: .26,
  paragraphGap: .6,
  wordLead: .08,
  signGap: .24,
  signSweep: 1.9,
  afterglow: 2.4,
  maxTotal: 21,
  minPace: .55
};
const WRITE_EASING = "cubic-bezier(.4, 0, .5, 1)"; // same curve as lightWrite in galaxia.css
const MASK_EDGE = [-.15, 1.15]; // path of the soft mask edge for mask-size: 230%
const KEY_PHRASES = ["flores amarillas", "buscando la luz", "robar corazones", "otro misterio", "Kelly"];
const EMOJI = /\p{Extended_Pictographic}/u;
const TRAILING_EMOJI = /^(.*?)\s*((?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\u200D|\uFE0F)+)$/u;
const SCROLL_KEYS = new Set(["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", " "]);

let messageViewportWidth = innerWidth;
let readingTimers = [];
let penAnimation = null;
let followReading = false;
let titleText = null;
let signatureText = null;
let letterFx = null;

function buildTitle() {
  if (titleText) return titleText;
  const text = letterTitle.textContent.trim();
  titleText = document.createElement("span");
  titleText.className = "title-text";
  titleText.textContent = text;
  const glint = document.createElement("span");
  glint.className = "title-glint";
  glint.setAttribute("aria-hidden", "true");
  glint.textContent = text;
  titleText.append(glint);
  letterTitle.replaceChildren(titleText);
  return titleText;
}

function buildSignature() {
  if (signatureText || !letterSignature) return signatureText;
  const text = letterSignature.textContent.trim();
  const match = text.match(TRAILING_EMOJI);
  const wrap = document.createElement("span");
  wrap.className = "sig-wrap";
  signatureText = document.createElement("span");
  signatureText.className = "sig-text";
  signatureText.textContent = match ? match[1] : text;
  wrap.append(signatureText);

  if (match) {
    const bloom = document.createElement("span");
    bloom.className = "sig-bloom";
    bloom.innerHTML = `<span class="sig-emoji"></span><span class="sig-burst" aria-hidden="true">${"<i></i>".repeat(10)}</span>`;
    bloom.firstChild.textContent = match[2];
    wrap.append(" ", bloom);
  }

  wrap.insertAdjacentHTML("beforeend",
    '<svg class="sig-flourish" viewBox="0 0 240 22" aria-hidden="true" focusable="false">' +
    '<path pathLength="1" d="M4 15 C 46 4, 86 21, 128 12 S 204 3, 236 9"/></svg>');
  letterSignature.replaceChildren(wrap);
  return signatureText;
}

function buildLetterFx() {
  if (letterFx) return letterFx;
  const layer = document.createElement("div");
  layer.className = "letter-fx";
  layer.setAttribute("aria-hidden", "true");
  layer.innerHTML =
    '<div class="letter-afterglow"></div><div class="letter-threads"></div>' +
    '<div class="letter-pen"><b></b><i></i><i></i><i></i></div>';
  letterCard.append(layer);
  letterFx = {
    threads: layer.querySelector(".letter-threads"),
    pen: layer.querySelector(".letter-pen")
  };
  return letterFx;
}

// Every word in span.message-word; real spaces stay between them.
function splitWords(paragraph) {
  const text = paragraph.textContent.trim();
  if (!text) return [];
  const fragment = document.createDocumentFragment();
  const words = text.split(/\s+/).map((part, index) => {
    if (index > 0) fragment.append(" ");
    const word = document.createElement("span");
    word.className = EMOJI.test(part) ? "message-word is-emoji" : "message-word";
    word.textContent = part;
    fragment.append(word);
    return word;
  });
  paragraph.replaceChildren(fragment);
  return words;
}

function keyToken(text) {
  return text.toLocaleLowerCase("es").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
}

// Key phrases stay golden once the light has passed (color only, emoji-safe).
function markKeyWords(words) {
  const tokens = words.map(word => keyToken(word.textContent));
  for (const phrase of KEY_PHRASES) {
    const parts = phrase.split(/\s+/).map(keyToken);
    for (let i = 0; i + parts.length <= tokens.length; i++) {
      if (!parts.every((part, k) => tokens[i + k] === part)) continue;
      for (let k = 0; k < parts.length; k++) words[i + k].classList.add("is-key");
    }
  }
}

// Layout box relative to the card; offsets ignore the card's opening transform.
function boxIn(element) {
  let x = 0;
  let y = 0;
  for (let node = element; node && node !== letterCard; node = node.offsetParent) {
    x += node.offsetLeft;
    y += node.offsetTop;
  }
  return { x, y, w: element.offsetWidth, h: element.offsetHeight };
}

function measureRows(words, paragraph) {
  const tolerance = parseFloat(getComputedStyle(paragraph).lineHeight) / 2 || 12;
  const rows = [];
  let row = null;
  for (const word of words) {
    const box = boxIn(word);
    if (!row || Math.abs(box.y - row.top) > tolerance) {
      row = { top: box.y, bottom: box.y + box.h, left: box.x, right: box.x + box.w, words: [] };
      rows.push(row);
    }
    row.left = Math.min(row.left, box.x);
    row.right = Math.max(row.right, box.x + box.w);
    row.bottom = Math.max(row.bottom, box.y + box.h);
    row.words.push({ word, center: box.x + box.w / 2 });
  }
  return rows;
}

// Title and signature are revealed by a soft mask; the light rides its edge.
function writtenSegment(element, at, sweep, size) {
  const box = boxIn(element);
  return {
    left: box.x + box.w * MASK_EDGE[0],
    right: box.x + box.w * MASK_EDGE[1],
    top: box.y,
    bottom: box.y + box.h,
    y: box.y + box.h / 2,
    at,
    sweep,
    size,
    easing: WRITE_EASING
  };
}

// One keyframe track for the whole letter: glide along a row, fade, jump, repeat.
function penFrames(segments, total) {
  const frames = [];
  let last = 0;
  const key = (time, x, y, scale, opacity, easing = "linear") => {
    last = Math.min(1, Math.max(last, time / total));
    frames.push({
      offset: last,
      transform: `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${scale})`,
      opacity,
      easing
    });
  };

  key(0, segments[0].left - 14, segments[0].y, segments[0].size * .7, 0);
  segments.forEach((seg, index) => {
    const previous = segments[index - 1];
    const next = segments[index + 1];
    const fadeIn = Math.min(.16, (seg.at - (previous ? previous.at + previous.sweep : 0)) * .45);
    const fadeOut = Math.min(.24, ((next ? next.at : total) - seg.at - seg.sweep) * .5);
    key(seg.at - fadeIn, seg.left - 14, seg.y, seg.size * .7, 0, "ease-out");
    key(seg.at, seg.left, seg.y, seg.size, 1, seg.easing);
    key(seg.at + seg.sweep, seg.right, seg.y, seg.size, 1, "ease-in");
    key(seg.at + seg.sweep + fadeOut, seg.right + 18, seg.y, seg.size * .5, 0);
  });
  const end = segments[segments.length - 1];
  key(total, end.right + 18, end.y, end.size * .5, 0);
  return frames;
}

function readingLater(seconds, callback) {
  readingTimers.push(setTimeout(callback, seconds * 1000));
}

// Keep the line being written in view, until the reader scrolls on their own.
function followLine(top, bottom) {
  if (!followReading) return;
  const view = finalOverlay.clientHeight;
  const cardTop = letterCard.offsetTop;
  if (cardTop + bottom <= finalOverlay.scrollTop + view * .72) return;
  finalOverlay.scrollTo({ top: cardTop + top - view * .42, behavior: "smooth" });
}

function stopReading() {
  readingTimers.forEach(clearTimeout);
  readingTimers = [];
  penAnimation?.cancel();
  penAnimation = null;
  followReading = false;
}

function prepareMessageLines() {
  stopReading();
  finalOverlay.classList.remove("is-reading", "has-read");
  messageViewportWidth = innerWidth;
  if (reduceMotion) return;

  const T = LETTER_TIMING;
  const title = buildTitle();
  const signature = buildSignature();
  const fx = buildLetterFx();
  const paragraphs = [...letterCard.querySelectorAll("p:not(.card-signature)")];
  const paragraphWords = paragraphs.map(splitWords);
  markKeyWords(paragraphWords.flat());

  // Timeline in natural seconds. Reading layout here also restarts the CSS animations
  // of the elements that persist between openings (title, stars, signature).
  const segments = [writtenSegment(title, T.titleAt, T.titleSweep, 1.35)];
  let clock = T.titleAt + T.titleSweep + T.afterTitle;
  const fullWidth = Math.max(1, ...paragraphs.map(paragraph => paragraph.clientWidth));

  paragraphWords.forEach((words, index) => {
    if (!words.length) return;
    for (const row of measureRows(words, paragraphs[index])) {
      const sweep = T.rowSweep + T.rowSweepFull * Math.min(1, (row.right - row.left) / fullWidth);
      segments.push({
        ...row,
        y: row.top + (row.bottom - row.top) * .55,
        at: clock,
        sweep,
        size: 1,
        easing: "linear",
        isRow: true
      });
      clock += sweep + T.rowGap;
    }
    clock += T.paragraphGap;
  });

  let signSegment = null;
  if (signature) {
    clock += T.signGap;
    signSegment = writtenSegment(signature, clock, T.signSweep, .85);
    segments.push(signSegment);
    clock += T.signSweep;
  }

  const flourishAt = clock - .35;
  const bloomAt = clock + .1;
  const afterglowAt = bloomAt + .3;
  // The afterglow (and the has-read cleanup after it) keeps its real length.
  const pace = Math.max(T.minPace, Math.min(1, (T.maxTotal - T.afterglow) / afterglowAt));
  const total = afterglowAt * pace + T.afterglow + .1;
  const sec = value => `${value.toFixed(3)}s`;
  const close = boxIn(closeMessage);

  for (const seg of segments) {
    seg.at *= pace;
    seg.sweep *= pace;
  }

  const rows = segments.filter(seg => seg.isRow);
  for (const row of rows) {
    const width = Math.max(1, row.right - row.left);
    for (const { word, center } of row.words) {
      const reach = row.at + (center - row.left) / width * row.sweep;
      word.style.setProperty("--line-delay", sec(Math.max(0, reach - T.wordLead * pace)));
    }
  }

  fx.threads.replaceChildren(...rows.map(row => {
    const thread = document.createElement("span");
    thread.className = "letter-thread";
    thread.style.cssText =
      `left:${row.left}px;top:${row.bottom - 3}px;width:${row.right - row.left}px;` +
      `--at:${sec(row.at)};--sweep:${sec(row.sweep)}`;
    return thread;
  }));

  const [titleSegment] = segments;
  const moments = {
    "--title-at": titleSegment.at,
    "--title-dur": titleSegment.sweep,
    "--glint-at": titleSegment.at + titleSegment.sweep + .2,
    "--sign-at": signSegment ? signSegment.at : 0,
    "--sign-dur": signSegment ? signSegment.sweep : 0,
    "--flourish-at": flourishAt * pace,
    "--bloom-at": bloomAt * pace,
    "--afterglow-at": afterglowAt * pace
  };
  for (const [name, value] of Object.entries(moments)) {
    letterCard.style.setProperty(name, sec(value));
  }

  finalOverlay.classList.add("is-reading");
  penAnimation = fx.pen.animate(penFrames(segments, total), { duration: total * 1000, fill: "forwards" });

  followReading = true;
  for (const seg of segments.slice(1)) {
    const bottom = seg === signSegment ? Math.max(seg.bottom, close.y + close.h + 16) : seg.bottom;
    readingLater(seg.at, () => followLine(seg.top, bottom));
  }
  readingLater(total, () => finalOverlay.classList.add("has-read"));
}

function showMessage() {
  prepareMessageLines();
  finalOverlay.scrollTop = 0;
  finalOverlay.classList.add("show");
  finalOverlay.setAttribute("aria-hidden", "false");
}

function hideMessage() {
  stopReading();
  finalOverlay.classList.remove("show");
  finalOverlay.setAttribute("aria-hidden", "true");
}

portal.addEventListener("click", showMessage);
closeMessage.addEventListener("click", hideMessage);
finalOverlay.addEventListener("click", event => {
  if (event.target === finalOverlay) hideMessage();
});

// The reader takes over: stop following the light.
for (const type of ["wheel", "touchstart", "pointerdown"]) {
  finalOverlay.addEventListener(type, () => { followReading = false; }, { passive: true });
}

addEventListener("keydown", event => {
  if (SCROLL_KEYS.has(event.key)) followReading = false;
  if (event.key !== "Escape") return;
  hideMessage();
  closeLightbox();
});

// A new width reflows the rows: show the rest of the letter instead of replaying.
// (Registered before the LOOP resize handler, which then finds nothing to do.)
addEventListener("resize", () => {
  if (innerWidth === messageViewportWidth) return;
  messageViewportWidth = innerWidth;
  stopReading();
  finalOverlay.classList.remove("is-reading", "has-read");
});

/* =========================================================
   LOOP
========================================================= */

addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  bloom.resolution.set(innerWidth, innerHeight);
  if (innerWidth !== messageViewportWidth) {
    finalOverlay.classList.remove("is-reading");
    messageViewportWidth = innerWidth;
  }
});

const clock = new THREE.Clock();
const flowerFacing = { value: 0 };

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), .05);
  if (document.hidden || finalOverlay.classList.contains("show")) return;

  const motion = reduceMotion ? 0 : dt;
  shared.uTime.value += motion;
  const time = shared.uTime.value;

  const { galaxy, flower, reveal } = updateIntro(dt);
  for (const material of galaxyMaterials) material.uniforms.uIntro.value = Math.max(galaxy, .02);
  flowerMaterial.uniforms.uProgress.value = flower;
  seedDisc.material.opacity = smooth(clamp01((flower - .5) / .4));

  // The flower turns to face the viewer, as a sunflower follows the sun.
  const azimuth = Math.atan2(camera.position.x - sunflower.position.x, camera.position.z - sunflower.position.z);
  let delta = azimuth - flowerFacing.value;
  delta = Math.atan2(Math.sin(delta), Math.cos(delta));
  flowerFacing.value += delta * Math.min(1, dt * 1.6);
  sunflower.rotation.set(0, flowerFacing.value, Math.sin(time * .5) * .03);

  for (const ring of textRings) {
    ring.mesh.rotation.y += motion * ring.speed;
    ring.mesh.material.opacity = reveal * .85;
  }
  updateBubbles(time, motion, reveal);

  if (introDone) controls.update();
  composer.render();
}

/* =========================================================
   INICIO
========================================================= */

buildSky();
buildGalaxy();
buildSunflower();
animate();

// Wait briefly for the display font so the rings do not bake in a fallback.
Promise.race([
  document.fonts.load('800 88px "Cinzel"'),
  new Promise(resolve => setTimeout(resolve, 2500))
]).finally(() => RING_TEXTS.forEach(buildTextRing));

buildBubbles();
