import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

import { createHyperRoadMaterial, updateRoadUniforms } from './modules/gfx_road.js';
import { createHyperSky } from './modules/gfx_sky.js';
import { createHyperTerrainMaterial, buildCoastalCliffs, buildTracksideSkirt } from './modules/gfx_terrain.js';
import { enhanceFerrariMaterials } from './modules/gfx_car_materials.js';
import { buildAmalfiArchitecture } from './modules/gfx_architecture.js';
import { buildMediterraneanFoliage } from './modules/gfx_foliage.js';
import { createHyperOcean } from './modules/gfx_ocean.js';
import { createParticleFX } from './modules/gfx_particles.js';
import { createCinematicPostFX } from './modules/gfx_postfx.js';
import { createHyperLighting } from './modules/gfx_lighting.js';
import {
  installIOSZoomLock,
  initTouchControls,
  computeSteeringAngle,
  resolveAllCollisions
} from './modules/sys_controls_collision.js';

installIOSZoomLock();

// =========================================================================
// 1. CONFIGURATION & STATE
// =========================================================================
const CONFIG = {
  trackWidth: 11.4,
  shoulderWidth: 2.2,
  samples: 560,
  substeps: 4,
  gravity: 9.81,
  carMass: 1450,
  wheelbase: 2.65,
  cgHeight: 0.42,
  dragCoeff: 0.30,
  frontalArea: 2.00,
  downforceCoeff: 0.56,
  airDensity: 1.225,
  maxSteerAngle: 0.55,
  maxBrakeForce: 24500,
  finalDrive: 4.05,
  wheelRadius: 0.34,
  gearRatios: [-3.15, 0, 3.12, 2.22, 1.66, 1.30, 1.04, 0.84, 0.68],
  idleRPM: 1100,
  redlineRPM: 9000,
  maxRPM: 9250,
  tunnelStartT: 0.57,
  tunnelEndT: 0.64
};

const state = {
  paused: false,
  cameraMode: 0,
  cameraNames: ['Chase', 'Cockpit', 'Hood', 'Bumper', 'Orbit'],
  timeMode: 0,
  timeNames: ['Sunset', 'Daylight', 'Midnight'],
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
  orbitAngle: 0.55,
  inTunnel: false,
  shiftKick: 0,
  impactShake: 0,
  impactFlash: 0,
  collisionCooldown: 0,
  analogSteer: 0,
  steerMode: 'slider',

  keys: { throttle: 0, brake: 0, left: 0, right: 0, handbrake: 0 }
};

try {
  const saved = localStorage.getItem('apex_gt_pr_best_v4');
  if (saved) state.bestLapTime = parseFloat(saved);
} catch (e) {}

const car = {
  x: 0, y: 0, z: 0,
  vx: 0, vz: 0,
  heading: 0,
  yawRate: 0,
  steerInput: 0,
  steerAngle: 0,
  wheelSpin: 0,
  speed: 0,
  speedKmh: 0,
  rpm: CONFIG.idleRPM,
  gear: 2,
  shiftTimer: 0,
  throttle: 0,
  brake: 0,
  handbrake: 0,
  absActive: false,
  tcsActive: false,
  onRoad: true,
  onKerb: false,
  roadPitch: 0,
  suspPitch: 0,
  suspRoll: 0,
  kerbBounce: 0,
  latG: 0,
  longG: 0,
  rearSlip: 0,
  frontSlip: 0,
  backfireTimer: 0,
  trackT: 0
};

const loadStatusEl = document.getElementById('load-status');
const loadFillEl = document.getElementById('load-fill');
const vignetteEl = document.getElementById('speed-vignette');
function setProgress(pct, msg) {
  loadFillEl.style.width = pct + '%';
  if (msg) loadStatusEl.textContent = msg;
}

// =========================================================================
// 2. RENDERER, SCENE, CRISP LIGHTING & POST-PROCESSING
// =========================================================================
const container = document.getElementById('canvas-container');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
const isMobileGPU = Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobileGPU ? 1.5 : 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.outputColorSpace = THREE.SRGBColorSpace;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(54, window.innerWidth / window.innerHeight, 0.1, 3200);

const postFX = createCinematicPostFX(renderer, scene, camera);
const composer = postFX.composer;
const bloomPass = postFX.bloomPass;
const hyperSky = createHyperSky(scene);
const particleFX = createParticleFX(scene);

const hemiLight = new THREE.HemisphereLight(0xffe4c4, 0x1d261f, 0.62);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xffcb88, 3.1);
sunLight.castShadow = true;
sunLight.shadow.mapSize.width = 2048;
sunLight.shadow.mapSize.height = 2048;
sunLight.shadow.camera.near = 4;
sunLight.shadow.camera.far = 260;
const dShadow = 46;
sunLight.shadow.camera.left = -dShadow;
sunLight.shadow.camera.right = dShadow;
sunLight.shadow.camera.top = dShadow;
sunLight.shadow.camera.bottom = -dShadow;
sunLight.shadow.bias = -0.00035;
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
const rockAlbedo = loadPBRTex('./assets/textures/rock_albedo.jpg', true, 16, 16);
const rockNormal = loadPBRTex('./assets/textures/rock_normal.jpg', false, 16, 16);
const barkAlbedo = loadPBRTex('./assets/textures/bark_albedo.jpg', true, 2, 4);
const barkNormal = loadPBRTex('./assets/textures/bark_normal.jpg', false, 2, 4);

const ferrariAOTex = texLoader.load('./assets/textures/ferrari_ao.png');
const waterNormalsTex = loadPBRTex('./assets/textures/waternormals.jpg', false, 1, 1);

function createKerbTexture() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#c81e1e'; ctx.fillRect(0, 0, 64, 128);
  ctx.fillStyle = '#eceff4'; ctx.fillRect(0, 128, 64, 128);
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  for (let y = 0; y < 256; y += 6) ctx.fillRect(0, y, 64, 2);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(8, maxAniso); tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createStartLineTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const ctx = c.getContext('2d');
  for (let y = 0; y < 64; y += 16)
    for (let x = 0; x < 256; x += 16) {
      ctx.fillStyle = ((x / 16 + y / 16) % 2 === 0) ? '#f1f5f9' : '#111827';
      ctx.fillRect(x, y, 16, 16);
    }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createChevronTex() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#facc15'; ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#111827';
  ctx.beginPath();
  ctx.moveTo(28, 16); ctx.lineTo(74, 16); ctx.lineTo(108, 64); ctx.lineTo(74, 112); ctx.lineTo(28, 112); ctx.lineTo(62, 64);
  ctx.closePath(); ctx.fill();
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createDistanceBoardTex(meters) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f8fafc'; ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#dc2626'; ctx.lineWidth = 10; ctx.strokeRect(5, 5, 246, 118);
  ctx.fillStyle = '#0f172a'; ctx.font = '800 72px Inter, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(meters), 128, 68);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const rgbeLoader = new RGBELoader();
const hdrCache = {};
const HDR_PRESETS = [
  {
    name: 'Sunset',
    file: './assets/hdr/venice_sunset_1k.hdr',
    sunCol: 0xffc682, sunInt: 3.1, sunPos: [-120, 32, -110],
    hemiSky: 0xffe0b8, hemiGround: 0x1e261f, hemiInt: 0.62,
    fogCol: 0xd4a482, fogDensity: 0.00042, exposure: 1.12, // Crisp low haze — no milky washout!
    waterCol: 0x08344a, lampGlow: 1.4, autoLights: false
  },
  {
    name: 'Daylight',
    file: './assets/hdr/blouberg_sunrise_2_1k.hdr',
    sunCol: 0xfffaf0, sunInt: 3.2, sunPos: [85, 145, 70],
    hemiSky: 0xdbeeff, hemiGround: 0x2e3b2b, hemiInt: 0.78,
    fogCol: 0xbdd5e8, fogDensity: 0.00032, exposure: 1.0,
    waterCol: 0x074d73, lampGlow: 0.0, autoLights: false
  },
  {
    name: 'Midnight',
    file: './assets/hdr/moonless_golf_1k.hdr',
    sunCol: 0x7c9ad9, sunInt: 0.45, sunPos: [-80, 95, 85],
    hemiSky: 0x1d2b4f, hemiGround: 0x070a12, hemiInt: 0.42,
    fogCol: 0x070d1c, fogDensity: 0.0012, exposure: 1.18,
    waterCol: 0x030e1c, lampGlow: 5.0, autoLights: true
  }
];

const streetLampMats = [];
let hyperOcean = null;
let roadUniforms = null;
let hyperArch = null;
let hyperFoliage = null;
let hyperLighting = null;
let carMatRig = null;
const _sunDirVec = new THREE.Vector3(-120, 32, -110).normalize();
const _sunScreenPos = new THREE.Vector2(0.5, 0.5);
const _sunWorldTmp = new THREE.Vector3();
const _carWorldTmp = new THREE.Vector3();

async function applyTimeOfDay(mode) {
  state.timeMode = mode;
  const p = HDR_PRESETS[mode];
  document.getElementById('btn-time').textContent = p.name;

  sunLight.color.setHex(p.sunCol); sunLight.intensity = p.sunInt;
  hemiLight.color.setHex(p.hemiSky); hemiLight.groundColor.setHex(p.hemiGround); hemiLight.intensity = p.hemiInt;
  scene.fog = new THREE.FogExp2(p.fogCol, p.fogDensity);
  renderer.toneMappingExposure = p.exposure;
  streetLampMats.forEach(m => { m.emissiveIntensity = p.lampGlow; });
  setHeadlights(p.autoLights);

  _sunDirVec.set(p.sunPos[0], p.sunPos[1], p.sunPos[2]).normalize();
  if (hyperSky) hyperSky.setPreset(mode, _sunDirVec);

  if (hdrCache[p.file]) {
    scene.environment = hdrCache[p.file];
    scene.background = null;
    return;
  }

  return new Promise((resolve) => {
    rgbeLoader.load(p.file, (tex) => {
      tex.mapping = THREE.EquirectangularReflectionMapping;
      hdrCache[p.file] = tex;
      if (state.timeMode === mode) {
        scene.environment = tex;
        scene.background = null;
      }
      resolve();
    }, undefined, () => resolve());
  });
}

// =========================================================================
// 4. AMALFI COASTAL CIRCUIT — ZERO GRASS CLIPPING, REAL 3D TREES & MOUNTAINS
// =========================================================================
const controlPts = [
  new THREE.Vector3(0, 6.0, -240),
  new THREE.Vector3(0, 6.0, 0),
  new THREE.Vector3(0, 6.2, 260),
  new THREE.Vector3(12, 8.0, 440),
  new THREE.Vector3(95, 13.0, 565),
  new THREE.Vector3(245, 19.5, 590),
  new THREE.Vector3(395, 22.0, 510),
  new THREE.Vector3(465, 17.5, 360),
  new THREE.Vector3(385, 13.5, 225),
  new THREE.Vector3(435, 16.5, 65),
  new THREE.Vector3(565, 23.0, -85),
  new THREE.Vector3(555, 26.5, -265),
  new THREE.Vector3(410, 24.5, -425),
  new THREE.Vector3(215, 16.5, -460),
  new THREE.Vector3(65, 10.0, -390)
];

