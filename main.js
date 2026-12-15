import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// =========================================================================
// 1. CONFIGURATION & SIMULATION STATE
// =========================================================================
const CONFIG = {
  trackWidth: 16.5,
  shoulderWidth: 3.4,
  samples: 440,
  substeps: 4,
  gravity: 9.81,
  carMass: 1485,          // Ferrari 458 Italia curb weight (kg)
  wheelbase: 2.65,        // m
  cgHeight: 0.43,         // m
  dragCoeff: 0.33,
  frontalArea: 2.04,
  downforceCoeff: 0.44,
  airDensity: 1.225,
  maxSteerAngle: 0.52,
  maxBrakeForce: 21000,
  finalDrive: 3.85,
  wheelRadius: 0.34,
  gearRatios: [-3.15, 0, 3.08, 2.18, 1.63, 1.29, 1.03, 0.84, 0.69], // 7-speed DCT + R + N
  idleRPM: 1050,
  redlineRPM: 9000,       // Naturally aspirated 4.5L V8 9,000 RPM screamer!
  maxRPM: 9250
};

const state = {
  paused: false,
  cameraMode: 0, // 0: Chase, 1: Cockpit, 2: Hood, 3: Bumper, 4: Orbit Photo Cam
  cameraNames: ['Chase', 'Cockpit', 'Hood', 'Bumper', 'Orbit'],
  timeMode: 0,   // 0: Venice Sunset, 1: Blouberg Daylight, 2: Midnight
  timeNames: ['Venice Sunset', 'Daylight', 'Midnight'],
  wetWeather: false,
  bloomEnabled: true,
  manualTrans: false,
  absEnabled: true,
  tcsEnabled: true,
  trafficEnabled: true,
  headlightsOn: false,
  audioEnabled: false,
  audioInitialized: false,
  hasInteracted: false,
  touchVisible: false,

  lap: 1,
  lapStartTime: 0,
  currentLapTime: 0,
  bestLapTime: null,
  lastTrackT: 0,
  passedHalfway: false,
  driftScore: 0,
  currentDriftPts: 0,
  driftAngleDeg: 0,
  orbitAngle: 0.6,

  keys: { throttle: 0, brake: 0, left: 0, right: 0, handbrake: 0 }
};

try {
  const saved = localStorage.getItem('apex_gt_pr_best');
  if (saved) state.bestLapTime = parseFloat(saved);
} catch (e) {}

const car = {
  x: 0, y: 0, z: 0,
  vx: 0, vz: 0,
  heading: 0,
  yawRate: 0,
  steerAngle: 0,
  wheelSpin: 0,
  speed: 0,
  speedKmh: 0,
  rpm: CONFIG.idleRPM,
  gear: 2, // 1st gear
  shiftTimer: 0,
  throttle: 0,
  brake: 0,
  handbrake: 0,
  boost: 0,
  absActive: false,
  tcsActive: false,
  onRoad: true,
  pitch: 0,
  roll: 0,
  latG: 0,
  longG: 0,
  rearSlip: 0,
  frontSlip: 0,
  backfireTimer: 0,
  trackT: 0
};

const loadStatusEl = document.getElementById('load-status');
const loadFillEl = document.getElementById('load-fill');
function setProgress(pct, msg) {
  loadFillEl.style.width = pct + '%';
  if (msg) loadStatusEl.textContent = msg;
}

// =========================================================================
// 2. RENDERER, SCENE, POST-PROCESSING (HDR + BLOOM)
// =========================================================================
const container = document.getElementById('canvas-container');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.12, 2200);

// Post-processing Composer with UnrealBloomPass
const composer = new EffectComposer(renderer);
const renderPass = new RenderPass(scene, camera);
composer.addPass(renderPass);

const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.34, // strength (subtle photorealistic optical glow)
  0.55, // radius
  0.88  // threshold (only bright speculars, sun, headlights & brake lights bloom)
);
composer.addPass(bloomPass);

const outputPass = new OutputPass();
composer.addPass(outputPass);

// Lights
const hemiLight = new THREE.HemisphereLight(0xffdfb8, 0x2b3528, 0.65);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xffcb8c, 2.4);
sunLight.castShadow = true;
sunLight.shadow.mapSize.width = 2048;
sunLight.shadow.mapSize.height = 2048;
sunLight.shadow.camera.near = 4;
sunLight.shadow.camera.far = 260;
const dShadow = 52;
sunLight.shadow.camera.left = -dShadow;
sunLight.shadow.camera.right = dShadow;
sunLight.shadow.camera.top = dShadow;
sunLight.shadow.camera.bottom = -dShadow;
sunLight.shadow.bias = -0.0004;
scene.add(sunLight);
scene.add(sunLight.target);

// =========================================================================
// 3. PBR TEXTURES & HDRI ENVIRONMENT MAPS
// =========================================================================
const texLoader = new THREE.TextureLoader();
const maxAniso = renderer.capabilities.getMaxAnisotropy();