const trackCurve = new THREE.CatmullRomCurve3(controlPts, true, 'catmullrom', 0.5);
const trackLength = trackCurve.getLength();
const trackSamples = [];

for (let i = 0; i < CONFIG.samples; i++) {
  const t = i / CONFIG.samples;
  const pos = trackCurve.getPointAt(t);
  const tangent = trackCurve.getTangentAt(t).normalize();
  const right = new THREE.Vector3().crossVectors(tangent, new THREE.Vector3(0, 1, 0)).normalize();
  const tanNext = trackCurve.getTangentAt(((i + 4) % CONFIG.samples) / CONFIG.samples).normalize();
  const curvature = tangent.x * tanNext.z - tangent.z * tanNext.x;
  trackSamples.push({ t, pos, tangent, right, curvature });
}

function sampleTrackClosest(wx, wz, hintT) {
  let bestIdx = 0, bestDistSq = Infinity;
  const N = trackSamples.length;
  const startIdx = Math.floor(((hintT % 1) + 1) % 1 * N);
  for (let offset = -32; offset <= 32; offset++) {
    const idx = (startIdx + offset + N) % N;
    const p = trackSamples[idx].pos;
    const dx = wx - p.x, dz = wz - p.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestDistSq) { bestDistSq = d2; bestIdx = idx; }
  }
  if (bestDistSq > 2500) {
    for (let i = 0; i < N; i++) {
      const p = trackSamples[i].pos;
      const dx = wx - p.x, dz = wz - p.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) { bestDistSq = d2; bestIdx = i; }
    }
  }
  const s = trackSamples[bestIdx];
  const sNext = trackSamples[(bestIdx + 1) % N];
  const segX = sNext.pos.x - s.pos.x, segZ = sNext.pos.z - s.pos.z;
  const segLenSq = segX * segX + segZ * segZ || 1;
  const proj = Math.max(0, Math.min(1, ((wx - s.pos.x) * segX + (wz - s.pos.z) * segZ) / segLenSq));
  const cx = s.pos.x + segX * proj, cy = s.pos.y + (sNext.pos.y - s.pos.y) * proj, cz = s.pos.z + segZ * proj;
  const lateral = (wx - cx) * s.right.x + (wz - cz) * s.right.z;
  const tan = s.tangent.clone().lerp(sNext.tangent, proj).normalize();

  return { t: (bestIdx + proj) / N, y: cy, lateral, dist: Math.abs(lateral), centerX: cx, centerZ: cz, tangent: tan, right: s.right, curvature: s.curvature };
}

// GUARANTEED ZERO TERRAIN-OVER-ROAD CLIPPING:
// Carves a generous 32m-wide recessed corridor around the entire spline so even coarse mesh triangles stay strictly below the asphalt!
function computeTerrainHeight(gx, gz) {
  const info = sampleTrackClosest(gx, gz, 0);
  const inTunnelZone = info.t >= CONFIG.tunnelStartT && info.t <= CONFIG.tunnelEndT;

  if (inTunnelZone && info.dist < 42) {
    const archCover = Math.cos((info.dist / 42) * Math.PI * 0.5);
    return info.y + 11.5 + archCover * 26.0;
  }

  // Wide recessed corridor: 32m half-width strictly below road elevation!
  const clearRadius = 30.0;
  if (info.dist < clearRadius) {
    return info.y - 1.4;
  }

  const blend = Math.max(0, Math.min(1, (info.dist - clearRadius) / 28.0));
  let naturalY;
  if (gx < -34) {
    const seaDrop = Math.min(26, (-34 - gx) * 0.25);
    naturalY = Math.max(-16, 3.0 - seaDrop + Math.sin(gz * 0.015) * 2.0);
  } else {
    const inlandRise = Math.max(0, gx - 290) * 0.17;
    const distC = Math.hypot(gx - 260, gz - 40);
    const rim = Math.max(0, (distC - 560) * 0.20);
    const rolling = Math.abs(Math.sin(gx * 0.007 + gz * 0.0055)) * 28 + Math.sin(gx * 0.02) * Math.cos(gz * 0.018) * 6.5;
    naturalY = Math.max(2.0, rolling + inlandRise + rim);
  }
  return (info.y - 1.4) * (1 - blend) + naturalY * blend;
}

let roadMat;

function buildWorld() {
  const N = CONFIG.samples;
  const halfW = CONFIG.trackWidth * 0.5;
  const kerbW = 1.05;
  const railDist = halfW + CONFIG.shoulderWidth + 0.6;

  const roadPos = [], roadUv = [], roadIdx = [];
  const kerbPos = [], kerbUv = [], kerbIdx = [];
  const shoulderPos = [], shoulderIdx = [];
  const railPos = [], railIdx = [];
  const postMatrices = [];
  const reflectorMatrices = [];
  let distAccum = 0;

  for (let i = 0; i <= N; i++) {
    const s = trackSamples[i % N];
    if (i > 0) distAccum += s.pos.distanceTo(trackSamples[(i - 1) % N].pos);
    // Tight 7.5m dash repeat = electric sensation of speed!
    const vCoord = distAccum / 7.5;

    const pL = s.pos.clone().addScaledVector(s.right, -halfW);
    const pR = s.pos.clone().addScaledVector(s.right, halfW);
    roadPos.push(pL.x, pL.y + 0.05, pL.z, pR.x, pR.y + 0.05, pR.z);
    roadUv.push(0, vCoord, 1, vCoord);

    const kLOut = s.pos.clone().addScaledVector(s.right, -(halfW + kerbW));
    const kROut = s.pos.clone().addScaledVector(s.right, halfW + kerbW);
    kerbPos.push(
      kLOut.x, kLOut.y + 0.09, kLOut.z, pL.x, pL.y + 0.06, pL.z,
      pR.x, pR.y + 0.06, pR.z, kROut.x, kROut.y + 0.09, kROut.z
    );
    const kv = distAccum / 3.0;
    kerbUv.push(0, kv, 1, kv, 0, kv, 1, kv);

    // Wide sculpted gravel/grass road apron blending cleanly down to terrain (zero gaps & zero clipping!)
    const sLOut = s.pos.clone().addScaledVector(s.right, -(railDist + 2.2));
    const sROut = s.pos.clone().addScaledVector(s.right, railDist + 2.2);
    const rL = s.pos.clone().addScaledVector(s.right, -railDist);
    const rR = s.pos.clone().addScaledVector(s.right, railDist);
    shoulderPos.push(
      kLOut.x, kLOut.y + 0.02, kLOut.z, sLOut.x, sLOut.y - 0.14, sLOut.z,
      kROut.x, kROut.y + 0.02, kROut.z, sROut.x, sROut.y - 0.14, sROut.z
    );

    railPos.push(
      rL.x, rL.y + 0.42, rL.z, rL.x, rL.y + 0.88, rL.z,
      rR.x, rR.y + 0.42, rR.z, rR.x, rR.y + 0.88, rR.z
    );

    if (i < N) {
      const b = i * 2;
      roadIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      const kb = i * 4;
      kerbIdx.push(kb, kb + 1, kb + 4, kb + 1, kb + 5, kb + 4);
      kerbIdx.push(kb + 2, kb + 3, kb + 6, kb + 3, kb + 7, kb + 6);
      const sb = i * 4;
      shoulderIdx.push(sb, sb + 1, sb + 4, sb + 1, sb + 5, sb + 4);
      shoulderIdx.push(sb + 2, sb + 6, sb + 3, sb + 3, sb + 6, sb + 7);
      const rb = i * 4;
      railIdx.push(rb, rb + 1, rb + 4, rb + 1, rb + 5, rb + 4);
      railIdx.push(rb + 2, rb + 6, rb + 3, rb + 3, rb + 6, rb + 7);

      const m = new THREE.Matrix4();
      const rotY = Math.atan2(s.tangent.x, s.tangent.z);
      [rL, rR].forEach(rp => {
        m.makeRotationY(rotY); m.setPosition(rp.x, rp.y + 0.44, rp.z);
        postMatrices.push(m.clone());
        if (i % 2 === 0) {
          m.setPosition(rp.x, rp.y + 0.92, rp.z);
          reflectorMatrices.push(m.clone());
        }
      });
    }
  }

  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPos, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUv, 2));
  roadGeo.setIndex(roadIdx); roadGeo.computeVertexNormals();

  const hyperRoad = createHyperRoadMaterial({
    asphaltAlbedo, asphaltNormal, asphaltRoughDry, asphaltRoughWet
  });
  roadMat = hyperRoad.material;
  roadUniforms = hyperRoad.uniforms;
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  scene.add(roadMesh);

  const kerbGeo = new THREE.BufferGeometry();
  kerbGeo.setAttribute('position', new THREE.Float32BufferAttribute(kerbPos, 3));
  kerbGeo.setAttribute('uv', new THREE.Float32BufferAttribute(kerbUv, 2));
  kerbGeo.setIndex(kerbIdx); kerbGeo.computeVertexNormals();
  const kerbMesh = new THREE.Mesh(kerbGeo, new THREE.MeshStandardMaterial({ map: createKerbTexture(), roughness: 0.72 }));
  kerbMesh.receiveShadow = true; scene.add(kerbMesh);

  const shoulderGeo = new THREE.BufferGeometry();
  shoulderGeo.setAttribute('position', new THREE.Float32BufferAttribute(shoulderPos, 3));
  shoulderGeo.setIndex(shoulderIdx); shoulderGeo.computeVertexNormals();
  const shoulderMesh = new THREE.Mesh(shoulderGeo, new THREE.MeshStandardMaterial({ color: 0x5c574d, roughness: 0.96, side: THREE.DoubleSide }));
  shoulderMesh.receiveShadow = true; scene.add(shoulderMesh);

  const railGeo = new THREE.BufferGeometry();
  railGeo.setAttribute('position', new THREE.Float32BufferAttribute(railPos, 3));
  railGeo.setIndex(railIdx); railGeo.computeVertexNormals();
  const railMesh = new THREE.Mesh(railGeo, new THREE.MeshStandardMaterial({ color: 0xb0b8c5, metalness: 0.85, roughness: 0.25, side: THREE.DoubleSide }));
  railMesh.castShadow = true; railMesh.receiveShadow = true; scene.add(railMesh);

  const postInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.14, 0.9, 0.14), new THREE.MeshStandardMaterial({ color: 0x525b68, metalness: 0.75, roughness: 0.35 }), postMatrices.length);
  postMatrices.forEach((mat, i) => postInst.setMatrixAt(i, mat)); scene.add(postInst);

  const reflInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 0.12, 0.16), new THREE.MeshStandardMaterial({ color: 0xff3b3b, emissive: 0xff2222, emissiveIntensity: 2.0 }), reflectorMatrices.length);
  reflectorMatrices.forEach((mat, i) => reflInst.setMatrixAt(i, mat)); scene.add(reflInst);

  // Corner Apex Chevrons
  const chevMat = new THREE.MeshStandardMaterial({ map: createChevronTex(), roughness: 0.35, emissive: 0x332200, emissiveIntensity: 0.28 });
  const chevGeo = new THREE.BoxGeometry(1.15, 0.9, 0.1);
  for (let i = 0; i < N; i += 4) {
    const s = trackSamples[i];
    if (Math.abs(s.curvature) > 0.085) {
      const outsideSign = s.curvature > 0 ? -1 : 1;
      const board = new THREE.Mesh(chevGeo, chevMat);
      board.position.set(s.pos.x + s.right.x * outsideSign * (railDist + 0.55), s.pos.y + 1.35, s.pos.z + s.right.z * outsideSign * (railDist + 0.55));
      board.rotation.y = Math.atan2(s.tangent.x, s.tangent.z) + (outsideSign < 0 ? Math.PI : 0);
      scene.add(board);
    }
  }

  // Start/Finish Gantry + 2 Extra Highway Sector Arches (huge speed parallax!)
  const pillarMat = new THREE.MeshStandardMaterial({ color: 0x1b202b, metalness: 0.78, roughness: 0.28 });
  const beamMat = new THREE.MeshStandardMaterial({ color: 0x0e121a, metalness: 0.65, roughness: 0.25 });
  const ledRedMat = new THREE.MeshStandardMaterial({ color: 0xff2222, emissive: 0xff2222, emissiveIntensity: 2.6 });

  [0.05, 0.12, 0.88].forEach((tPos, idx) => {
    const s = trackSamples[Math.floor(tPos * N)];
    const g = new THREE.Group();
    const pL = new THREE.Mesh(new THREE.BoxGeometry(0.95, 8.8, 0.95), pillarMat); pL.position.set(-(halfW + 2.4), 4.4, 0); pL.castShadow = true;
    const pR = new THREE.Mesh(new THREE.BoxGeometry(0.95, 8.8, 0.95), pillarMat); pR.position.set(halfW + 2.4, 4.4, 0); pR.castShadow = true;
    const bm = new THREE.Mesh(new THREE.BoxGeometry(CONFIG.trackWidth + 5.8, idx === 0 ? 1.8 : 1.1, 1.2), beamMat); bm.position.set(0, 8.2, 0); bm.castShadow = true;
    const st = new THREE.Mesh(new THREE.BoxGeometry(CONFIG.trackWidth + 5.85, 0.2, 1.26), ledRedMat); st.position.set(0, 7.5, 0);
    g.add(pL, pR, bm, st);
    g.position.copy(s.pos); g.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);
    scene.add(g);

    if (idx === 0) {
      const sp = new THREE.Mesh(new THREE.PlaneGeometry(CONFIG.trackWidth - 0.6, 3.0), new THREE.MeshStandardMaterial({ map: createStartLineTexture(), roughness: 0.65 }));
      sp.rotation.x = -Math.PI / 2; sp.position.set(s.pos.x, s.pos.y + 0.08, s.pos.z);
      sp.rotation.z = -Math.atan2(s.tangent.x, s.tangent.z); sp.receiveShadow = true; scene.add(sp);
    }
  });

  // Illuminated Mountain Tunnel
  const tunnelStartIdx = Math.floor(CONFIG.tunnelStartT * N);
  const tunnelEndIdx = Math.floor(CONFIG.tunnelEndT * N);
  const tunnelRadius = halfW + 3.2;
  const tunnelArchGeo = new THREE.CylinderGeometry(tunnelRadius, tunnelRadius, 9.2, 18, 1, true, 0, Math.PI);
  tunnelArchGeo.rotateZ(Math.PI / 2); tunnelArchGeo.rotateY(Math.PI / 2);
  const tunnelMat = new THREE.MeshStandardMaterial({ map: rockAlbedo, normalMap: rockNormal, color: 0x3b4048, roughness: 0.9, side: THREE.DoubleSide });
  const tunnelLampMat = new THREE.MeshStandardMaterial({ color: 0xffedd5, emissive: 0xffa63d, emissiveIntensity: 4.6 });
  const tunnelLampGeo = new THREE.BoxGeometry(2.4, 0.22, 1.2);

  for (let i = tunnelStartIdx; i <= tunnelEndIdx; i++) {
    const s = trackSamples[i % N];
    const arch = new THREE.Mesh(tunnelArchGeo, tunnelMat);
    arch.position.set(s.pos.x, s.pos.y - 0.4, s.pos.z); arch.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);
    scene.add(arch);
    if (i % 4 === 0) {
      const lamp = new THREE.Mesh(tunnelLampGeo, tunnelLampMat);
      lamp.position.set(s.pos.x, s.pos.y + tunnelRadius - 0.9, s.pos.z); lamp.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);
      scene.add(lamp);
// Dynamic tunnel PointLights managed by pooled gfx_lighting.js
    }
  }

  // Braking Distance Boards
  [0.24, 0.44, 0.78].forEach(baseT => {
    [150, 100, 50].forEach((m, idx) => {
      const s = trackSamples[Math.floor(((baseT - idx * 0.015) % 1 + 1) % 1 * N)];
      const board = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.8, 0.1), new THREE.MeshStandardMaterial({ map: createDistanceBoardTex(m), roughness: 0.45 }));
      board.position.set(s.pos.x + s.right.x * (railDist + 1.0), s.pos.y + 1.3, s.pos.z + s.right.z * (railDist + 1.0));
      board.rotation.y = Math.atan2(s.tangent.x, s.tangent.z) + Math.PI; scene.add(board);
    });
  });

  // Hyper-Realistic Mediterranean Ocean (Gerstner swells + sun glitter path + Fresnel)
  hyperOcean = createHyperOcean(scene, waterNormalsTex);

  // Triplanar-Blended Mediterranean Terrain (zero cliff stretching!)
  const groundGeo = new THREE.PlaneGeometry(2600, 2600, 180, 180);
  groundGeo.rotateX(-Math.PI / 2);
  const gPos = groundGeo.attributes.position;
  for (let i = 0; i < gPos.count; i++) {
    gPos.setY(i, computeTerrainHeight(gPos.getX(i), gPos.getZ(i)));
  }
  groundGeo.computeVertexNormals();
  const hyperTerrainMat = createHyperTerrainMaterial({
    grassAlbedo, grassNormal, rockAlbedo, rockNormal
  });
  const groundMesh = new THREE.Mesh(groundGeo, hyperTerrainMat);
  groundMesh.receiveShadow = true;
  scene.add(groundMesh);

  // High-Resolution 2.5m Trackside Coastal Embankment & Cliff Ribbon
  buildTracksideSkirt(scene, trackSamples, computeTerrainHeight, hyperTerrainMat, CONFIG.trackWidth, CONFIG.shoulderWidth);

  // Sculpted Stratified Limestone Cliffs & Coastal Sea-Stacks (strictly >24m from road)
  const cliffRockMat = new THREE.MeshStandardMaterial({
    map: rockAlbedo, normalMap: rockNormal, normalScale: new THREE.Vector2(1.2, 1.2),
    color: 0xc2b29b, roughness: 0.92, metalness: 0.02
  });
  buildCoastalCliffs(scene, trackCurve, sampleTrackClosest, computeTerrainHeight, cliffRockMat);

  // Multi-Species Wind-Animated 3D Mediterranean Flora (Stone Pines, Cypresses, Olives, Bougainvillea)
  hyperFoliage = buildMediterraneanFoliage(scene, trackCurve, sampleTrackClosest, computeTerrainHeight, { barkAlbedo, barkNormal });

  // Amalfi Coastal Villas, Live LED FIA Gantry, Delineators & Lighthouse
  hyperArch = buildAmalfiArchitecture(scene, trackCurve, trackSamples, sampleTrackClosest, computeTerrainHeight);

  // Tunnel Interior Lighting, Cat's-Eye Road Studs & Texel-Snapped Shadow Stabilizer
  hyperLighting = createHyperLighting(scene, trackCurve, trackSamples);

  // Closely Spaced Roadside Streetlamps (huge speed feel!)
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x262d38, metalness: 0.82, roughness: 0.28 });
  const bulbMat = new THREE.MeshStandardMaterial({ color: 0xfff5e4, emissive: 0xffb85c, emissiveIntensity: 1.4 });
  streetLampMats.push(bulbMat);
  const poleGeo = new THREE.CylinderGeometry(0.08, 0.12, 7.6, 6);
  const armGeo = new THREE.BoxGeometry(2.2, 0.11, 0.11);
  const bulbGeo = new THREE.BoxGeometry(0.8, 0.14, 0.32);

  for (let i = 0; i < N; i += 10) {
    const t = i / N;
    if (t >= CONFIG.tunnelStartT && t <= CONFIG.tunnelEndT) continue;
    const s = trackSamples[i];
    const side = (i % 20 === 0) ? 1 : -1;
    const dist = railDist + 0.8;
    const g = new THREE.Group();
    const pole = new THREE.Mesh(poleGeo, poleMat); pole.position.y = 3.8;
    const arm = new THREE.Mesh(armGeo, poleMat); arm.position.set(-side * 1.0, 7.5, 0);
    const bulb = new THREE.Mesh(bulbGeo, bulbMat); bulb.position.set(-side * 1.85, 7.38, 0);
    g.add(pole, arm, bulb);
    g.position.set(s.pos.x + s.right.x * side * dist, s.pos.y, s.pos.z + s.right.z * side * dist);
    g.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);
    scene.add(g);
  }
}

buildWorld();

// =========================================================================
// 5. STUDIO-GRADE FERRARI 458 + SMART AI FERRARI RACERS
// =========================================================================
const carRoot = new THREE.Group();
const carBodyGroup = new THREE.Group();
carRoot.add(carBodyGroup);
scene.add(carRoot);

const playerAOPlane = new THREE.Mesh(
  new THREE.PlaneGeometry(0.655 * 4, 1.3 * 4),
  new THREE.MeshBasicMaterial({ map: ferrariAOTex, blending: THREE.MultiplyBlending, premultipliedAlpha: true, transparent: true, depthWrite: false })
);
playerAOPlane.rotation.x = -Math.PI / 2;
playerAOPlane.position.y = 0.06;
carRoot.add(playerAOPlane);

const bodyPaintMat = new THREE.MeshPhysicalMaterial({
  color: 0xb9121b, metalness: 0.72, roughness: 0.14, clearcoat: 1.0, clearcoatRoughness: 0.03, envMapIntensity: 1.9
});
const glassMat = new THREE.MeshPhysicalMaterial({
  color: 0x0b121c, metalness: 0.15, roughness: 0.04, transparent: true, opacity: 0.56, clearcoat: 1.0, envMapIntensity: 1.9
});
const taillightMat = new THREE.MeshStandardMaterial({
  color: 0xb91c1c, emissive: 0xff1e1e, emissiveIntensity: 0.9, roughness: 0.15, metalness: 0.2
});
const headlightLensMat = new THREE.MeshStandardMaterial({
  color: 0xffffff, emissive: 0xeef8ff, emissiveIntensity: 1.2, roughness: 0.1
});

const headSpotL = new THREE.SpotLight(0xf6f9ff, 0, 130, Math.PI / 5.2, 0.45, 1.2);
headSpotL.position.set(-0.68, 0.64, 2.05); headSpotL.target.position.set(-0.9, 0.05, 24);
carBodyGroup.add(headSpotL, headSpotL.target);

const headSpotR = new THREE.SpotLight(0xf6f9ff, 0, 130, Math.PI / 5.2, 0.45, 1.2);
headSpotR.position.set(0.68, 0.64, 2.05); headSpotR.target.position.set(0.9, 0.05, 24);
carBodyGroup.add(headSpotR, headSpotR.target);