function loadPBRTex(url, isColor, repeatX = 1, repeatY = 1) {
  const t = texLoader.load(url);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.anisotropy = Math.min(16, maxAniso);
  if (isColor) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const asphaltAlbedo = loadPBRTex('./assets/textures/asphalt_albedo.jpg', true, 1, 1);
const asphaltNormal = loadPBRTex('./assets/textures/asphalt_normal.jpg', false, 1, 1);
const asphaltRoughDry = loadPBRTex('./assets/textures/asphalt_roughness_dry.jpg', false, 1, 1);
const asphaltRoughWet = loadPBRTex('./assets/textures/asphalt_roughness_wet.jpg', false, 1, 1);

const grassAlbedo = loadPBRTex('./assets/textures/grass_albedo.jpg', true, 120, 120);
const grassNormal = loadPBRTex('./assets/textures/grass_normal.jpg', false, 120, 120);

function createKerbTexture() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#c81e1e';
  ctx.fillRect(0, 0, 64, 128);
  ctx.fillStyle = '#eceff4';
  ctx.fillRect(0, 128, 64, 128);
  ctx.fillStyle = 'rgba(0,0,0,0.14)';
  for (let y = 0; y < 256; y += 6) ctx.fillRect(0, y, 64, 2);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(8, maxAniso);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createStartLineTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const ctx = c.getContext('2d');
  const sq = 16;
  for (let y = 0; y < 64; y += sq) {
    for (let x = 0; x < 256; x += sq) {
      ctx.fillStyle = ((x / sq + y / sq) % 2 === 0) ? '#f1f5f9' : '#111827';
      ctx.fillRect(x, y, sq, sq);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// HDRI Loader & Cache
const rgbeLoader = new RGBELoader();
const hdrCache = {};
const HDR_PRESETS = [
  {
    name: 'Venice Sunset',
    file: './assets/hdr/venice_sunset_1k.hdr',
    sunCol: 0xffc682, sunInt: 2.5, sunPos: [110, 36, -135],
    hemiSky: 0xffd7a8, hemiGround: 0x2a2f28, hemiInt: 0.65,
    fogCol: 0xc9926d, fogDensity: 0.0012, exposure: 1.04,
    lampGlow: 0.8, autoLights: false
  },
  {
    name: 'Daylight',
    file: './assets/hdr/blouberg_sunrise_2_1k.hdr',
    sunCol: 0xfff8eb, sunInt: 2.8, sunPos: [80, 145, 70],
    hemiSky: 0xdbeeff, hemiGround: 0x3b4836, hemiInt: 0.85,
    fogCol: 0xb6cde0, fogDensity: 0.0008, exposure: 0.96,
    lampGlow: 0.0, autoLights: false
  },
  {
    name: 'Midnight',
    file: './assets/hdr/moonless_golf_1k.hdr',
    sunCol: 0x7c9ad9, sunInt: 0.45, sunPos: [-80, 95, 85],
    hemiSky: 0x1d2b4f, hemiGround: 0x070a12, hemiInt: 0.4,
    fogCol: 0x091020, fogDensity: 0.0022, exposure: 1.15,
    lampGlow: 4.5, autoLights: true
  }
];

const streetLampMats = [];

async function applyTimeOfDay(mode) {
  state.timeMode = mode;
  const p = HDR_PRESETS[mode];
  document.getElementById('btn-time').textContent = p.name;

  sunLight.color.setHex(p.sunCol);
  sunLight.intensity = p.sunInt;
  hemiLight.color.setHex(p.hemiSky);
  hemiLight.groundColor.setHex(p.hemiGround);
  hemiLight.intensity = p.hemiInt;
  scene.fog = new THREE.FogExp2(p.fogCol, p.fogDensity);
  renderer.toneMappingExposure = p.exposure;
  streetLampMats.forEach(m => { m.emissiveIntensity = p.lampGlow; });
  setHeadlights(p.autoLights);

  if (hdrCache[p.file]) {
    scene.environment = hdrCache[p.file];
    scene.background = hdrCache[p.file];
    return;
  }

  return new Promise((resolve) => {
    rgbeLoader.load(p.file, (tex) => {
      tex.mapping = THREE.EquirectangularReflectionMapping;
      hdrCache[p.file] = tex;
      if (state.timeMode === mode) {
        scene.environment = tex;
        scene.background = tex;
        scene.backgroundBlurriness = 0.02;
      }
      resolve();
    }, undefined, () => resolve());
  });
}

// =========================================================================
// 4. CIRCUIT SPLINE & PHOTOREALISTIC TRACK WORLD
// =========================================================================
const controlPts = [
  new THREE.Vector3(0, 0, 0),
  new THREE.Vector3(0, 0, 175),
  new THREE.Vector3(26, 2.8, 315),
  new THREE.Vector3(128, 7.0, 415),
  new THREE.Vector3(270, 9.5, 430),
  new THREE.Vector3(390, 5.2, 358),
  new THREE.Vector3(420, 2.0, 222),
  new THREE.Vector3(322, 0.5, 112),
  new THREE.Vector3(370, 3.2, -36),
  new THREE.Vector3(455, 8.0, -182),
  new THREE.Vector3(380, 10.5, -330),
  new THREE.Vector3(218, 6.2, -354),
  new THREE.Vector3(96, 2.6, -264),
  new THREE.Vector3(16, 0.5, -168)
];

const trackCurve = new THREE.CatmullRomCurve3(controlPts, true, 'catmullrom', 0.5);
const trackLength = trackCurve.getLength();
const trackSamples = [];

for (let i = 0; i < CONFIG.samples; i++) {
  const t = i / CONFIG.samples;
  const pos = trackCurve.getPointAt(t);
  const tangent = trackCurve.getTangentAt(t).normalize();
  const right = new THREE.Vector3().crossVectors(tangent, new THREE.Vector3(0, 1, 0)).normalize();
  trackSamples.push({ t, pos, tangent, right });
}

function sampleTrackClosest(wx, wz, hintT) {
  let bestIdx = 0;
  let bestDistSq = Infinity;
  const N = trackSamples.length;
  const startIdx = Math.floor(((hintT % 1) + 1) % 1 * N);
  const searchRadius = 28;
  for (let offset = -searchRadius; offset <= searchRadius; offset++) {
    const idx = (startIdx + offset + N) % N;
    const p = trackSamples[idx].pos;
    const dx = wx - p.x;
    const dz = wz - p.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestDistSq) { bestDistSq = d2; bestIdx = idx; }
  }
  if (bestDistSq > 1600) {
    for (let i = 0; i < N; i++) {
      const p = trackSamples[i].pos;
      const dx = wx - p.x;
      const dz = wz - p.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) { bestDistSq = d2; bestIdx = i; }
    }
  }
  const s = trackSamples[bestIdx];
  const sNext = trackSamples[(bestIdx + 1) % N];
  const segX = sNext.pos.x - s.pos.x;
  const segZ = sNext.pos.z - s.pos.z;
  const segLenSq = segX * segX + segZ * segZ || 1;
  const proj = Math.max(0, Math.min(1, ((wx - s.pos.x) * segX + (wz - s.pos.z) * segZ) / segLenSq));
  const cx = s.pos.x + segX * proj;
  const cy = s.pos.y + (sNext.pos.y - s.pos.y) * proj;
  const cz = s.pos.z + segZ * proj;
  const lateral = (wx - cx) * s.right.x + (wz - cz) * s.right.z;

  return { t: (bestIdx + proj) / N, y: cy, lateral, dist: Math.abs(lateral), centerX: cx, centerZ: cz, tangent: s.tangent, right: s.right };
}

let roadMat;

function buildWorld() {
  const N = CONFIG.samples;
  const halfW = CONFIG.trackWidth * 0.5;
  const kerbW = 1.4;

  const roadPos = [], roadUv = [], roadIdx = [];
  const kerbPos = [], kerbUv = [], kerbIdx = [];
  const railPos = [], railIdx = [];
  let distAccum = 0;

  for (let i = 0; i <= N; i++) {
    const s = trackSamples[i % N];
    if (i > 0) distAccum += s.pos.distanceTo(trackSamples[(i - 1) % N].pos);
    const vCoord = distAccum / 15.0;

    const pL = s.pos.clone().addScaledVector(s.right, -halfW);
    const pR = s.pos.clone().addScaledVector(s.right, halfW);
    roadPos.push(pL.x, pL.y + 0.04, pL.z, pR.x, pR.y + 0.04, pR.z);
    roadUv.push(0, vCoord, 1, vCoord);

    const kLOut = s.pos.clone().addScaledVector(s.right, -(halfW + kerbW));
    const kROut = s.pos.clone().addScaledVector(s.right, halfW + kerbW);
    kerbPos.push(
      kLOut.x, kLOut.y + 0.09, kLOut.z, pL.x, pL.y + 0.05, pL.z,
      pR.x, pR.y + 0.05, pR.z, kROut.x, kROut.y + 0.09, kROut.z
    );
    const kv = distAccum / 4.0;
    kerbUv.push(0, kv, 1, kv, 0, kv, 1, kv);

    const railDist = halfW + CONFIG.shoulderWidth + 1.5;
    const rL = s.pos.clone().addScaledVector(s.right, -railDist);
    const rR = s.pos.clone().addScaledVector(s.right, railDist);
    railPos.push(
      rL.x, rL.y + 0.15, rL.z, rL.x, rL.y + 0.92, rL.z,
      rR.x, rR.y + 0.15, rR.z, rR.x, rR.y + 0.92, rR.z
    );

    if (i < N) {
      const b = i * 2;
      roadIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      const kb = i * 4;
      kerbIdx.push(kb, kb + 1, kb + 4, kb + 1, kb + 5, kb + 4);
      kerbIdx.push(kb + 2, kb + 3, kb + 6, kb + 3, kb + 7, kb + 6);
      const rb = i * 4;
      railIdx.push(rb, rb + 1, rb + 4, rb + 1, rb + 5, rb + 4);
      railIdx.push(rb + 2, rb + 6, rb + 3, rb + 3, rb + 6, rb + 7);
    }
  }

  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPos, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUv, 2));
  roadGeo.setIndex(roadIdx);
  roadGeo.computeVertexNormals();

  roadMat = new THREE.MeshStandardMaterial({
    map: asphaltAlbedo,
    normalMap: asphaltNormal,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: asphaltRoughDry,
    roughness: 1.0,
    metalness: 0.08,
    envMapIntensity: 1.25
  });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  scene.add(roadMesh);

  const kerbGeo = new THREE.BufferGeometry();
  kerbGeo.setAttribute('position', new THREE.Float32BufferAttribute(kerbPos, 3));
  kerbGeo.setAttribute('uv', new THREE.Float32BufferAttribute(kerbUv, 2));
  kerbGeo.setIndex(kerbIdx);
  kerbGeo.computeVertexNormals();
  const kerbMesh = new THREE.Mesh(kerbGeo, new THREE.MeshStandardMaterial({ map: createKerbTexture(), roughness: 0.72 }));
  kerbMesh.receiveShadow = true;
  scene.add(kerbMesh);

  const railGeo = new THREE.BufferGeometry();
  railGeo.setAttribute('position', new THREE.Float32BufferAttribute(railPos, 3));
  railGeo.setIndex(railIdx);
  railGeo.computeVertexNormals();
  const railMesh = new THREE.Mesh(railGeo, new THREE.MeshStandardMaterial({
    color: 0xaab2bf, metalness: 0.82, roughness: 0.28, side: THREE.DoubleSide
  }));
  railMesh.castShadow = true;
  railMesh.receiveShadow = true;
  scene.add(railMesh);

  // Start / Finish Line & Gantry
  const s0 = trackSamples[0];
  const startPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(CONFIG.trackWidth - 0.8, 3.2),
    new THREE.MeshStandardMaterial({ map: createStartLineTexture(), roughness: 0.65 })
  );
  startPlane.rotation.x = -Math.PI / 2;
  startPlane.position.set(s0.pos.x, s0.pos.y + 0.07, s0.pos.z);
  startPlane.rotation.z = -Math.atan2(s0.tangent.x, s0.tangent.z);
  startPlane.receiveShadow = true;
  scene.add(startPlane);

  const gantryGroup = new THREE.Group();
  const pillarMat = new THREE.MeshStandardMaterial({ color: 0x1e2430, metalness: 0.75, roughness: 0.3 });
  const pLeft = new THREE.Mesh(new THREE.BoxGeometry(1.1, 9.6, 1.1), pillarMat);
  pLeft.position.set(-(halfW + 2.0), 4.8, 0); pLeft.castShadow = true;
  const pRight = new THREE.Mesh(new THREE.BoxGeometry(1.1, 9.6, 1.1), pillarMat);
  pRight.position.set(halfW + 2.0, 4.8, 0); pRight.castShadow = true;
  const beam = new THREE.Mesh(new THREE.BoxGeometry(CONFIG.trackWidth + 5.6, 2.2, 1.4), new THREE.MeshStandardMaterial({ color: 0x10141c, metalness: 0.6, roughness: 0.3 }));
  beam.position.set(0, 8.9, 0); beam.castShadow = true;
  const ledStrip = new THREE.Mesh(new THREE.BoxGeometry(CONFIG.trackWidth + 5.65, 0.24, 1.46), new THREE.MeshStandardMaterial({ color: 0xff2222, emissive: 0xff2222, emissiveIntensity: 2.2 }));
  ledStrip.position.set(0, 7.95, 0);
  gantryGroup.add(pLeft, pRight, beam, ledStrip);
  gantryGroup.position.copy(s0.pos);
  gantryGroup.rotation.y = Math.atan2(s0.tangent.x, s0.tangent.z);
  scene.add(gantryGroup);

  // Terrain Ground with PBR Alpine Grass
  const groundGeo = new THREE.PlaneGeometry(2400, 2400, 108, 108);
  groundGeo.rotateX(-Math.PI / 2);
  const gPos = groundGeo.attributes.position;
  for (let i = 0; i < gPos.count; i++) {
    const gx = gPos.getX(i), gz = gPos.getZ(i);
    const info = sampleTrackClosest(gx, gz, 0);
    if (info.dist < 28) {
      const blend = Math.max(0, Math.min(1, (info.dist - 12) / 16));
      const hill = (Math.sin(gx * 0.012) * Math.cos(gz * 0.012) * 5.5) * blend;
      gPos.setY(i, info.y - 0.14 + hill);
    } else {
      const distC = Math.hypot(gx - 200, gz - 20);
      const rim = Math.max(0, (distC - 460) * 0.2);
      const noise = Math.sin(gx * 0.01) * Math.cos(gz * 0.012) * 16 + Math.sin(gx * 0.026 + gz * 0.02) * 5;
      gPos.setY(i, Math.max(-1.5, noise + rim));
    }
  }
  groundGeo.computeVertexNormals();
  const groundMesh = new THREE.Mesh(groundGeo, new THREE.MeshStandardMaterial({
    map: grassAlbedo,
    normalMap: grassNormal,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.94,
    metalness: 0.0
  }));
  groundMesh.receiveShadow = true;
  scene.add(groundMesh);

  // Multi-Tier Realistic Alpine Pine Trees (Instanced)
  const treePositions = [];
  for (let i = 0; i < 280; i++) {
    const s = trackSamples[Math.floor((i / 280) * CONFIG.samples)];
    const side = (i % 2 === 0 ? 1 : -1);
    const offset = CONFIG.trackWidth * 0.5 + 10 + (i * 19 % 34);
    const tx = s.pos.x + s.right.x * side * offset;
    const tz = s.pos.z + s.right.z * side * offset;
    const check = sampleTrackClosest(tx, tz, s.t);
    if (check.dist > CONFIG.trackWidth * 0.5 + 8.0) {
      treePositions.push({ x: tx, y: check.y - 0.2, z: tz, scale: 0.8 + ((i * 37) % 10) * 0.07 });
    }
  }

  const trunkInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.24, 0.42, 3.6, 7), new THREE.MeshStandardMaterial({ color: 0x3f2d1d, roughness: 0.95 }), treePositions.length);
  const tier1Inst = new THREE.InstancedMesh(new THREE.ConeGeometry(2.9, 5.4, 8), new THREE.MeshStandardMaterial({ color: 0x1f3a22, roughness: 0.88 }), treePositions.length);
  const tier2Inst = new THREE.InstancedMesh(new THREE.ConeGeometry(2.2, 4.6, 8), new THREE.MeshStandardMaterial({ color: 0x264628, roughness: 0.86 }), treePositions.length);
  const tier3Inst = new THREE.InstancedMesh(new THREE.ConeGeometry(1.4, 3.6, 8), new THREE.MeshStandardMaterial({ color: 0x2c522e, roughness: 0.84 }), treePositions.length);
  trunkInst.castShadow = tier1Inst.castShadow = tier2Inst.castShadow = true;

  const dummy = new THREE.Object3D();
  treePositions.forEach((tp, idx) => {
    dummy.rotation.y = idx * 1.7;
    dummy.scale.setScalar(tp.scale);
    dummy.position.set(tp.x, tp.y + 1.8 * tp.scale, tp.z); dummy.updateMatrix(); trunkInst.setMatrixAt(idx, dummy.matrix);
    dummy.position.set(tp.x, tp.y + 4.8 * tp.scale, tp.z); dummy.updateMatrix(); tier1Inst.setMatrixAt(idx, dummy.matrix);
    dummy.position.set(tp.x, tp.y + 7.4 * tp.scale, tp.z); dummy.updateMatrix(); tier2Inst.setMatrixAt(idx, dummy.matrix);
    dummy.position.set(tp.x, tp.y + 9.6 * tp.scale, tp.z); dummy.updateMatrix(); tier3Inst.setMatrixAt(idx, dummy.matrix);
  });
  scene.add(trunkInst, tier1Inst, tier2Inst, tier3Inst);

  // Streetlamps with Bloom Bulbs
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x2b313d, metalness: 0.8, roughness: 0.3 });
  const bulbMat = new THREE.MeshStandardMaterial({ color: 0xfff5e4, emissive: 0xffb85c, emissiveIntensity: 0.8 });
  streetLampMats.push(bulbMat);
  const poleGeo = new THREE.CylinderGeometry(0.09, 0.13, 7.8, 6);
  const armGeo = new THREE.BoxGeometry(2.3, 0.12, 0.12);
  const bulbGeo = new THREE.BoxGeometry(0.8, 0.14, 0.34);

  for (let i = 0; i < CONFIG.samples; i += 14) {
    const s = trackSamples[i];
    const side = (i % 28 === 0) ? 1 : -1;
    const dist = CONFIG.trackWidth * 0.5 + CONFIG.shoulderWidth + 2.2;
    const g = new THREE.Group();
    const pole = new THREE.Mesh(poleGeo, poleMat); pole.position.y = 3.9;
    const arm = new THREE.Mesh(armGeo, poleMat); arm.position.set(-side * 1.05, 7.7, 0);
    const bulb = new THREE.Mesh(bulbGeo, bulbMat); bulb.position.set(-side * 1.9, 7.58, 0);
    g.add(pole, arm, bulb);
    g.position.set(s.pos.x + s.right.x * side * dist, s.pos.y, s.pos.z + s.right.z * side * dist);
    g.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);
    scene.add(g);
  }

  // Grandstand at Start/Finish
  const standGroup = new THREE.Group();
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.88 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x151c28, metalness: 0.6, roughness: 0.35 });
  for (let tier = 0; tier < 5; tier++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.85, 44), concreteMat);
    step.position.set(tier * 1.45, tier * 0.82 + 0.5, 0);
    step.castShadow = true; step.receiveShadow = true;
    standGroup.add(step);
  }
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(10, 0.36, 46), roofMat);
  canopy.position.set(3.4, 8.4, 0); canopy.rotation.z = -0.14; canopy.castShadow = true;
  standGroup.add(canopy);
  standGroup.position.set(CONFIG.trackWidth * 0.5 + 11.5, 0, 28);
  scene.add(standGroup);
}