const flameMat = new THREE.MeshBasicMaterial({ color: 0x60a5fa, transparent: true, opacity: 0.0 });
[-0.14, 0, 0.14].forEach(x => {
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.46, 8), flameMat);
  flame.rotation.x = -Math.PI / 2; flame.position.set(x, 0.34, -2.35);
  carBodyGroup.add(flame);
});

let ferrariWheelsSpin = [];
let ferrariSteerPivots = [];
let ferrariSteeringWheel = null;
let steeringWheelBaseQuat = null;
const aiCars = [];
const aiPaintColors = [0xe5b312, 0x143a8a, 0xa8b2c0, 0x13161d, 0x0b553a];

function loadFerrariModels() {
  return new Promise((resolve) => {
    setProgress(35, 'Decoding Ferrari 458 Italia 3D Mesh...');
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath('./assets/draco/');
    const gltfLoader = new GLTFLoader();
    gltfLoader.setDRACOLoader(dracoLoader);

    gltfLoader.load('./assets/ferrari.glb', (gltf) => {
      const baseScene = gltf.scene.children[0];

      // 1. Spawn 5 Smart AI Ferrari Racers (with individual brake lights!)
      aiPaintColors.forEach((hex, idx) => {
        const aiRoot = new THREE.Group();
        const aiModel = baseScene.clone(true);
        aiModel.rotation.y = Math.PI;
        const aiPaint = bodyPaintMat.clone(); aiPaint.color.setHex(hex);
        const aiTailMat = taillightMat.clone();
        const aiWheels = [];

        aiModel.traverse((child) => {
          if (child.isMesh) {
            child.castShadow = true; child.receiveShadow = true;
            if (child.material) {
              const mn = child.material.name || '';
              if (mn === 'Body_Color' || child.name === 'body') child.material = aiPaint;
              else if (mn === 'Glass_Gray' || child.name === 'glass') child.material = glassMat;
              else if (mn === 'Taillight_Glass' || child.name === 'lights_red') child.material = aiTailMat;
              else if (mn === 'Projector_Glass' || child.name === 'leds') child.material = headlightLensMat;
              else child.material.envMapIntensity = 1.25;
            }
          }
        });
        ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'].forEach(wn => {
          const w = aiModel.getObjectByName(wn);
          if (w) aiWheels.push({ obj: w, baseX: w.rotation.x });
        });

        aiRoot.add(aiModel, playerAOPlane.clone());
        scene.add(aiRoot);

        aiCars.push({
          mesh: aiRoot, wheels: aiWheels, tailMat: aiTailMat, wheelSpin: 0,
          t: (0.09 + idx * 0.18) % 1,
          baseLane: (idx % 2 === 0) ? 2.6 : -2.6,
          lane: (idx % 2 === 0) ? 2.6 : -2.6,
          speed: 32 + idx * 4,
          maxSpeed: 48 + (idx % 3) * 8 // 170-230 km/h on straights, brakes for hairpins!
        });
      });

      // 2. Configure Player Ferrari
      const model = baseScene;
      model.rotation.y = Math.PI;
      model.traverse((child) => {
        if (child.isMesh) {
          child.castShadow = true; child.receiveShadow = true;
          if (child.material) {
            const mName = child.material.name || '';
            if (mName === 'Body_Color' || child.name === 'body') child.material = bodyPaintMat;
            else if (mName === 'Glass_Gray' || child.name === 'glass') child.material = glassMat;
            else if (mName === 'Taillight_Glass' || child.name === 'lights_red') child.material = taillightMat;
            else if (mName === 'Projector_Glass' || child.name === 'leds') child.material = headlightLensMat;
            else child.material.envMapIntensity = 1.35;
          }
        }
      });

      const wFL = model.getObjectByName('wheel_fl');
      const wFR = model.getObjectByName('wheel_fr');
      const wRL = model.getObjectByName('wheel_rl');
      const wRR = model.getObjectByName('wheel_rr');
      ferrariSteeringWheel = model.getObjectByName('steering_wheel');
      if (ferrariSteeringWheel) steeringWheelBaseQuat = ferrariSteeringWheel.quaternion.clone();

      [wFL, wFR].forEach(w => {
        if (!w || !w.parent) return;
        const pivot = new THREE.Group();
        pivot.position.copy(w.position);
        w.parent.add(pivot);
        w.position.set(0, 0, 0);
        pivot.add(w);
        ferrariSteerPivots.push(pivot);
        ferrariWheelsSpin.push({ obj: w, baseX: w.rotation.x });
      });
      if (wRL) ferrariWheelsSpin.push({ obj: wRL, baseX: wRL.rotation.x });
      if (wRR) ferrariWheelsSpin.push({ obj: wRR, baseX: wRR.rotation.x });

      carBodyGroup.add(model);
      carMatRig = enhanceFerrariMaterials(model, renderer, scene, {
        bodyPaintMat, glassMat, taillightMat, headlightLensMat
      });
      setProgress(86, 'Initializing Speed & Physics Engine...');
      resolve();
    }, (xhr) => {
      if (xhr.total) setProgress(35 + Math.round((xhr.loaded / xhr.total) * 45));
    }, () => resolve());
  });
}

function setHeadlights(on) {
  state.headlightsOn = on;
  headSpotL.intensity = on ? 7.2 : 0;
  headSpotR.intensity = on ? 7.2 : 0;
  headlightLensMat.emissiveIntensity = on ? 5.5 : 1.0;
  document.getElementById('lamp-lights').className = on ? 'flag on-blue' : 'flag';
  document.getElementById('lights-toggle').classList.toggle('active', on);
}

// =========================================================================
// 6. HIGH-SPEED 3D AIR STREAKS + RAIN + SMOKE + SKIDMARKS
// =========================================================================
// Subtle rushing wind streaks around periphery above 120 km/h (huge speed sensation!)
const STREAK_COUNT = 120;
const streakGeo = new THREE.BufferGeometry();
const streakPos = new Float32Array(STREAK_COUNT * 6);
for (let i = 0; i < STREAK_COUNT; i++) {
  const ang = Math.random() * Math.PI * 2;
  const rad = 2.6 + Math.random() * 6.0;
  const sx = Math.cos(ang) * rad;
  const sy = 0.5 + Math.abs(Math.sin(ang)) * 4.2;
  const sz = (Math.random() - 0.5) * 36;
  streakPos[i * 6] = sx; streakPos[i * 6 + 1] = sy; streakPos[i * 6 + 2] = sz;
  streakPos[i * 6 + 3] = sx; streakPos[i * 6 + 4] = sy; streakPos[i * 6 + 5] = sz - 2.8;
}
streakGeo.setAttribute('position', new THREE.BufferAttribute(streakPos, 3));
const streakMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.0 });
const speedStreaks = new THREE.LineSegments(streakGeo, streakMat);
carRoot.add(speedStreaks);

// Rain streaks
const RAIN_COUNT = 1800;
const rainGeo = new THREE.BufferGeometry();
const rainPos = new Float32Array(RAIN_COUNT * 6);
for (let i = 0; i < RAIN_COUNT; i++) {
  const rx = (Math.random() - 0.5) * 65, ry = Math.random() * 26, rz = (Math.random() - 0.5) * 65;
  rainPos[i * 6] = rx; rainPos[i * 6 + 1] = ry; rainPos[i * 6 + 2] = rz;
  rainPos[i * 6 + 3] = rx; rainPos[i * 6 + 4] = ry - 0.85; rainPos[i * 6 + 5] = rz;
}
rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
const rainLines = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0xcbe4ff, transparent: true, opacity: 0.44 }));
rainLines.visible = false;
scene.add(rainLines);

function setWetWeather(wet) {
  state.wetWeather = wet;
  roadMat.roughnessMap = wet ? asphaltRoughWet : asphaltRoughDry;
  roadMat.envMapIntensity = wet ? 2.5 : 1.35;
  roadMat.needsUpdate = true;
  rainLines.visible = wet;
  const btn = document.getElementById('btn-weather');
  btn.textContent = wet ? 'Rain' : 'Dry';
  btn.classList.toggle('active', wet);
  showToast(wet ? 'Wet Rain — Reflective Puddles' : 'Dry Tarmac');
}

const MAX_SMOKE = 95;
const smokePool = [];
const smokeGeo = new THREE.SphereGeometry(0.35, 7, 6);
for (let i = 0; i < MAX_SMOKE; i++) {
  const m = new THREE.Mesh(smokeGeo, new THREE.MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0, depthWrite: false }));
  m.visible = false; scene.add(m);
  smokePool.push({ mesh: m, life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0 });
}
let smokeCursor = 0;

function spawnSmoke(x, y, z, isDust, isSpray, intensity) {
  const p = smokePool[smokeCursor]; smokeCursor = (smokeCursor + 1) % MAX_SMOKE;
  p.life = 0.001; p.maxLife = 0.5 + Math.random() * 0.45;
  p.mesh.visible = true;
  p.mesh.position.set(x + (Math.random() - 0.5) * 0.25, y + 0.14, z + (Math.random() - 0.5) * 0.25);
  p.mesh.scale.setScalar(0.55 + intensity * 0.35);
  p.mesh.material.color.setHex(isDust ? 0xb59b78 : (isSpray ? 0xcbe4ff : 0xe2e8f0));
  p.mesh.material.opacity = Math.min(0.42, 0.16 + intensity * 0.26);
  p.vx = (Math.random() - 0.5) * 1.5; p.vy = 0.65 + Math.random() * 1.05; p.vz = (Math.random() - 0.5) * 1.5;
}

const MAX_SKIDS = 240;
const skidPool = [];
const skidGeo = new THREE.PlaneGeometry(0.32, 0.95);
skidGeo.rotateX(-Math.PI / 2);
const skidMat = new THREE.MeshBasicMaterial({ color: 0x0a0b0e, transparent: true, opacity: 0.52, depthWrite: false });
for (let i = 0; i < MAX_SKIDS; i++) {
  const m = new THREE.Mesh(skidGeo, skidMat); m.visible = false; scene.add(m); skidPool.push(m);
}
let skidCursor = 0, skidTimer = 0;
function placeSkid(x, y, z, heading) {
  const m = skidPool[skidCursor]; skidCursor = (skidCursor + 1) % MAX_SKIDS;
  m.visible = true; m.position.set(x, y + 0.08, z); m.rotation.y = heading;
}

// =========================================================================
// 7. WEB AUDIO V8 ENGINE SYNTHESIZER
// =========================================================================
let audioCtx = null, engOsc1, engOsc2, engSub, engFilter, engGain, screechFilter, screechGain, windFilter, windGain, masterGain;

function makeDistortionCurve(amount) {
  const n = 256, curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = ((3 + amount) * x * 20 * (Math.PI / 180)) / (Math.PI + amount * Math.abs(x));
  }
  return curve;
}

function initAudio() {
  if (state.audioInitialized) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AC();
    masterGain = audioCtx.createGain(); masterGain.gain.value = 0.0; masterGain.connect(audioCtx.destination);

    const shaper = audioCtx.createWaveShaper();
    shaper.curve = makeDistortionCurve(18); shaper.oversample = '2x';

    engFilter = audioCtx.createBiquadFilter(); engFilter.type = 'lowpass'; engFilter.frequency.value = 320; engFilter.Q.value = 3.2;
    engGain = audioCtx.createGain(); engGain.gain.value = 0.2;

    engOsc1 = audioCtx.createOscillator(); engOsc1.type = 'sawtooth'; engOsc1.frequency.value = 60;
    engOsc2 = audioCtx.createOscillator(); engOsc2.type = 'sawtooth'; engOsc2.frequency.value = 120;
    engSub = audioCtx.createOscillator(); engSub.type = 'triangle'; engSub.frequency.value = 30;

    const g2 = audioCtx.createGain(); g2.gain.value = 0.45;
    const gSub = audioCtx.createGain(); gSub.gain.value = 0.55;

    engOsc1.connect(shaper); engOsc2.connect(g2); g2.connect(shaper); engSub.connect(gSub); gSub.connect(shaper);
    shaper.connect(engFilter); engFilter.connect(engGain); engGain.connect(masterGain);
    engOsc1.start(); engOsc2.start(); engSub.start();

    const bufSize = audioCtx.sampleRate * 2;
    const noiseBuf = audioCtx.createBuffer(1, bufSize, audioCtx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;

    const sSrc = audioCtx.createBufferSource(); sSrc.buffer = noiseBuf; sSrc.loop = true;
    screechFilter = audioCtx.createBiquadFilter(); screechFilter.type = 'bandpass'; screechFilter.frequency.value = 1280; screechFilter.Q.value = 7.5;
    screechGain = audioCtx.createGain(); screechGain.gain.value = 0;
    sSrc.connect(screechFilter); screechFilter.connect(screechGain); screechGain.connect(masterGain); sSrc.start();

    const wSrc = audioCtx.createBufferSource(); wSrc.buffer = noiseBuf; wSrc.loop = true;
    windFilter = audioCtx.createBiquadFilter(); windFilter.type = 'lowpass'; windFilter.frequency.value = 320;
    windGain = audioCtx.createGain(); windGain.gain.value = 0;
    wSrc.connect(windFilter); windFilter.connect(windGain); windGain.connect(masterGain); wSrc.start();

    state.audioInitialized = true;
  } catch (e) {}
}

function setAudioEnabled(enabled) {
  if (enabled && !state.audioInitialized) initAudio();
  state.audioEnabled = enabled;
  if (audioCtx && audioCtx.state === 'suspended' && enabled) audioCtx.resume().catch(() => {});
  if (masterGain && audioCtx) masterGain.gain.setTargetAtTime(enabled ? 0.38 : 0.0, audioCtx.currentTime, 0.06);
  const btn = document.getElementById('btn-audio');
  btn.textContent = enabled ? 'Sound: On' : 'Sound';
  btn.classList.toggle('active', enabled);
}

function triggerCollisionSound(intensity) {
  if (!state.audioEnabled || !audioCtx || !masterGain) return;
  const now = audioCtx.currentTime;
  const lvl = Math.max(0.15, Math.min(1.0, intensity));
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(115 + lvl * 45, now);
  osc.frequency.exponentialRampToValueAtTime(28, now + 0.16);
  g.gain.setValueAtTime(0.42 * lvl, now);
  g.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
  osc.connect(g); g.connect(masterGain);
  osc.start(now); osc.stop(now + 0.2);

  const len = Math.floor(audioCtx.sampleRate * 0.16);
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.35));
  const noise = audioCtx.createBufferSource();
  noise.buffer = buf;
  const bp = audioCtx.createBiquadFilter();
  bp.type = 'bandpass'; bp.frequency.value = 1850; bp.Q.value = 2.4;
  const ng = audioCtx.createGain();
  ng.gain.setValueAtTime(0.28 * lvl, now);
  ng.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
  noise.connect(bp); bp.connect(ng); ng.connect(masterGain);
  noise.start(now);
}

function triggerExhaustPop() {
  if (!state.audioEnabled || !audioCtx) return;
  try {
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator(), g = audioCtx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(165, now); osc.frequency.exponentialRampToValueAtTime(38, now + 0.09);
    g.gain.setValueAtTime(state.inTunnel ? 0.52 : 0.36, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(g); g.connect(masterGain); osc.start(now); osc.stop(now + 0.13);
  } catch (e) {}
}

function updateAudio() {
  if (!state.audioEnabled || !audioCtx || !state.audioInitialized) return;
  const now = audioCtx.currentTime;
  const rpmNorm = Math.max(0, (car.rpm - CONFIG.idleRPM) / (CONFIG.maxRPM - CONFIG.idleRPM));
  const baseFreq = 38 + rpmNorm * 225;

  engOsc1.frequency.setTargetAtTime(baseFreq, now, 0.025);
  engOsc2.frequency.setTargetAtTime(baseFreq * 1.998, now, 0.025);
  engSub.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.025);

  const tunnelBoost = state.inTunnel ? 1.45 : 1.0;
  engFilter.Q.setTargetAtTime(state.inTunnel ? 6.2 : 3.0, now, 0.08);
  engFilter.frequency.setTargetAtTime((220 + rpmNorm * 2100 + car.throttle * 1150) * tunnelBoost, now, 0.035);
  engGain.gain.setTargetAtTime((0.15 + car.throttle * 0.15 + rpmNorm * 0.11) * (state.inTunnel ? 1.25 : 1.0), now, 0.04);

  const slipAmt = Math.max(0, Math.max(car.rearSlip, car.frontSlip) - 0.25);
  const speedFactor = Math.min(1, Math.abs(car.speed) / 10);
  screechGain.gain.setTargetAtTime((car.onRoad && !state.wetWeather) ? Math.min(0.24, slipAmt * 0.36 * speedFactor) : 0, now, 0.04);
  screechFilter.frequency.setTargetAtTime(1100 + Math.min(620, Math.abs(car.speed) * 14), now, 0.06);

  const rainNoise = state.wetWeather ? 0.04 : 0;
  windGain.gain.setTargetAtTime(Math.min(0.18, Math.pow(Math.abs(car.speed) / 72, 2) * 0.16 + rainNoise), now, 0.08);
  windFilter.frequency.setTargetAtTime((state.wetWeather ? 650 : 220) + Math.abs(car.speed) * 14, now, 0.08);
}

// =========================================================================
// 8. 120Hz VEHICLE PHYSICS ENGINE
// =========================================================================
function resetCarToTrack(atStart) {
  const t = atStart ? 0.052 : car.trackT;
  const p = trackCurve.getPointAt(((t % 1) + 1) % 1);
  const tan = trackCurve.getTangentAt(((t % 1) + 1) % 1).normalize();
  car.x = p.x; car.y = p.y; car.z = p.z;
  car.heading = Math.atan2(tan.x, tan.z);
  car.vx = 0; car.vz = 0; car.yawRate = 0;
  car.steerInput = 0; car.steerAngle = 0;
  car.speed = 0; car.speedKmh = 0; car.rpm = CONFIG.idleRPM; car.gear = 2;
  car.roadPitch = -Math.asin(Math.max(-0.5, Math.min(0.5, tan.y)));
  car.suspPitch = 0; car.suspRoll = 0; car.kerbBounce = 0;
  car.latG = 0; car.longG = 0; car.rearSlip = 0; car.frontSlip = 0; car.trackT = t;

  if (atStart) {
    state.lap = 1; state.lapStartTime = performance.now(); state.currentLapTime = 0;
    state.passedHalfway = false; state.lastTrackT = t;
  }
}
resetCarToTrack(true);

function getEngineTorque(rpm) {
  const r = Math.max(CONFIG.idleRPM, Math.min(CONFIG.maxRPM, rpm));
  if (r > CONFIG.redlineRPM) return 90;
  const x = (r - 6100) / 3700;
  return Math.max(330, 620 * Math.exp(-x * x * 0.60));
}

function shiftGear(delta) {
  const next = Math.max(0, Math.min(CONFIG.gearRatios.length - 1, car.gear + delta));
  if (next !== car.gear) {
    if ((delta < 0 && car.rpm > 4800) || (delta > 0 && car.rpm > 7800)) {
      car.backfireTimer = 0.13; triggerExhaustPop();
    }
    if (delta > 0) state.shiftKick = 1.0; // Tactile DCT upshift camera kick!
    car.gear = next; car.shiftTimer = 0.065;
  }
}