buildWorld();

// =========================================================================
// 5. STUDIO-GRADE FERRARI 458 ITALIA (GLB + PBR MATERIALS)
// =========================================================================
const carRoot = new THREE.Group();
const carBodyGroup = new THREE.Group();
carRoot.add(carBodyGroup);
scene.add(carRoot);

const bodyPaintMat = new THREE.MeshPhysicalMaterial({
  color: 0xb9121b,
  metalness: 0.68,
  roughness: 0.16,
  clearcoat: 1.0,
  clearcoatRoughness: 0.04,
  envMapIntensity: 1.75
});

const glassMat = new THREE.MeshPhysicalMaterial({
  color: 0x0b121c,
  metalness: 0.15,
  roughness: 0.05,
  transparent: true,
  opacity: 0.58,
  clearcoat: 1.0,
  envMapIntensity: 1.8
});

const taillightMat = new THREE.MeshStandardMaterial({
  color: 0xb91c1c,
  emissive: 0xff1e1e,
  emissiveIntensity: 0.8,
  roughness: 0.15,
  metalness: 0.2
});

const headlightLensMat = new THREE.MeshStandardMaterial({
  color: 0xffffff,
  emissive: 0xeef8ff,
  emissiveIntensity: 1.2,
  roughness: 0.1
});

// Real Headlight SpotLights
const headSpotL = new THREE.SpotLight(0xf6f9ff, 0, 115, Math.PI / 5.2, 0.45, 1.25);
headSpotL.position.set(-0.68, 0.64, 2.05);
headSpotL.target.position.set(-0.9, 0.05, 24);
carBodyGroup.add(headSpotL, headSpotL.target);

const headSpotR = new THREE.SpotLight(0xf6f9ff, 0, 115, Math.PI / 5.2, 0.45, 1.25);
headSpotR.position.set(0.68, 0.64, 2.05);
headSpotR.target.position.set(0.9, 0.05, 24);
carBodyGroup.add(headSpotR, headSpotR.target);

// Exhaust Backfire Flashes (centered triple exhaust of Ferrari 458!)
const flameMat = new THREE.MeshBasicMaterial({ color: 0x60a5fa, transparent: true, opacity: 0.0 });
[-0.14, 0, 0.14].forEach(x => {
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.45, 8), flameMat);
  flame.rotation.x = -Math.PI / 2;
  flame.position.set(x, 0.34, -2.35);
  carBodyGroup.add(flame);
});

// Ferrari model references
let ferrariWheelsSpin = [];
let ferrariSteerPivots = [];
let ferrariSteeringWheel = null;

function loadFerrariModel() {
  return new Promise((resolve) => {
    setProgress(35, 'Decoding Ferrari 458 Italia 3D Mesh...');
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath('./assets/draco/');

    const gltfLoader = new GLTFLoader();
    gltfLoader.setDRACOLoader(dracoLoader);

    gltfLoader.load('./assets/ferrari.glb', (gltf) => {
      const model = gltf.scene.children[0];
      // Ferrari GLB faces -Z by default; rotate PI around Y so it faces +Z cleanly!
      model.rotation.y = Math.PI;

      model.traverse((child) => {
        if (child.isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
          if (child.material) {
            const mName = child.material.name || '';
            if (mName === 'Body_Color' || child.name === 'body') {
              child.material = bodyPaintMat;
            } else if (mName === 'Glass_Gray' || child.name === 'glass') {
              child.material = glassMat;
            } else if (mName === 'Taillight_Glass' || child.name === 'lights_red') {
              child.material = taillightMat;
            } else if (mName === 'Projector_Glass' || child.name === 'leds') {
              child.material = headlightLensMat;
            } else {
              child.material.envMapIntensity = 1.3;
            }
          }
        }
      });

      // Extract & reparent wheels for independent steering + rolling
      const wFL = model.getObjectByName('wheel_fl');
      const wFR = model.getObjectByName('wheel_fr');
      const wRL = model.getObjectByName('wheel_rl');
      const wRR = model.getObjectByName('wheel_rr');
      ferrariSteeringWheel = model.getObjectByName('steering_wheel');

      [wFL, wFR].forEach(w => {
        if (!w || !w.parent) return;
        const pivot = new THREE.Group();
        pivot.position.copy(w.position);
        w.parent.add(pivot);
        w.position.set(0, 0, 0);
        pivot.add(w);
        ferrariSteerPivots.push(pivot);
        ferrariWheelsSpin.push(w);
      });
      if (wRL) ferrariWheelsSpin.push(wRL);
      if (wRR) ferrariWheelsSpin.push(wRR);

      carBodyGroup.add(model);
      setProgress(78, 'Compiling HDRI Reflections & Rain Shaders...');
      resolve();
    }, (xhr) => {
      if (xhr.total) setProgress(35 + Math.round((xhr.loaded / xhr.total) * 40));
    }, (err) => {
      console.error('Ferrari GLB load failed:', err);
      resolve();
    });
  });
}

function setHeadlights(on) {
  state.headlightsOn = on;
  headSpotL.intensity = on ? 6.5 : 0;
  headSpotR.intensity = on ? 6.5 : 0;
  headlightLensMat.emissiveIntensity = on ? 5.2 : 1.0;
  document.getElementById('lamp-lights').className = on ? 'lamp on-blue' : 'lamp';
}

// =========================================================================
// 6. WET WEATHER RAIN STREAKS, TIRE SMOKE & SKIDMARKS
// =========================================================================
// 3D Rain Particle Field
const RAIN_COUNT = 1600;
const rainGeo = new THREE.BufferGeometry();
const rainPos = new Float32Array(RAIN_COUNT * 6); // line segments
for (let i = 0; i < RAIN_COUNT; i++) {
  const rx = (Math.random() - 0.5) * 70;
  const ry = Math.random() * 28;
  const rz = (Math.random() - 0.5) * 70;
  rainPos[i * 6] = rx; rainPos[i * 6 + 1] = ry; rainPos[i * 6 + 2] = rz;
  rainPos[i * 6 + 3] = rx; rainPos[i * 6 + 4] = ry - 0.75; rainPos[i * 6 + 5] = rz;
}
rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
const rainLines = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({
  color: 0xcbe4ff, transparent: true, opacity: 0.42
}));
rainLines.visible = false;
scene.add(rainLines);

function setWetWeather(wet) {
  state.wetWeather = wet;
  roadMat.roughnessMap = wet ? asphaltRoughWet : asphaltRoughDry;
  roadMat.envMapIntensity = wet ? 2.4 : 1.25;
  roadMat.needsUpdate = true;
  rainLines.visible = wet;
  const btn = document.getElementById('btn-weather');
  btn.textContent = wet ? 'Wet Rain' : 'Dry';
  btn.classList.toggle('active', wet);
  showToast(wet ? 'Wet Rain Mode — Reflective Puddles & Reduced Grip' : 'Dry Tarmac — Maximum Grip');
}

// Tire Smoke & Skidmarks
const MAX_SMOKE = 95;
const smokePool = [];
const smokeGeo = new THREE.SphereGeometry(0.36, 7, 6);
for (let i = 0; i < MAX_SMOKE; i++) {
  const m = new THREE.Mesh(smokeGeo, new THREE.MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0, depthWrite: false }));
  m.visible = false;
  scene.add(m);
  smokePool.push({ mesh: m, life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0 });
}
let smokeCursor = 0;

function spawnSmoke(x, y, z, isDust, isSpray, intensity) {
  const p = smokePool[smokeCursor];
  smokeCursor = (smokeCursor + 1) % MAX_SMOKE;
  p.life = 0.001;
  p.maxLife = 0.5 + Math.random() * 0.45;
  p.mesh.visible = true;
  p.mesh.position.set(x + (Math.random() - 0.5) * 0.25, y + 0.14, z + (Math.random() - 0.5) * 0.25);
  p.mesh.scale.setScalar(0.55 + intensity * 0.35);
  p.mesh.material.color.setHex(isDust ? 0xb59b78 : (isSpray ? 0xcbe4ff : 0xe2e8f0));
  p.mesh.material.opacity = Math.min(0.42, 0.16 + intensity * 0.26);
  p.vx = (Math.random() - 0.5) * 1.5;
  p.vy = 0.65 + Math.random() * 1.05;
  p.vz = (Math.random() - 0.5) * 1.5;
}

const MAX_SKIDS = 240;
const skidPool = [];
const skidGeo = new THREE.PlaneGeometry(0.32, 0.95);
skidGeo.rotateX(-Math.PI / 2);
const skidMat = new THREE.MeshBasicMaterial({ color: 0x0a0b0e, transparent: true, opacity: 0.52, depthWrite: false });
for (let i = 0; i < MAX_SKIDS; i++) {
  const m = new THREE.Mesh(skidGeo, skidMat);
  m.visible = false;
  scene.add(m);
  skidPool.push(m);
}
let skidCursor = 0;
let skidTimer = 0;

function placeSkid(x, y, z, heading) {
  const m = skidPool[skidCursor];
  skidCursor = (skidCursor + 1) % MAX_SKIDS;
  m.visible = true;
  m.position.set(x, y + 0.08, z);
  m.rotation.y = heading;
}

// =========================================================================
// 7. AI TRAFFIC VEHICLES
// =========================================================================
const aiCars = [];
const aiColors = [0x1d4ed8, 0x047857, 0xd97706, 0x94a3b8, 0x6d28d9, 0xbe123c];

function createAICars() {
  for (let i = 0; i < 6; i++) {
    const g = new THREE.Group();
    const mat = new THREE.MeshPhysicalMaterial({ color: aiColors[i % aiColors.length], metalness: 0.6, roughness: 0.22, clearcoat: 0.9 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.62, 4.35), mat);
    body.position.y = 0.56; body.castShadow = true;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.48, 1.95), glassMat);
    cabin.position.set(0, 1.04, -0.1);
    const hl = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.14, 0.08), headlightLensMat);
    hl.position.set(0, 0.62, 2.18);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.14, 0.08), taillightMat);
    tl.position.set(0, 0.62, -2.18);
    g.add(body, cabin, hl, tl);
    scene.add(g);

    aiCars.push({
      mesh: g,
      t: (0.12 + i * 0.155) % 1,
      lane: (i % 2 === 0) ? 4.2 : -4.2,
      speed: 22 + (i % 3) * 6.5
    });
  }
}
createAICars();

// =========================================================================
// 8. PROCEDURAL WEB AUDIO ENGINE (9,000 RPM FLAT-PLANE V8 SYNTHESIZER)
// =========================================================================
let audioCtx = null;
let engOsc1, engOsc2, engSub, engFilter, engGain;
let screechFilter, screechGain;
let windFilter, windGain;
let masterGain;

function initAudio() {
  if (state.audioInitialized) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AC();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = 0.0;
    masterGain.connect(audioCtx.destination);

    engFilter = audioCtx.createBiquadFilter();
    engFilter.type = 'lowpass';
    engFilter.frequency.value = 300;
    engFilter.Q.value = 2.8;

    engGain = audioCtx.createGain();
    engGain.gain.value = 0.22;

    engOsc1 = audioCtx.createOscillator();
    engOsc1.type = 'sawtooth';
    engOsc1.frequency.value = 60;

    engOsc2 = audioCtx.createOscillator();
    engOsc2.type = 'sawtooth';
    engOsc2.frequency.value = 120;

    engSub = audioCtx.createOscillator();
    engSub.type = 'triangle';
    engSub.frequency.value = 30;

    const g2 = audioCtx.createGain(); g2.gain.value = 0.45;
    const gSub = audioCtx.createGain(); gSub.gain.value = 0.55;

    engOsc1.connect(engFilter);
    engOsc2.connect(g2); g2.connect(engFilter);
    engSub.connect(gSub); gSub.connect(engFilter);
    engFilter.connect(engGain);
    engGain.connect(masterGain);

    engOsc1.start(); engOsc2.start(); engSub.start();

    // Noise buffer for tires & wind
    const bufSize = audioCtx.sampleRate * 2;
    const noiseBuf = audioCtx.createBuffer(1, bufSize, audioCtx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;

    const sSrc = audioCtx.createBufferSource();
    sSrc.buffer = noiseBuf; sSrc.loop = true;
    screechFilter = audioCtx.createBiquadFilter();
    screechFilter.type = 'bandpass'; screechFilter.frequency.value = 1280; screechFilter.Q.value = 7.5;
    screechGain = audioCtx.createGain(); screechGain.gain.value = 0;
    sSrc.connect(screechFilter); screechFilter.connect(screechGain); screechGain.connect(masterGain);
    sSrc.start();

    const wSrc = audioCtx.createBufferSource();
    wSrc.buffer = noiseBuf; wSrc.loop = true;
    windFilter = audioCtx.createBiquadFilter();
    windFilter.type = 'lowpass'; windFilter.frequency.value = 320;
    windGain = audioCtx.createGain(); windGain.gain.value = 0;
    wSrc.connect(windFilter); windFilter.connect(windGain); windGain.connect(masterGain);
    wSrc.start();

    state.audioInitialized = true;
  } catch (e) {}
}

function setAudioEnabled(enabled) {
  if (enabled && !state.audioInitialized) initAudio();
  state.audioEnabled = enabled;
  if (audioCtx && audioCtx.state === 'suspended' && enabled) audioCtx.resume().catch(() => {});
  if (masterGain && audioCtx) masterGain.gain.setTargetAtTime(enabled ? 0.42 : 0.0, audioCtx.currentTime, 0.06);
  const btn = document.getElementById('btn-audio');
  btn.textContent = enabled ? 'Sound: On' : 'Sound: Off';
  btn.classList.toggle('active', enabled);
}

function triggerExhaustPop() {
  if (!state.audioEnabled || !audioCtx) return;
  try {
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.09);
    g.gain.setValueAtTime(0.36, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(g); g.connect(masterGain);
    osc.start(now); osc.stop(now + 0.12);
  } catch (e) {}
}