function stepPhysics(dt) {
  const rawThrottle = state.keys.throttle;
  const rawBrake = state.keys.brake;
  const rawSteer = state.keys.left - state.keys.right;
  const handbrake = state.keys.handbrake;

  let throttle = rawThrottle, brake = rawBrake;
  if (!state.manualTrans) {
    if (car.gear === 0) {
      if (rawThrottle > 0.1 && car.speed > -1.2) car.gear = 2;
      else { throttle = rawBrake; brake = rawThrottle; }
    } else if (rawBrake > 0.1 && car.speed < 0.5 && rawThrottle < 0.1) {
      car.gear = 0; throttle = rawBrake; brake = 0;
    }
  }

  car.throttle += (throttle - car.throttle) * Math.min(1, dt * 18);
  car.brake += (brake - car.brake) * Math.min(1, dt * 18);
  car.handbrake = handbrake;

  const sinH = Math.sin(car.heading), cosH = Math.cos(car.heading);
  const vForward = car.vx * sinH + car.vz * cosH;
  const vLeft = car.vx * cosH - car.vz * sinH;
  const absSpeed = Math.hypot(car.vx, car.vz);
  car.speed = vForward;
  car.speedKmh = Math.abs(vForward) * 3.6;

  car.steerAngle = computeSteeringAngle(car, state, CONFIG, dt, vForward, vLeft, absSpeed);

  const trackInfo = sampleTrackClosest(car.x, car.z, car.trackT);
  car.trackT = trackInfo.t; car.y = trackInfo.y;
  const halfW = CONFIG.trackWidth * 0.5;
  car.onKerb = trackInfo.dist > halfW - 0.3 && trackInfo.dist <= halfW + 1.3;
  car.onRoad = trackInfo.dist <= halfW + 1.3;
  state.inTunnel = car.trackT >= CONFIG.tunnelStartT && car.trackT <= CONFIG.tunnelEndT;

  const roadDirSign = (sinH * trackInfo.tangent.x + cosH * trackInfo.tangent.z) >= 0 ? 1 : -1;
  const slopeSin = Math.max(-0.35, Math.min(0.35, trackInfo.tangent.y * roadDirSign));
  car.roadPitch += (-Math.asin(slopeSin) - car.roadPitch) * Math.min(1, dt * 14);

  const weatherGrip = state.wetWeather ? 0.78 : 1.0;
  const surfaceGrip = (car.onRoad ? 1.0 : 0.62) * weatherGrip;
  const surfaceRollDrag = car.onRoad ? 0.013 : 0.068;

  if (car.shiftTimer > 0) car.shiftTimer -= dt;
  if (!state.manualTrans && car.gear >= 2 && car.shiftTimer <= 0) {
    if (car.rpm > 8650 && car.gear < CONFIG.gearRatios.length - 1) shiftGear(1);
    else if (car.rpm < 3400 && car.gear > 2) shiftGear(-1);
  }

  const gearRatio = CONFIG.gearRatios[car.gear];
  const wheelRpm = (vForward / (2 * Math.PI * CONFIG.wheelRadius)) * 60;
  const targetEngineRpm = gearRatio !== 0 ? Math.abs(wheelRpm * gearRatio * CONFIG.finalDrive) : CONFIG.idleRPM + car.throttle * 7200;
  const clutchRpm = Math.max(CONFIG.idleRPM + car.throttle * 3100, targetEngineRpm);
  car.rpm += (Math.min(CONFIG.maxRPM, clutchRpm) - car.rpm) * Math.min(1, dt * 18);

  const aeroDrag = 0.5 * CONFIG.airDensity * CONFIG.dragCoeff * CONFIG.frontalArea * absSpeed * absSpeed;
  const aeroDownforce = 0.5 * CONFIG.airDensity * CONFIG.downforceCoeff * CONFIG.frontalArea * absSpeed * absSpeed;
  const staticLoad = (CONFIG.carMass * CONFIG.gravity + aeroDownforce) * 0.5;
  const longTransfer = (CONFIG.cgHeight / CONFIG.wheelbase) * CONFIG.carMass * (car.longG * CONFIG.gravity);
  const loadFront = Math.max(1800, staticLoad - longTransfer);
  const loadRear = Math.max(1800, staticLoad + longTransfer);

  let driveForce = 0;
  if (gearRatio !== 0 && car.shiftTimer <= 0) {
    driveForce = (getEngineTorque(car.rpm) * car.throttle * gearRatio * CONFIG.finalDrive * 0.94) / CONFIG.wheelRadius;
  }

  const muPeak = 1.52 * surfaceGrip;
  const maxRearGrip = loadRear * muPeak;
  const maxFrontGrip = loadFront * muPeak;

  car.tcsActive = false;
  if (state.tcsEnabled && Math.abs(driveForce) > maxRearGrip * 0.95 && Math.abs(vForward) > 1.5) {
    driveForce = Math.sign(driveForce) * maxRearGrip * 0.93; car.tcsActive = true;
  }

  car.absActive = false;
  let brakeForce = car.brake * CONFIG.maxBrakeForce;
  const totalBrakeCap = (maxFrontGrip + maxRearGrip) * 0.94;
  if (brakeForce > totalBrakeCap && absSpeed > 3.5) {
    if (state.absEnabled) { brakeForce = totalBrakeCap; car.absActive = true; }
    else brakeForce = totalBrakeCap * 0.78;
  }

  const halfWB = CONFIG.wheelbase * 0.5;
  const vLatFront = vLeft + car.yawRate * halfWB;
  const vLatRear = vLeft - car.yawRate * halfWB;
  const vLongSafe = Math.max(2.6, Math.abs(vForward));
  const dirSign = vForward >= -0.1 ? 1 : -1;
  const alphaFront = Math.atan2(vLatFront, vLongSafe) - car.steerAngle * dirSign;
  const alphaRear = Math.atan2(vLatRear, vLongSafe);

  const frontBrakeDemand = Math.min(0.82, (brakeForce * 0.62) / maxFrontGrip);
  const rearLongDemand = Math.min(0.88, (Math.abs(driveForce) + brakeForce * 0.38) / maxRearGrip);
  const frontLatAvail = Math.sqrt(Math.max(0.18, 1 - frontBrakeDemand * frontBrakeDemand));
  const rearLatAvail = Math.sqrt(Math.max(0.14, 1 - rearLongDemand * rearLongDemand)) * (car.handbrake > 0.1 ? 0.32 : 1.0);

  const pacejka = (alpha, maxF, B) => -maxF * Math.sin(1.42 * Math.atan(B * alpha));
  const lowSpeedBlend = Math.min(1, absSpeed / 2.2);
  const fLatFront = pacejka(alphaFront, maxFrontGrip * frontLatAvail, 7.8) * lowSpeedBlend;
  const fLatRear = pacejka(alphaRear, maxRearGrip * rearLatAvail, 8.4) * lowSpeedBlend;

  const fGravitySlope = -CONFIG.carMass * CONFIG.gravity * slopeSin;
  const fRoll = -Math.sign(vForward) * CONFIG.carMass * CONFIG.gravity * surfaceRollDrag * Math.min(1, absSpeed);
  const fAero = -Math.sign(vForward) * aeroDrag;
  let fBrakeSigned = 0;
  if (absSpeed > 0.25) fBrakeSigned = -Math.sign(vForward) * (brakeForce + car.handbrake * 10500);
  else if (car.brake > 0.1 || car.handbrake > 0.1) { car.vx *= 0.78; car.vz *= 0.78; }

  const Iz = CONFIG.carMass * 2.42;
  const yawTorque = fLatFront * halfWB - fLatRear * halfWB - car.yawRate * 1850;
  const ackermannYaw = (vForward / CONFIG.wheelbase) * Math.tan(car.steerAngle);
  if (absSpeed < 5.5) {
    const kBlend = Math.min(1, absSpeed / 5.5);
    car.yawRate = ackermannYaw * (1 - kBlend) + (car.yawRate + (yawTorque / Iz) * dt) * kBlend;
  } else car.yawRate += (yawTorque / Iz) * dt;
  if (absSpeed < 0.25) car.yawRate *= 0.8;

  const aLong = (driveForce + fBrakeSigned + fRoll + fAero + fGravitySlope) / CONFIG.carMass;
  const aLat = (fLatFront + fLatRear) / CONFIG.carMass;

  const newVForward = vForward + (aLong + vLeft * car.yawRate) * dt;
  let newVLeft = vLeft + (aLat - vForward * car.yawRate) * dt;
  if (absSpeed < 1.0) newVLeft *= 0.82;

  car.heading += car.yawRate * dt;
  const nSin = Math.sin(car.heading), nCos = Math.cos(car.heading);
  car.vx = newVForward * nSin + newVLeft * nCos;
  car.vz = newVForward * nCos - newVLeft * nSin;
  car.x += car.vx * dt; car.z += car.vz * dt;

  const postInfo = sampleTrackClosest(car.x, car.z, car.trackT);
  if (state.collisionCooldown > 0) state.collisionCooldown -= dt;
  resolveAllCollisions(car, aiCars, state, CONFIG, postInfo, {
    onImpact(intensity, contactPos, normalVec) {
      state.impactShake = Math.max(state.impactShake, intensity);
      state.impactFlash = Math.max(state.impactFlash, intensity);
      if (particleFX) {
        particleFX.emitSparks(
          new THREE.Vector3(contactPos.x, contactPos.y, contactPos.z),
          new THREE.Vector3(normalVec.x, normalVec.y, normalVec.z),
          Math.round(8 + intensity * 18)
        );
      }
      if (state.collisionCooldown <= 0) {
        state.collisionCooldown = 0.11;
        triggerCollisionSound(intensity);
      }
    }
  });

  car.longG += (Math.max(-2.4, Math.min(2.4, aLong / CONFIG.gravity)) - car.longG) * Math.min(1, dt * 10);
  car.latG += (Math.max(-2.6, Math.min(2.6, -(aLat / CONFIG.gravity))) - car.latG) * Math.min(1, dt * 10);
  car.suspPitch += (Math.max(-0.04, Math.min(0.04, -car.longG * 0.024)) - car.suspPitch) * Math.min(1, dt * 12);
  car.suspRoll += (Math.max(-0.055, Math.min(0.055, -car.latG * 0.032)) - car.suspRoll) * Math.min(1, dt * 12);
  car.kerbBounce = (car.onKerb && absSpeed > 8) ? Math.sin(performance.now() * 0.075) * 0.035 : 0;

  car.wheelSpin += (vForward / CONFIG.wheelRadius) * dt;
  car.rearSlip = Math.min(1.5, Math.abs(alphaRear) * 1.7 + (car.handbrake > 0.1 && absSpeed > 4 ? 0.7 : 0));
  car.frontSlip = Math.min(1.5, Math.abs(alphaFront) * 1.5);
  if (car.backfireTimer > 0) car.backfireTimer -= dt;

  if (absSpeed > 10 && Math.abs(alphaRear) > 0.2 && car.onRoad) {
    state.driftAngleDeg = Math.min(75, Math.round(Math.abs(alphaRear) * 57.3));
    state.currentDriftPts += Math.round(state.driftAngleDeg * absSpeed * dt * 0.5);
  } else if (state.currentDriftPts > 0) {
    state.driftScore += state.currentDriftPts; state.currentDriftPts = 0; state.driftAngleDeg = 0;
  }

  if (car.trackT > 0.45 && car.trackT < 0.65) state.passedHalfway = true;
  if (state.passedHalfway && state.lastTrackT < 0.05 && car.trackT >= 0.05) {
    const now = performance.now(), finished = (now - state.lapStartTime) / 1000;
    state.lapStartTime = now; state.passedHalfway = false; state.lap += 1;
    if (state.bestLapTime === null || finished < state.bestLapTime) {
      state.bestLapTime = finished;
      try { localStorage.setItem('apex_gt_pr_best_v4', String(finished)); } catch (e) {}
      showToast('NEW BEST LAP: ' + formatLapTime(finished));
    } else showToast('LAP ' + (state.lap - 1) + ' COMPLETE: ' + formatLapTime(finished));
  }
  state.lastTrackT = car.trackT;
}

// =========================================================================
// 9. VISCERAL HIGH-SPEED CAMERA (DCT SHIFT KICK + FOV RAMP + STREAKS)
// =========================================================================
const camCurrentPos = new THREE.Vector3(0, 7.5, -4.6);
const camCurrentLook = new THREE.Vector3(0, 6.8, 8.0);
let camYaw = 0;