function updateAudio() {
  if (!state.audioEnabled || !audioCtx || !state.audioInitialized) return;
  const now = audioCtx.currentTime;
  const rpmNorm = Math.max(0, (car.rpm - CONFIG.idleRPM) / (CONFIG.maxRPM - CONFIG.idleRPM));
  // Flat-plane V8 high-pitched Ferrari scream
  const baseFreq = 38 + rpmNorm * 215;

  engOsc1.frequency.setTargetAtTime(baseFreq, now, 0.025);
  engOsc2.frequency.setTargetAtTime(baseFreq * 1.998, now, 0.025);
  engSub.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.025);

  const cutoff = 210 + rpmNorm * 1950 + car.throttle * 1100;
  engFilter.frequency.setTargetAtTime(cutoff, now, 0.035);
  engGain.gain.setTargetAtTime(0.16 + car.throttle * 0.16 + rpmNorm * 0.11, now, 0.04);

  const slipAmt = Math.max(0, Math.max(car.rearSlip, car.frontSlip) - 0.24);
  const speedFactor = Math.min(1, Math.abs(car.speed) / 10);
  const screechVol = (car.onRoad && !state.wetWeather) ? Math.min(0.24, slipAmt * 0.36 * speedFactor) : 0;
  screechGain.gain.setTargetAtTime(screechVol, now, 0.04);
  screechFilter.frequency.setTargetAtTime(1100 + Math.min(620, Math.abs(car.speed) * 14), now, 0.06);

  const rainNoise = state.wetWeather ? 0.04 : 0;
  const windVol = Math.min(0.16, Math.pow(Math.abs(car.speed) / 78, 2) * 0.14 + rainNoise);
  windGain.gain.setTargetAtTime(windVol, now, 0.08);
  windFilter.frequency.setTargetAtTime((state.wetWeather ? 650 : 220) + Math.abs(car.speed) * 12, now, 0.08);
}

// =========================================================================
// 9. 120Hz PACEJKA VEHICLE PHYSICS ENGINE
// =========================================================================
function resetCarToTrack(atStart) {
  const t = atStart ? 0.002 : car.trackT;
  const p = trackCurve.getPointAt(((t % 1) + 1) % 1);
  const tan = trackCurve.getTangentAt(((t % 1) + 1) % 1).normalize();
  car.x = p.x; car.y = p.y; car.z = p.z;
  car.heading = Math.atan2(tan.x, tan.z);
  car.vx = 0; car.vz = 0; car.yawRate = 0; car.steerAngle = 0;
  car.speed = 0; car.rpm = CONFIG.idleRPM; car.gear = 2;
  car.pitch = 0; car.roll = 0; car.latG = 0; car.longG = 0;
  car.rearSlip = 0; car.frontSlip = 0; car.trackT = t;

  if (atStart) {
    state.lap = 1;
    state.lapStartTime = performance.now();
    state.currentLapTime = 0;
    state.passedHalfway = false;
    state.lastTrackT = t;
  }
}

resetCarToTrack(true);

function getEngineTorque(rpm) {
  const r = Math.max(CONFIG.idleRPM, Math.min(CONFIG.maxRPM, rpm));
  if (r > CONFIG.redlineRPM) return 110;
  const x = (r - 6200) / 3600;
  return Math.max(270, 560 * Math.exp(-x * x * 0.65)); // 458 V8 peaks 540-560 Nm @ 6000+ RPM
}

function shiftGear(delta) {
  const next = Math.max(0, Math.min(CONFIG.gearRatios.length - 1, car.gear + delta));
  if (next !== car.gear) {
    if ((delta < 0 && car.rpm > 4800) || (delta > 0 && car.rpm > 7800)) {
      car.backfireTimer = 0.13;
      triggerExhaustPop();
    }
    car.gear = next;
    car.shiftTimer = 0.085; // Fast 85ms Dual-Clutch Transmission
  }
}

function stepPhysics(dt) {
  const rawThrottle = state.keys.throttle;
  const rawBrake = state.keys.brake;
  const rawSteer = state.keys.left - state.keys.right;
  const handbrake = state.keys.handbrake;

  let throttle = rawThrottle;
  let brake = rawBrake;
  if (!state.manualTrans) {
    if (car.gear === 0) {
      if (rawThrottle > 0.1 && car.speed > -1.5) car.gear = 2;
      else { throttle = rawBrake; brake = rawThrottle; }
    } else if (rawBrake > 0.1 && car.speed < 0.6 && rawThrottle < 0.1) {
      car.gear = 0; throttle = rawBrake; brake = 0;
    }
  }

  car.throttle += (throttle - car.throttle) * Math.min(1, dt * 15);
  car.brake += (brake - car.brake) * Math.min(1, dt * 18);
  car.handbrake = handbrake;

  const absSpeed = Math.hypot(car.vx, car.vz);
  const speedSteerScale = 1 / (1 + absSpeed * 0.036);
  const targetSteer = rawSteer * CONFIG.maxSteerAngle * speedSteerScale;
  car.steerAngle += (targetSteer - car.steerAngle) * Math.min(1, dt * (rawSteer !== 0 ? 6.0 : 8.8));

  const sinH = Math.sin(car.heading);
  const cosH = Math.cos(car.heading);
  const vForward = car.vx * sinH + car.vz * cosH;
  const vRight = car.vx * cosH - car.vz * sinH;
  car.speed = vForward;
  car.speedKmh = Math.abs(vForward) * 3.6;

  const trackInfo = sampleTrackClosest(car.x, car.z, car.trackT);
  car.trackT = trackInfo.t;
  car.y = trackInfo.y;
  car.onRoad = trackInfo.dist <= (CONFIG.trackWidth * 0.5 + 1.3);

  const weatherGrip = state.wetWeather ? 0.76 : 1.0;
  const surfaceGrip = (car.onRoad ? 1.0 : 0.6) * weatherGrip;
  const surfaceRollDrag = car.onRoad ? 0.015 : 0.075;

  if (car.shiftTimer > 0) car.shiftTimer -= dt;
  if (!state.manualTrans && car.gear >= 2 && car.shiftTimer <= 0) {
    if (car.rpm > 8550 && car.gear < CONFIG.gearRatios.length - 1) shiftGear(1);
    else if (car.rpm < 3300 && car.gear > 2) shiftGear(-1);
  }

  const gearRatio = CONFIG.gearRatios[car.gear];
  const wheelRpm = (vForward / (2 * Math.PI * CONFIG.wheelRadius)) * 60;
  const targetEngineRpm = gearRatio !== 0 ? Math.abs(wheelRpm * gearRatio * CONFIG.finalDrive) : CONFIG.idleRPM + car.throttle * 7000;
  const clutchRpm = Math.max(CONFIG.idleRPM + car.throttle * 2800, targetEngineRpm);
  car.rpm += (Math.min(CONFIG.maxRPM, clutchRpm) - car.rpm) * Math.min(1, dt * 16);

  const targetBoost = car.throttle * Math.max(0, (car.rpm - 3000) / 5800);
  car.boost += (targetBoost - car.boost) * Math.min(1, dt * 6);

  const aeroDrag = 0.5 * CONFIG.airDensity * CONFIG.dragCoeff * CONFIG.frontalArea * absSpeed * absSpeed;
  const aeroDownforce = 0.5 * CONFIG.airDensity * CONFIG.downforceCoeff * CONFIG.frontalArea * absSpeed * absSpeed;
  const staticLoad = (CONFIG.carMass * CONFIG.gravity + aeroDownforce) * 0.5;
  const longTransfer = (CONFIG.cgHeight / CONFIG.wheelbase) * CONFIG.carMass * (car.longG * CONFIG.gravity);
  const loadFront = Math.max(1500, staticLoad - longTransfer);
  const loadRear = Math.max(1500, staticLoad + longTransfer);

  let driveForce = 0;
  if (gearRatio !== 0 && car.shiftTimer <= 0) {
    const torque = getEngineTorque(car.rpm) * car.throttle;
    driveForce = (torque * gearRatio * CONFIG.finalDrive * 0.9) / CONFIG.wheelRadius;
  }

  car.tcsActive = false;
  const maxRearGripForce = loadRear * 1.42 * surfaceGrip;
  if (state.tcsEnabled && Math.abs(driveForce) > maxRearGripForce * 0.92 && Math.abs(vForward) > 2) {
    driveForce = Math.sign(driveForce) * maxRearGripForce * 0.9;
    car.tcsActive = true;
  }

  car.absActive = false;
  let brakeForce = car.brake * CONFIG.maxBrakeForce;
  const maxBrakeGrip = (loadFront + loadRear) * 1.35 * surfaceGrip;
  if (brakeForce > maxBrakeGrip * 0.92 && absSpeed > 4) {
    if (state.absEnabled) { brakeForce = maxBrakeGrip * 0.94; car.absActive = true; }
    else brakeForce = maxBrakeGrip * 0.78;
  }

  const halfWB = CONFIG.wheelbase * 0.5;
  const vLatFront = vRight + car.yawRate * halfWB;
  const vLatRear = vRight - car.yawRate * halfWB;
  const vLongSafe = Math.max(2.2, Math.abs(vForward));

  const alphaFront = Math.atan2(vLatFront, vLongSafe) - car.steerAngle * Math.sign(vForward || 1);
  const alphaRear = Math.atan2(vLatRear, vLongSafe);

  const pacejka = (alpha, load, mu, B) => -mu * load * Math.sin(1.45 * Math.atan(B * alpha));
  const muFront = 1.4 * surfaceGrip * (car.brake > 0.85 && !state.absEnabled ? 0.55 : 1.0);
  const hbGripScale = car.handbrake > 0.1 ? 0.28 : 1.0;
  const powerSlipScale = (!state.tcsEnabled && car.throttle > 0.7 && Math.abs(driveForce) > maxRearGripForce * 0.72) ? 0.66 : 1.0;
  const muRear = 1.42 * surfaceGrip * hbGripScale * powerSlipScale;

  const lowSpeedDamp = Math.min(1, absSpeed / 1.5);
  const fLatFront = pacejka(alphaFront, loadFront, muFront, 7.4) * lowSpeedDamp;
  const fLatRear = pacejka(alphaRear, loadRear, muRear, 8.0) * lowSpeedDamp;

  const fRoll = -Math.sign(vForward) * CONFIG.carMass * CONFIG.gravity * surfaceRollDrag * Math.min(1, absSpeed);
  const fAero = -Math.sign(vForward) * aeroDrag;
  let fBrakeSigned = 0;
  if (absSpeed > 0.25) fBrakeSigned = -Math.sign(vForward) * (brakeForce + car.handbrake * 9800);
  else if (car.brake > 0.1 || car.handbrake > 0.1) { car.vx *= 0.8; car.vz *= 0.8; }

  const fLongTotal = driveForce + fBrakeSigned + fRoll + fAero;
  const fLatTotal = fLatFront + fLatRear;

  const Iz = CONFIG.carMass * 2.55;
  let yawTorque = fLatFront * halfWB - fLatRear * halfWB - car.yawRate * 1900;
  if (absSpeed > 0.3 && absSpeed < 6.0) {
    const targetKinYaw = (vForward / CONFIG.wheelbase) * Math.tan(car.steerAngle);
    car.yawRate += (targetKinYaw - car.yawRate) * Math.min(1, dt * 10);
  } else {
    car.yawRate += (yawTorque / Iz) * dt;
  }
  if (absSpeed < 0.3) car.yawRate *= 0.85;

  const aLong = fLongTotal / CONFIG.carMass;
  const aLat = fLatTotal / CONFIG.carMass;

  const newVForward = vForward + (aLong + vRight * car.yawRate) * dt;
  let newVRight = vRight + (aLat - vForward * car.yawRate) * dt;
  if (absSpeed < 1.2) newVRight *= 0.85;

  car.heading += car.yawRate * dt;
  const nSin = Math.sin(car.heading), nCos = Math.cos(car.heading);
  car.vx = newVForward * nSin + newVRight * nCos;
  car.vz = newVForward * nCos - newVRight * nSin;
  car.x += car.vx * dt;
  car.z += car.vz * dt;

  // Guardrail soft slide collision
  const barrierLimit = CONFIG.trackWidth * 0.5 + CONFIG.shoulderWidth + 0.4;
  const postInfo = sampleTrackClosest(car.x, car.z, car.trackT);
  if (Math.abs(postInfo.lateral) > barrierLimit) {
    const sign = Math.sign(postInfo.lateral);
    car.x = postInfo.centerX + postInfo.right.x * sign * barrierLimit;
    car.z = postInfo.centerZ + postInfo.right.z * sign * barrierLimit;
    const vOut = car.vx * postInfo.right.x * sign + car.vz * postInfo.right.z * sign;
    if (vOut > 0) {
      car.vx -= postInfo.right.x * sign * vOut * 1.35;
      car.vz -= postInfo.right.z * sign * vOut * 1.35;
      car.vx *= 0.86; car.vz *= 0.86;
    }
  }

  const targetLongG = Math.max(-2.3, Math.min(2.3, aLong / CONFIG.gravity));
  const targetLatG = Math.max(-2.5, Math.min(2.5, (aLat + vForward * car.yawRate * 0.15) / CONFIG.gravity));
  car.longG += (targetLongG - car.longG) * Math.min(1, dt * 10);
  car.latG += (targetLatG - car.latG) * Math.min(1, dt * 10);

  car.pitch += (Math.max(-0.042, Math.min(0.042, -car.longG * 0.024)) - car.pitch) * Math.min(1, dt * 12);
  car.roll += (Math.max(-0.06, Math.min(0.06, car.latG * 0.034)) - car.roll) * Math.min(1, dt * 12);

  car.wheelSpin += (vForward / CONFIG.wheelRadius) * dt;
  car.rearSlip = Math.min(1.5, Math.abs(alphaRear) * 1.6 + (car.handbrake > 0.1 && absSpeed > 4 ? 0.7 : 0));
  car.frontSlip = Math.min(1.5, Math.abs(alphaFront) * 1.4);
  if (car.backfireTimer > 0) car.backfireTimer -= dt;

  if (absSpeed > 10 && Math.abs(alphaRear) > 0.22 && car.onRoad) {
    state.driftAngleDeg = Math.min(75, Math.round(Math.abs(alphaRear) * 57.3));
    state.currentDriftPts += Math.round(state.driftAngleDeg * absSpeed * dt * 0.45);
  } else if (state.currentDriftPts > 0) {
    state.driftScore += state.currentDriftPts;
    state.currentDriftPts = 0; state.driftAngleDeg = 0;
  }

  if (car.trackT > 0.4 && car.trackT < 0.65) state.passedHalfway = true;
  if (state.passedHalfway && state.lastTrackT > 0.85 && car.trackT < 0.15) {
    const now = performance.now();
    const finished = (now - state.lapStartTime) / 1000;
    state.lapStartTime = now; state.passedHalfway = false; state.lap += 1;
    if (state.bestLapTime === null || finished < state.bestLapTime) {
      state.bestLapTime = finished;
      try { localStorage.setItem('apex_gt_pr_best', String(finished)); } catch (e) {}
      showToast('NEW BEST LAP: ' + formatLapTime(finished));
    } else {
      showToast('LAP ' + (state.lap - 1) + ' COMPLETE: ' + formatLapTime(finished));
    }
  }
  state.lastTrackT = car.trackT;
}

// =========================================================================
// 10. CAMERA CONTROLLER (CHASE, COCKPIT, HOOD, BUMPER, ORBIT SHOWCASE)
// =========================================================================
const camCurrentPos = new THREE.Vector3(0, 3.6, -7.2);
const camCurrentLook = new THREE.Vector3(0, 1.0, 6);

function updateCamera(dt) {
  const sinH = Math.sin(car.heading);
  const cosH = Math.cos(car.heading);
  const speedRatio = Math.min(1, car.speedKmh / 260);
  const targetFov = (state.cameraMode === 0 ? 58 : 64) + speedRatio * 15;
  camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6);
  camera.updateProjectionMatrix();

  const rumble = !car.onRoad && car.speedKmh > 15 ? (Math.random() - 0.5) * 0.08 : 0;

  if (state.cameraMode === 0) {
    const dist = 6.2 + speedRatio * 1.1;
    const height = 2.15 + speedRatio * 0.22;
    const desiredPos = new THREE.Vector3(car.x - sinH * dist + rumble, car.y + height + rumble, car.z - cosH * dist);
    const desiredLook = new THREE.Vector3(car.x + sinH * 9.0, car.y + 1.0, car.z + cosH * 9.0);
    camCurrentPos.lerp(desiredPos, Math.min(1, dt * 9.5));
    camCurrentLook.lerp(desiredLook, Math.min(1, dt * 14));
    camera.position.copy(camCurrentPos);
    camera.lookAt(camCurrentLook);
  } else if (state.cameraMode === 1) {
    // True Ferrari 458 Driver Cockpit Eye Position behind 3D steering wheel
    const localEye = new THREE.Vector3(0.35, 1.06 + rumble * 0.4, -0.18);
    const localLook = new THREE.Vector3(0.35, 0.98, 16);
    localEye.applyAxisAngle(new THREE.Vector3(0, 1, 0), car.heading);
    localLook.applyAxisAngle(new THREE.Vector3(0, 1, 0), car.heading);
    camera.position.set(car.x + localEye.x, car.y + localEye.y, car.z + localEye.z);
    camera.lookAt(car.x + localLook.x, car.y + localLook.y, car.z + localLook.z);
  } else if (state.cameraMode === 2) {
    camera.position.set(car.x + sinH * 0.45, car.y + 1.14 + rumble * 0.4, car.z + cosH * 0.45);
    camera.lookAt(car.x + sinH * 22, car.y + 0.92, car.z + cosH * 22);
  } else if (state.cameraMode === 3) {
    camera.position.set(car.x + sinH * 2.25, car.y + 0.52 + rumble * 0.3, car.z + cosH * 2.25);
    camera.lookAt(car.x + sinH * 24, car.y + 0.5, car.z + cosH * 24);
  } else {
    // Orbit Photorealistic Showcase Camera
    state.orbitAngle += dt * 0.35;
    const rad = 5.4;
    camera.position.set(
      car.x + Math.sin(car.heading + state.orbitAngle) * rad,
      car.y + 1.65,
      car.z + Math.cos(car.heading + state.orbitAngle) * rad
    );
    camera.lookAt(car.x, car.y + 0.72, car.z);
  }
}

// =========================================================================
// 11. HUD CANVAS RENDERERS
// =========================================================================
const tachCtx = document.getElementById('tach-canvas').getContext('2d');
const gforceCtx = document.getElementById('gforce-canvas').getContext('2d');
const mapCtx = document.getElementById('minimap-canvas').getContext('2d');

let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
trackSamples.forEach(s => {
  if (s.pos.x < minX) minX = s.pos.x; if (s.pos.x > maxX) maxX = s.pos.x;
  if (s.pos.z < minZ) minZ = s.pos.z; if (s.pos.z > maxZ) maxZ = s.pos.z;
});
const mapSpan = Math.max(maxX - minX, maxZ - minZ);
const toMapX = x => 24 + ((x - minX) / mapSpan) * 232;
const toMapY = z => 24 + ((z - minZ) / mapSpan) * 232;