function updateCamera(dt) {
  state.shiftKick = Math.max(0, state.shiftKick - dt * 5.5);
  const speedRatio = Math.min(1, car.speedKmh / 290);
  const baseFov = state.cameraMode === 0 ? 54 : (state.cameraMode === 1 ? 64 : 66);
  const targetFov = baseFov + Math.pow(speedRatio, 1.1) * 29 - state.shiftKick * 1.8;
  camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 8);
  camera.updateProjectionMatrix();

  vignetteEl.style.opacity = Math.max(0, Math.min(0.76, (car.speedKmh - 130) / 165)).toFixed(2);

  const speedShake = car.speedKmh > 110 ? (Math.random() - 0.5) * 0.025 * speedRatio : 0;
  const kerbShake = car.onKerb && car.speedKmh > 20 ? (Math.random() - 0.5) * 0.055 : 0;
  const offroadShake = !car.onRoad && car.speedKmh > 15 ? (Math.random() - 0.5) * 0.085 : 0;
  state.impactShake = Math.max(0, state.impactShake - dt * 4.5);
  state.impactFlash = Math.max(0, state.impactFlash - dt * 3.8);
  const impactJitter = state.impactShake > 0.01 ? (Math.random() - 0.5) * 0.24 * state.impactShake : 0;
  const shake = speedShake + kerbShake + offroadShake + impactJitter;

  const velHeading = Math.hypot(car.vx, car.vz) > 8 ? Math.atan2(car.vx, car.vz) : car.heading;
  let diff = velHeading - car.heading;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  const targetCamYaw = car.heading + diff * 0.42;

  let yawDiff = targetCamYaw - camYaw;
  while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
  while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
  camYaw += yawDiff * Math.min(1, dt * 8.5);

  const sinC = Math.sin(camYaw), cosC = Math.cos(camYaw);
  const sinH = Math.sin(car.heading), cosH = Math.cos(car.heading);

  if (state.cameraMode === 0) {
    const gPull = Math.max(-0.45, Math.min(0.75, car.longG * 0.45)) - state.shiftKick * 0.22;
    const dist = 4.35 + speedRatio * 0.55 + gPull;
    const height = 1.44 + speedRatio * 0.1 - Math.sin(car.roadPitch) * 0.9;
    const desiredPos = new THREE.Vector3(car.x - sinC * dist + shake, car.y + height + shake, car.z - cosC * dist);
    const desiredLook = new THREE.Vector3(car.x + sinC * 12.0, car.y + 0.86 - Math.sin(car.roadPitch) * 10.0, car.z + cosC * 12.0);
    camCurrentPos.lerp(desiredPos, Math.min(1, dt * 12.5));
    camCurrentLook.lerp(desiredLook, Math.min(1, dt * 16.5));
    camera.position.copy(camCurrentPos);
    camera.lookAt(camCurrentLook);
    camera.rotation.z += car.latG * 0.017;
  } else if (state.cameraMode === 1) {
    const localEye = new THREE.Vector3(0.346, 1.05 + shake * 0.5, -0.14);
    const localLook = new THREE.Vector3(0.346, 0.96 - Math.sin(car.roadPitch) * 14, 16);
    localEye.applyAxisAngle(new THREE.Vector3(0, 1, 0), car.heading);
    localLook.applyAxisAngle(new THREE.Vector3(0, 1, 0), car.heading);
    camera.position.set(car.x + localEye.x, car.y + localEye.y, car.z + localEye.z);
    camera.lookAt(car.x + localLook.x, car.y + localLook.y, car.z + localLook.z);
  } else if (state.cameraMode === 2) {
    camera.position.set(car.x + sinH * 0.42, car.y + 1.06 + shake * 0.4, car.z + cosH * 0.42);
    camera.lookAt(car.x + sinH * 22, car.y + 0.88 - Math.sin(car.roadPitch) * 20, car.z + cosH * 22);
  } else if (state.cameraMode === 3) {
    camera.position.set(car.x + sinH * 2.25, car.y + 0.44 + shake * 0.3, car.z + cosH * 2.25);
    camera.lookAt(car.x + sinH * 24, car.y + 0.44 - Math.sin(car.roadPitch) * 22, car.z + cosH * 24);
  } else {
    state.orbitAngle += dt * 0.32;
    const rad = 4.8;
    camera.position.set(car.x + Math.sin(car.heading + state.orbitAngle) * rad, car.y + 1.42, car.z + Math.cos(car.heading + state.orbitAngle) * rad);
    camera.lookAt(car.x, car.y + 0.7, car.z);
  }
}

// =========================================================================
// 10. MINIMAP RENDERER & FORMATTERS
// =========================================================================
const mapCtx = document.getElementById('minimap-canvas').getContext('2d');
let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
trackSamples.forEach(s => {
  if (s.pos.x < minX) minX = s.pos.x; if (s.pos.x > maxX) maxX = s.pos.x;
  if (s.pos.z < minZ) minZ = s.pos.z; if (s.pos.z > maxZ) maxZ = s.pos.z;
});
const mapSpan = Math.max(maxX - minX, maxZ - minZ);
const toMapX = x => 18 + ((x - minX) / mapSpan) * 164;
const toMapY = z => 18 + ((z - minZ) / mapSpan) * 164;

function drawMinimap() {
  const ctx = mapCtx; ctx.clearRect(0, 0, 200, 200);
  ctx.beginPath();
  trackSamples.forEach((s, i) => {
    const mx = toMapX(s.pos.x), my = toMapY(s.pos.z);
    if (i === 0) ctx.moveTo(mx, my); else ctx.lineTo(mx, my);
  });
  ctx.closePath();
  ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 8; ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.72)'; ctx.lineWidth = 2.5; ctx.stroke();

  const s0 = trackSamples[Math.floor(0.05 * CONFIG.samples)];
  ctx.fillStyle = '#34d399'; ctx.beginPath(); ctx.arc(toMapX(s0.pos.x), toMapY(s0.pos.z), 4.5, 0, Math.PI * 2); ctx.fill();

  if (state.trafficEnabled) {
    ctx.fillStyle = '#60a5fa';
    aiCars.forEach(ai => { ctx.beginPath(); ctx.arc(toMapX(ai.mesh.position.x), toMapY(ai.mesh.position.z), 3.5, 0, Math.PI * 2); ctx.fill(); });
  }

  ctx.save(); ctx.translate(toMapX(car.x), toMapY(car.z)); ctx.rotate(-car.heading + Math.PI);
  ctx.fillStyle = '#ef4444';
  ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(5.5, 6); ctx.lineTo(0, 3); ctx.lineTo(-5.5, 6); ctx.closePath(); ctx.fill();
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
  toastTimer = setTimeout(() => el.classList.remove('visible'), 2400);
}

// =========================================================================
// 11. INPUT & ROCK-SOLID MULTI-TOUCH BINDINGS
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
  if (e.repeat && ['KeyC', 'KeyT', 'KeyV', 'KeyM', 'KeyE', 'KeyQ', 'KeyL', 'KeyR'].includes(e.code)) return;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  markInteracted();

  switch (e.code) {
    case 'KeyW': case 'ArrowUp': state.keys.throttle = 1; break;
    case 'KeyS': case 'ArrowDown': state.keys.brake = 1; break;
    case 'KeyA': case 'ArrowLeft': state.keys.left = 1; break;
    case 'KeyD': case 'ArrowRight': state.keys.right = 1; break;
    case 'Space': state.keys.handbrake = 1; break;
    case 'KeyC': cycleCamera(); break;
    case 'KeyT': applyTimeOfDay((state.timeMode + 1) % 3); break;
    case 'KeyV': setWetWeather(!state.wetWeather); break;
    case 'KeyM': setManualTrans(!state.manualTrans); break;
    case 'KeyE': if (state.manualTrans) shiftGear(1); break;
    case 'KeyQ': if (state.manualTrans) shiftGear(-1); break;
    case 'KeyL': setHeadlights(!state.headlightsOn); break;
    case 'KeyR': resetCarToTrack(false); showToast('Reset to track'); break;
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
  document.getElementById('btn-cam').textContent = state.cameraNames[state.cameraMode];
}

function setManualTrans(man) {
  state.manualTrans = man;
  document.getElementById('trans-man').classList.toggle('active', man);
  document.getElementById('trans-auto').classList.toggle('active', !man);
  showToast(man ? 'Manual 7-Speed (E Up / Q Down)' : 'Automatic 7-Speed DCT');
}

function setTouchVisible(show) {
  state.touchVisible = show;
  document.body.classList.toggle('touch-on', show);
  document.getElementById('pad-on').classList.toggle('active', show);
  document.getElementById('pad-off').classList.toggle('active', !show);
}

// Top Bar
document.getElementById('btn-cam').addEventListener('click', () => { markInteracted(); cycleCamera(); });
document.getElementById('btn-time').addEventListener('click', () => { markInteracted(); applyTimeOfDay((state.timeMode + 1) % 3); });
document.getElementById('btn-weather').addEventListener('click', () => { markInteracted(); setWetWeather(!state.wetWeather); });
document.getElementById('btn-audio').addEventListener('click', () => { state.hasInteracted = true; document.getElementById('drive-hint').classList.add('hidden'); setAudioEnabled(!state.audioEnabled); });
document.getElementById('btn-reset').addEventListener('click', () => { markInteracted(); resetCarToTrack(false); showToast('Reset to track'); });
document.getElementById('btn-menu').addEventListener('click', () => document.getElementById('settings-drawer').classList.toggle('open'));
document.getElementById('btn-close-menu').addEventListener('click', () => document.getElementById('settings-drawer').classList.remove('open'));
document.getElementById('drive-hint').addEventListener('click', markInteracted);

// Setup Drawer Controls
document.querySelectorAll('#paint-swatches .swatch').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#paint-swatches .swatch').forEach(b => b.classList.remove('active'));
    btn.classList.add('active'); bodyPaintMat.color.set(btn.dataset.color); if (carMatRig) carMatRig.setPaintColor(btn.dataset.color);
  });
});

document.getElementById('pad-on').addEventListener('click', () => setTouchVisible(true));
document.getElementById('pad-off').addEventListener('click', () => setTouchVisible(false));
document.getElementById('trans-auto').addEventListener('click', () => setManualTrans(false));
document.getElementById('trans-man').addEventListener('click', () => setManualTrans(true));
document.getElementById('abs-toggle').addEventListener('click', e => { state.absEnabled = !state.absEnabled; e.target.classList.toggle('active', state.absEnabled); });
document.getElementById('tcs-toggle').addEventListener('click', e => { state.tcsEnabled = !state.tcsEnabled; e.target.classList.toggle('active', state.tcsEnabled); });
document.getElementById('lights-toggle').addEventListener('click', () => setHeadlights(!state.headlightsOn));
document.getElementById('bloom-toggle').addEventListener('click', e => { state.bloomEnabled = !state.bloomEnabled; e.target.classList.toggle('active', state.bloomEnabled); });
document.getElementById('traffic-on').addEventListener('click', () => {
  state.trafficEnabled = true; aiCars.forEach(a => { a.mesh.visible = true; });
  document.getElementById('traffic-on').classList.add('active'); document.getElementById('traffic-off').classList.remove('active');
});
document.getElementById('traffic-off').addEventListener('click', () => {
  state.trafficEnabled = false; aiCars.forEach(a => { a.mesh.visible = false; });
  document.getElementById('traffic-off').classList.add('active'); document.getElementById('traffic-on').classList.remove('active');
});

initTouchControls(state, markInteracted);

function setSteerMode(mode) {
  state.steerMode = mode;
  const useArrows = mode === 'arrows';
  document.body.classList.toggle('steer-buttons', useArrows);
  const sBtn = document.getElementById('steer-mode-slider');
  const aBtn = document.getElementById('steer-mode-arrows');
  if (sBtn) sBtn.classList.toggle('active', !useArrows);
  if (aBtn) aBtn.classList.toggle('active', useArrows);
}
const sModeSlider = document.getElementById('steer-mode-slider');
const sModeArrows = document.getElementById('steer-mode-arrows');
if (sModeSlider) sModeSlider.addEventListener('click', () => setSteerMode('slider'));
if (sModeArrows) sModeArrows.addEventListener('click', () => setSteerMode('arrows'));

if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) {
  setTouchVisible(true);
}

window.addEventListener('resize', () => {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h; camera.updateProjectionMatrix();
  renderer.setSize(w, h); postFX.resize(w, h);
});

// =========================================================================
// 12. MAIN LOOP & SMART AI RACER BEHAVIOR
// =========================================================================
let lastTime = 0;
const steerAxisLocal = new THREE.Vector3(0, 1, 0);
const steerQuatDelta = new THREE.Quaternion();