function drawTachometer() {
  const ctx = tachCtx;
  ctx.clearRect(0, 0, 316, 252);
  const cx = 158, cy = 148, r = 114;
  const startAng = Math.PI * 0.78, endAng = Math.PI * 2.22, totalAng = endAng - startAng;

  ctx.beginPath(); ctx.arc(cx, cy, r, startAng, endAng);
  ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 14; ctx.lineCap = 'round'; ctx.stroke();

  const redStart = startAng + (8000 / CONFIG.maxRPM) * totalAng;
  ctx.beginPath(); ctx.arc(cx, cy, r, redStart, endAng);
  ctx.strokeStyle = 'rgba(239, 68, 68, 0.48)'; ctx.lineWidth = 14; ctx.lineCap = 'butt'; ctx.stroke();

  const rpmFrac = Math.max(0, Math.min(1, car.rpm / CONFIG.maxRPM));
  ctx.beginPath(); ctx.arc(cx, cy, r, startAng, startAng + rpmFrac * totalAng);
  ctx.strokeStyle = car.rpm > 8000 ? '#ef4444' : '#38bdf8'; ctx.lineWidth = 14; ctx.lineCap = 'round'; ctx.stroke();

  ctx.font = '700 17px "JetBrains Mono", monospace';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (let i = 0; i <= 9; i++) {
    const a = startAng + ((i * 1000) / CONFIG.maxRPM) * totalAng;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (r - 14), cy + Math.sin(a) * (r - 14));
    ctx.lineTo(cx + Math.cos(a) * (r - 25), cy + Math.sin(a) * (r - 25));
    ctx.strokeStyle = i >= 8 ? '#ef4444' : 'rgba(255,255,255,0.55)'; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = i >= 8 ? '#f87171' : 'rgba(255,255,255,0.65)';
    ctx.fillText(String(i), cx + Math.cos(a) * (r - 41), cy + Math.sin(a) * (r - 41));
  }

  ctx.fillStyle = '#fff'; ctx.font = '800 54px "JetBrains Mono", monospace';
  ctx.fillText(String(Math.round(car.speedKmh)), cx, cy - 6);
  ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.font = '700 14px Inter, sans-serif';
  ctx.fillText('KM/H', cx, cy + 28);

  const gearLabels = ['R', 'N', '1', '2', '3', '4', '5', '6', '7'];
  ctx.fillStyle = car.rpm > 8300 ? '#ef4444' : 'rgba(255,255,255,0.12)';
  ctx.beginPath(); ctx.roundRect(cx - 26, cy + 48, 52, 42, 10); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = '800 26px "JetBrains Mono", monospace';
  ctx.fillText(gearLabels[car.gear] || '1', cx, cy + 70);
}

function drawGForce() {
  const ctx = gforceCtx;
  ctx.clearRect(0, 0, 180, 180);
  const cx = 90, cy = 90;
  [34, 68].forEach(rad => {
    ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = 2; ctx.stroke();
  });
  ctx.beginPath();
  ctx.moveTo(cx - 72, cy); ctx.lineTo(cx + 72, cy);
  ctx.moveTo(cx, cy - 72); ctx.lineTo(cx, cy + 72);
  ctx.strokeStyle = 'rgba(255,255,255,0.1)'; ctx.stroke();

  const px = cx + Math.max(-2, Math.min(2, car.latG)) * 34;
  const py = cy + Math.max(-2, Math.min(2, -car.longG)) * 34;
  ctx.beginPath(); ctx.arc(px, py, 9, 0, Math.PI * 2);
  ctx.fillStyle = '#ef4444'; ctx.shadowColor = '#ef4444'; ctx.shadowBlur = 12; ctx.fill(); ctx.shadowBlur = 0;
  document.getElementById('hud-gval').textContent = Math.hypot(car.latG, car.longG).toFixed(1) + 'G';
}

function drawMinimap() {
  const ctx = mapCtx;
  ctx.clearRect(0, 0, 280, 280);
  ctx.beginPath();
  trackSamples.forEach((s, i) => {
    const mx = toMapX(s.pos.x), my = toMapY(s.pos.z);
    if (i === 0) ctx.moveTo(mx, my); else ctx.lineTo(mx, my);
  });
  ctx.closePath();
  ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 10; ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.68)'; ctx.lineWidth = 3; ctx.stroke();

  const s0 = trackSamples[0];
  ctx.fillStyle = '#34d399';
  ctx.beginPath(); ctx.arc(toMapX(s0.pos.x), toMapY(s0.pos.z), 6, 0, Math.PI * 2); ctx.fill();

  if (state.trafficEnabled) {
    ctx.fillStyle = '#60a5fa';
    aiCars.forEach(ai => {
      ctx.beginPath(); ctx.arc(toMapX(ai.mesh.position.x), toMapY(ai.mesh.position.z), 4.5, 0, Math.PI * 2); ctx.fill();
    });
  }

  ctx.save();
  ctx.translate(toMapX(car.x), toMapY(car.z));
  ctx.rotate(-car.heading + Math.PI);
  ctx.fillStyle = '#ef4444';
  ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(7, 8); ctx.lineTo(0, 4); ctx.lineTo(-7, 8); ctx.closePath(); ctx.fill();
  ctx.restore();
}

function formatLapTime(sec) {
  const m = Math.floor(sec / 60), rem = sec % 60, s = Math.floor(rem), cs = Math.floor((rem - s) * 100);
  return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0') + '.' + String(cs).padStart(2, '0');
}

let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById('toast-msg');
  el.textContent = msg; el.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('visible'), 2600);
}

// =========================================================================
// 12. INPUT & UI BINDINGS
// =========================================================================
function markInteracted() {
  if (!state.hasInteracted) {
    state.hasInteracted = true;
    document.getElementById('drive-hint').classList.add('hidden');
    state.lapStartTime = performance.now();
    setAudioEnabled(true);
  }
}

window.addEventListener('keydown', e => {
  if (e.repeat && ['KeyC', 'KeyT', 'KeyV', 'KeyM', 'KeyE', 'KeyQ', 'KeyL', 'KeyR', 'KeyP'].includes(e.code)) return;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  markInteracted();
  if (e.code === 'KeyP' || e.code === 'Escape') { togglePause(); return; }
  if (state.paused) return;

  switch (e.code) {
    case 'KeyW': case 'ArrowUp': state.keys.throttle = 1; break;
    case 'KeyS': case 'ArrowDown': state.keys.brake = 1; break;
    case 'KeyA': case 'ArrowLeft': state.keys.left = 1; break;
    case 'KeyD': case 'ArrowRight': state.keys.right = 1; break;
    case 'Space': state.keys.handbrake = 1; break;
    case 'KeyC': cycleCamera(); break;
    case 'KeyT': applyTimeOfDay((state.timeMode + 1) % 3); break;
    case 'KeyV': setWetWeather(!state.wetWeather); break;
    case 'KeyM': toggleTransmission(); break;
    case 'KeyE': if (state.manualTrans) shiftGear(1); break;
    case 'KeyQ': if (state.manualTrans) shiftGear(-1); break;
    case 'KeyL': setHeadlights(!state.headlightsOn); break;
    case 'KeyR': resetCarToTrack(false); showToast('Ferrari reset to track'); break;
  }
});

window.addEventListener('keyup', e => {
  switch (e.code) {
    case 'KeyW': case 'ArrowUp': state.keys.throttle = 0; break;
    case 'KeyS': case 'ArrowDown': state.keys.brake = 0; break;
    case 'KeyA': case 'ArrowLeft': state.keys.left = 0; break;
    case 'KeyD': case 'ArrowRight': state.keys.right = 0; break;
    case 'Space': state.keys.handbrake = 0; break;
  }
});

function cycleCamera() {
  state.cameraMode = (state.cameraMode + 1) % 5;
  document.getElementById('btn-cam').textContent = 'Cam: ' + state.cameraNames[state.cameraMode];
}

function toggleTransmission() {
  state.manualTrans = !state.manualTrans;
  const btn = document.getElementById('btn-trans');
  btn.textContent = state.manualTrans ? 'Manual' : 'Auto';
  btn.classList.toggle('active', state.manualTrans);
  showToast(state.manualTrans ? '7-Speed Manual (E = Up, Q = Down)' : 'Automatic 7-Speed DCT');
}

function togglePause() {
  state.paused = !state.paused;
  document.getElementById('pause-overlay').classList.toggle('open', state.paused);
  if (state.paused) state.keys.throttle = state.keys.brake = state.keys.left = state.keys.right = state.keys.handbrake = 0;
}

document.getElementById('btn-cam').addEventListener('click', () => { markInteracted(); cycleCamera(); });
document.getElementById('btn-time').addEventListener('click', () => { markInteracted(); applyTimeOfDay((state.timeMode + 1) % 3); });
document.getElementById('btn-weather').addEventListener('click', () => { markInteracted(); setWetWeather(!state.wetWeather); });
document.getElementById('btn-trans').addEventListener('click', () => { markInteracted(); toggleTransmission(); });
document.getElementById('btn-audio').addEventListener('click', () => { state.hasInteracted = true; document.getElementById('drive-hint').classList.add('hidden'); setAudioEnabled(!state.audioEnabled); });
document.getElementById('btn-touch').addEventListener('click', () => {
  state.touchVisible = !state.touchVisible;
  document.getElementById('touch-controls').classList.toggle('visible', state.touchVisible);
  document.getElementById('btn-touch').classList.toggle('active', state.touchVisible);
});
document.getElementById('btn-settings').addEventListener('click', () => document.getElementById('settings-drawer').classList.toggle('open'));
document.getElementById('btn-close-settings').addEventListener('click', () => document.getElementById('settings-drawer').classList.remove('open'));
document.getElementById('btn-reset').addEventListener('click', () => { markInteracted(); resetCarToTrack(false); showToast('Ferrari reset to track'); });
document.getElementById('btn-pause').addEventListener('click', togglePause);
document.getElementById('btn-resume').addEventListener('click', togglePause);
document.getElementById('drive-hint').addEventListener('click', markInteracted);

document.querySelectorAll('#paint-swatches .swatch').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#paint-swatches .swatch').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    bodyPaintMat.color.set(btn.dataset.color);
  });
});

const bindTogglePair = (onId, offId, onFn, offFn) => {
  document.getElementById(onId).addEventListener('click', () => {
    document.getElementById(onId).classList.add('active');
    document.getElementById(offId).classList.remove('active');
    onFn();
  });
  document.getElementById(offId).addEventListener('click', () => {
    document.getElementById(offId).classList.add('active');
    document.getElementById(onId).classList.remove('active');
    offFn();
  });
};

bindTogglePair('abs-on', 'abs-off', () => { state.absEnabled = true; }, () => { state.absEnabled = false; });
bindTogglePair('tcs-on', 'tcs-off', () => { state.tcsEnabled = true; }, () => { state.tcsEnabled = false; });
bindTogglePair('bloom-on', 'bloom-off', () => { state.bloomEnabled = true; }, () => { state.bloomEnabled = false; });
bindTogglePair('traffic-on', 'traffic-off',
  () => { state.trafficEnabled = true; aiCars.forEach(a => { a.mesh.visible = true; }); },
  () => { state.trafficEnabled = false; aiCars.forEach(a => { a.mesh.visible = false; }); }
);

document.getElementById('btn-shift-up').addEventListener('click', () => { if (!state.manualTrans) toggleTransmission(); shiftGear(1); });
document.getElementById('btn-shift-down').addEventListener('click', () => { if (!state.manualTrans) toggleTransmission(); shiftGear(-1); });

function bindTouchBtn(id, keyName) {
  const el = document.getElementById(id);
  const press = e => { e.preventDefault(); markInteracted(); state.keys[keyName] = 1; el.classList.add('pressed'); };
  const release = e => { e.preventDefault(); state.keys[keyName] = 0; el.classList.remove('pressed'); };
  el.addEventListener('pointerdown', press); el.addEventListener('pointerup', release);
  el.addEventListener('pointerleave', release); el.addEventListener('pointercancel', release);
}
bindTouchBtn('t-left', 'left'); bindTouchBtn('t-right', 'right');
bindTouchBtn('t-gas', 'throttle'); bindTouchBtn('t-brake', 'brake'); bindTouchBtn('t-hb', 'handbrake');

if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) {
  state.touchVisible = true;
  document.getElementById('touch-controls').classList.add('visible');
  document.getElementById('btn-touch').classList.add('active');
}

window.addEventListener('resize', () => {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setSize(w, h);
});

// =========================================================================
// 13. MAIN LOOP
// =========================================================================
let lastTime = 0;

function updateVisuals(dt) {
  carRoot.position.set(car.x, car.y, car.z);
  carRoot.rotation.y = car.heading;
  carBodyGroup.rotation.x = car.pitch;
  carBodyGroup.rotation.z = car.roll;

  // Ferrari 3D wheel steer & roll (model is rotated PI so local wheel spin is -car.wheelSpin)
  ferrariSteerPivots.forEach(p => { p.rotation.y = car.steerAngle; });
  ferrariWheelsSpin.forEach(w => { w.rotation.x = -car.wheelSpin; });
  if (ferrariSteeringWheel) ferrariSteeringWheel.rotation.y = car.steerAngle * 2.8;

  // Brake light optical bloom flare
  taillightMat.emissiveIntensity = (car.brake > 0.1 || car.handbrake > 0.1) ? 5.5 : (state.headlightsOn ? 1.8 : 0.7);
  flameMat.opacity = car.backfireTimer > 0 ? Math.min(0.95, car.backfireTimer * 8) : 0;

  // Keep shadow frustum razor sharp around Ferrari
  const p = HDR_PRESETS[state.timeMode];
  sunLight.position.set(car.x + p.sunPos[0] * 0.65, car.y + p.sunPos[1] * 0.65, car.z + p.sunPos[2] * 0.65);
  sunLight.target.position.set(car.x, car.y, car.z);
  sunLight.target.updateMatrixWorld();

  // Animate 3D Rain streaks around car
  if (state.wetWeather) {
    rainLines.position.set(car.x, car.y, car.z);
    const arr = rainGeo.attributes.position.array;
    const fall = dt * 36;
    for (let i = 0; i < RAIN_COUNT; i++) {
      arr[i * 6 + 1] -= fall;
      arr[i * 6 + 4] -= fall;
      if (arr[i * 6 + 1] < 0) {
        arr[i * 6 + 1] += 28;
        arr[i * 6 + 4] += 28;
      }
    }
    rainGeo.attributes.position.needsUpdate = true;
  }

  // Smoke, Wet Spray & Skidmarks
  skidTimer += dt;
  const emitParticles = (car.rearSlip > 0.36 || (!car.onRoad && car.speedKmh > 25) || (state.wetWeather && car.speedKmh > 65)) && Math.abs(car.speed) > 4;
  if (emitParticles && skidTimer > 0.032) {
    skidTimer = 0;
    const sinH = Math.sin(car.heading), cosH = Math.cos(car.heading);
    [-0.92, 0.92].forEach(wx => {
      const rx = car.x + wx * cosH - 1.32 * sinH;
      const rz = car.z - wx * sinH - 1.32 * cosH;
      spawnSmoke(rx, car.y, rz, !car.onRoad, state.wetWeather && car.onRoad, Math.max(car.rearSlip, 0.35));
      if (car.onRoad && !state.wetWeather && car.rearSlip > 0.42) placeSkid(rx, car.y, rz, car.heading);
    });
  }

  for (let i = 0; i < MAX_SMOKE; i++) {
    const sp = smokePool[i];
    if (sp.life > 0) {
      sp.life += dt;
      if (sp.life >= sp.maxLife) { sp.life = 0; sp.mesh.visible = false; }
      else {
        const f = sp.life / sp.maxLife;
        sp.mesh.position.x += sp.vx * dt;
        sp.mesh.position.y += sp.vy * dt;
        sp.mesh.position.z += sp.vz * dt;
        sp.mesh.scale.setScalar(0.6 + f * 2.4);
        sp.mesh.material.opacity = (1 - f) * 0.36;
      }
    }
  }

  // AI Traffic
  if (state.trafficEnabled) {
    aiCars.forEach(ai => {
      ai.t = (ai.t + (ai.speed * dt) / trackLength) % 1;
      const pos = trackCurve.getPointAt(ai.t);
      const tan = trackCurve.getTangentAt(ai.t).normalize();
      const right = new THREE.Vector3().crossVectors(tan, new THREE.Vector3(0, 1, 0)).normalize();
      ai.mesh.position.set(pos.x + right.x * ai.lane, pos.y, pos.z + right.z * ai.lane);
      ai.mesh.rotation.y = Math.atan2(tan.x, tan.z);

      const dx = car.x - ai.mesh.position.x, dz = car.z - ai.mesh.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 3.1 && dist > 0.01) {
        const nx = dx / dist, nz = dz / dist;
        car.x += nx * (3.1 - dist); car.z += nz * (3.1 - dist);
        car.vx = car.vx * 0.55 + nx * 8; car.vz = car.vz * 0.55 + nz * 8;
      }
    });
  }

  // HUD Updates
  document.getElementById('bar-throttle').style.height = Math.round(car.throttle * 100) + '%';
  document.getElementById('bar-brake').style.height = Math.round(car.brake * 100) + '%';
  document.getElementById('bar-boost').style.height = Math.round(car.boost * 100) + '%';

  document.getElementById('lamp-abs').className = !state.absEnabled ? 'lamp' : (car.absActive ? 'lamp on-amber' : 'lamp on-green');
  document.getElementById('lamp-tcs').className = !state.tcsEnabled ? 'lamp' : (car.tcsActive ? 'lamp on-amber' : 'lamp on-green');
  document.getElementById('lamp-hb').className = car.handbrake > 0.1 ? 'lamp on-red' : 'lamp';

  const surfEl = document.getElementById('hud-surface');
  if (!car.onRoad) { surfEl.textContent = 'Gravel / Grass'; surfEl.className = 'surface-badge offroad'; }
  else if (state.wetWeather) { surfEl.textContent = 'Wet Asphalt'; surfEl.className = 'surface-badge wet'; }
  else { surfEl.textContent = 'Dry Asphalt'; surfEl.className = 'surface-badge'; }

  if (state.hasInteracted && !state.paused) state.currentLapTime = (performance.now() - state.lapStartTime) / 1000;
  document.getElementById('hud-lap').textContent = String(state.lap);
  document.getElementById('hud-lap-time').textContent = formatLapTime(state.currentLapTime);
  document.getElementById('hud-best-time').textContent = state.bestLapTime !== null ? formatLapTime(state.bestLapTime) : '--:--.--';

  const driftEl = document.getElementById('drift-banner');
  if (state.currentDriftPts > 20) {
    driftEl.textContent = 'DRIFT ' + state.driftAngleDeg + '° · +' + state.currentDriftPts + ' PTS';
    driftEl.classList.add('visible');
  } else {
    driftEl.classList.remove('visible');
  }

  drawTachometer();
  drawGForce();
  drawMinimap();
}

function animate(now) {
  requestAnimationFrame(animate);
  if (!lastTime) lastTime = now;
  const rawDt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  if (!state.paused) {
    const subDt = rawDt / CONFIG.substeps;
    for (let i = 0; i < CONFIG.substeps; i++) stepPhysics(subDt);
    updateVisuals(rawDt);
    updateCamera(rawDt);
    updateAudio();
  }

  if (state.bloomEnabled) composer.render();
  else renderer.render(scene, camera);
}

// Boot Sequence
async function boot() {
  setProgress(15, 'Loading Venice Sunset 32-Bit HDRI...');
  await Promise.all([
    applyTimeOfDay(0),
    loadFerrariModel()
  ]);
  setProgress(100, 'Ready to Drive');
  setTimeout(() => {
    document.getElementById('loading-screen').classList.add('done');
  }, 220);
  lastTime = performance.now();
  state.lapStartTime = lastTime;
  animate(lastTime);
}

boot();