function updateVisuals(dt) {
  carRoot.position.set(car.x, car.y, car.z);
  carRoot.rotation.order = 'YXZ';
  carRoot.rotation.y = car.heading;
  carRoot.rotation.x = car.roadPitch;

  carBodyGroup.position.y = car.kerbBounce;
  carBodyGroup.rotation.x = car.suspPitch;
  carBodyGroup.rotation.z = car.suspRoll;

  ferrariSteerPivots.forEach(p => { p.rotation.y = car.steerAngle; });
  ferrariWheelsSpin.forEach(w => { w.obj.rotation.x = w.baseX - car.wheelSpin; });

  if (ferrariSteeringWheel && steeringWheelBaseQuat) {
    steerQuatDelta.setFromAxisAngle(steerAxisLocal, -car.steerAngle * 3.0);
    ferrariSteeringWheel.quaternion.copy(steeringWheelBaseQuat).multiply(steerQuatDelta);
  }

  taillightMat.emissiveIntensity = (car.brake > 0.1 || car.handbrake > 0.1) ? 5.8 : (state.headlightsOn || state.inTunnel ? 2.0 : 0.75);
  flameMat.opacity = car.backfireTimer > 0 ? Math.min(0.95, car.backfireTimer * 8) : 0;

  if (state.inTunnel && !state.headlightsOn) { headSpotL.intensity = 5.5; headSpotR.intensity = 5.5; }
  else if (!state.inTunnel && !state.headlightsOn) { headSpotL.intensity = 0; headSpotR.intensity = 0; }

  // Animate 3D Speed Streaks above 120 km/h
  const streakAlpha = Math.max(0, Math.min(0.32, (car.speedKmh - 120) / 180));
  streakMat.opacity = streakAlpha;
  if (streakAlpha > 0.01) {
    const arr = streakGeo.attributes.position.array;
    const dz = Math.max(25, car.speed) * dt * 1.4;
    for (let i = 0; i < STREAK_COUNT; i++) {
      arr[i * 6 + 2] -= dz; arr[i * 6 + 5] -= dz;
      if (arr[i * 6 + 2] < -14) {
        arr[i * 6 + 2] += 38; arr[i * 6 + 5] += 38;
      }
    }
    streakGeo.attributes.position.needsUpdate = true;
  }

  _carWorldTmp.set(car.x, car.y, car.z);
  const wetness = state.wetWeather ? 0.92 : 0.0;

  if (roadUniforms) updateRoadUniforms(roadUniforms, dt, wetness, car.speedKmh);
  if (hyperSky) hyperSky.update(dt, state.timeMode, _sunDirVec, camera.position);
  if (hyperOcean) hyperOcean.update(dt, _sunDirVec, state.timeMode, camera.position);
  if (hyperFoliage) hyperFoliage.update(dt);
  if (hyperArch) hyperArch.update(dt, state.currentLapTime, car.speedKmh);
  if (hyperLighting) hyperLighting.update(dt, _carWorldTmp, sunLight, _sunDirVec, state.timeMode, state.headlightsOn);
  if (carMatRig) carMatRig.update(dt, _carWorldTmp, Math.max(car.brake, car.handbrake), car.speedKmh, true);

  if (particleFX) {
    if ((car.rearSlip > 0.34 || (!car.onRoad && car.speedKmh > 25)) && Math.abs(car.speed) > 4) {
      const sinH = Math.sin(car.heading), cosH = Math.cos(car.heading);
      const wheelV = new THREE.Vector3(-car.vx * 0.15, 0.7, -car.vz * 0.15);
      [-0.86, 0.86].forEach(wx => {
        const pW = new THREE.Vector3(car.x + wx * cosH - 1.32 * sinH, car.y + 0.12, car.z - wx * sinH - 1.32 * cosH);
        if (state.wetWeather && car.onRoad) particleFX.emitWetSpray(pW, wheelV, Math.min(1, car.speedKmh / 180));
        else particleFX.emitTireSmoke(pW, wheelV, Math.min(1, car.rearSlip));
      });
    } else if (state.wetWeather && car.speedKmh > 65) {
      const sinH = Math.sin(car.heading), cosH = Math.cos(car.heading);
      const wheelV = new THREE.Vector3(-car.vx * 0.2, 1.0, -car.vz * 0.2);
      [-0.86, 0.86].forEach(wx => {
        const pW = new THREE.Vector3(car.x + wx * cosH - 1.35 * sinH, car.y + 0.15, car.z - wx * sinH - 1.35 * cosH);
        particleFX.emitWetSpray(pW, wheelV, Math.min(1, car.speedKmh / 200));
      });
    }
    particleFX.update(dt, car, wetness, camera.position);
  }

  _sunWorldTmp.copy(camera.position).addScaledVector(_sunDirVec, 800).project(camera);
  _sunScreenPos.set(_sunWorldTmp.x * 0.5 + 0.5, _sunWorldTmp.y * 0.5 + 0.5);
  postFX.update(dt, {
    speedKmh: car.speedKmh,
    inTunnel: state.inTunnel,
    impactFlash: state.impactFlash,
    sunScreenPos: _sunScreenPos,
    bloomEnabled: state.bloomEnabled,
    presetIndex: state.timeMode
  });

  if (state.wetWeather) {
    rainLines.position.set(car.x, car.y, car.z);
    const arr = rainGeo.attributes.position.array;
    const fall = dt * 38;
    for (let i = 0; i < RAIN_COUNT; i++) {
      arr[i * 6 + 1] -= fall; arr[i * 6 + 4] -= fall;
      if (arr[i * 6 + 1] < 0) { arr[i * 6 + 1] += 26; arr[i * 6 + 4] += 26; }
    }
    rainGeo.attributes.position.needsUpdate = true;
  }

  skidTimer += dt;
  const emitParticles = (car.rearSlip > 0.36 || (!car.onRoad && car.speedKmh > 25) || (state.wetWeather && car.speedKmh > 65)) && Math.abs(car.speed) > 4;
  if (emitParticles && skidTimer > 0.032) {
    skidTimer = 0;
    const sinH = Math.sin(car.heading), cosH = Math.cos(car.heading);
    [-0.86, 0.86].forEach(wx => {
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
        sp.mesh.position.x += sp.vx * dt; sp.mesh.position.y += sp.vy * dt; sp.mesh.position.z += sp.vz * dt;
        sp.mesh.scale.setScalar(0.6 + f * 2.4);
        sp.mesh.material.opacity = (1 - f) * 0.36;
      }
    }
  }

  // SMART AI FERRARI RACERS: Look ahead for corners, brake with glowing brake lights, & steer around player!
  if (state.trafficEnabled) {
    const N = trackSamples.length;
    aiCars.forEach(ai => {
      // Look ahead ~70m along spline to measure upcoming corner sharpness
      const lookIdx = Math.floor(((ai.t + 0.024) % 1) * N);
      const upcomingCurv = Math.abs(trackSamples[lookIdx].curvature);
      const cornerSpeedLimit = upcomingCurv > 0.06 ? Math.max(20, 48 - upcomingCurv * 180) : ai.maxSpeed;
      let targetSpeed = Math.min(ai.maxSpeed, cornerSpeedLimit);

      // Smoothly change lane to avoid player if close ahead/behind
      const dxP = car.x - ai.mesh.position.x, dzP = car.z - ai.mesh.position.z;
      const distP = Math.hypot(dxP, dzP);
      let desiredLane = ai.baseLane;
      if (distP < 26) {
        const pInfo = sampleTrackClosest(car.x, car.z, car.trackT);
        desiredLane = pInfo.lateral > 0 ? -2.9 : 2.9; // Move smoothly to opposite lane!
        if (distP < 12) targetSpeed = Math.min(targetSpeed, Math.max(16, Math.abs(car.speed) * 0.9));
      }
      ai.lane += (desiredLane - ai.lane) * Math.min(1, dt * 2.2);

      const isBraking = targetSpeed < ai.speed - 2.0;
      ai.speed += (targetSpeed - ai.speed) * Math.min(1, dt * (isBraking ? 2.8 : 1.2));
      ai.tailMat.emissiveIntensity = isBraking ? 5.6 : (state.headlightsOn ? 1.8 : 0.85);

      ai.t = (ai.t + (ai.speed * dt) / trackLength) % 1;
      ai.wheelSpin += (ai.speed / CONFIG.wheelRadius) * dt;
      const pos = trackCurve.getPointAt(ai.t);
      const tan = trackCurve.getTangentAt(ai.t).normalize();
      const right = new THREE.Vector3().crossVectors(tan, new THREE.Vector3(0, 1, 0)).normalize();
      ai.mesh.position.set(pos.x + right.x * ai.lane, pos.y, pos.z + right.z * ai.lane);
      ai.mesh.rotation.order = 'YXZ';
      ai.mesh.rotation.y = Math.atan2(tan.x, tan.z);
      ai.mesh.rotation.x = -Math.asin(Math.max(-0.35, Math.min(0.35, tan.y)));
      ai.wheels.forEach(w => { w.obj.rotation.x = w.baseX - ai.wheelSpin; });

      // Exact 2D OBB SAT car-to-car collision handled at 120Hz in stepPhysics
    });
  }

  // Minimalist HUD Updates
  const rpmPct = Math.max(5, Math.min(100, (car.rpm / CONFIG.maxRPM) * 100));
  document.getElementById('rpm-bar-fill').style.width = rpmPct.toFixed(1) + '%';
  document.getElementById('hud-speed').textContent = String(Math.round(car.speedKmh));

  const gearLabels = ['R', 'N', '1', '2', '3', '4', '5', '6', '7'];
  const gearEl = document.getElementById('hud-gear');
  gearEl.textContent = gearLabels[car.gear] || '1';
  gearEl.classList.toggle('redline', car.rpm > 8400);

  document.getElementById('lamp-abs').className = !state.absEnabled ? 'flag' : (car.absActive ? 'flag on-amber' : 'flag on-green');
  document.getElementById('lamp-tcs').className = !state.tcsEnabled ? 'flag' : (car.tcsActive ? 'flag on-amber' : 'flag on-green');
  document.getElementById('lamp-hb').className = car.handbrake > 0.1 ? 'flag on-red' : 'flag';
  document.getElementById('hud-gval').textContent = Math.hypot(car.latG, car.longG).toFixed(1) + 'G';

  if (state.hasInteracted && !state.paused) state.currentLapTime = (performance.now() - state.lapStartTime) / 1000;
  document.getElementById('hud-lap').textContent = String(state.lap);
  document.getElementById('hud-lap-time').textContent = formatLapTime(state.currentLapTime);
  document.getElementById('hud-best-time').textContent = state.bestLapTime !== null ? 'BEST ' + formatLapTime(state.bestLapTime) : 'BEST --:--.--';

  const driftEl = document.getElementById('drift-banner');
  if (state.currentDriftPts > 20) {
    driftEl.textContent = 'DRIFT ' + state.driftAngleDeg + '° · +' + state.currentDriftPts;
    driftEl.classList.add('visible');
  } else driftEl.classList.remove('visible');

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

async function boot() {
  setProgress(15, 'Loading Venice Sunset 32-Bit HDRI...');
  await Promise.all([applyTimeOfDay(0), loadFerrariModels()]);
  setProgress(100, 'Ready to Drive');
  setTimeout(() => document.getElementById('loading-screen').classList.add('done'), 180);
  lastTime = performance.now();
  state.lapStartTime = lastTime;
  animate(lastTime);
}

boot();
