import * as THREE from 'three';

// ============================================================================
// AMALFI COASTAL ARCHITECTURE, FIA GANTRIES & ROADSIDE INFRASTRUCTURE MODULE
// Three.js r170 ES Module
// ============================================================================

const ROAD_HALF_WIDTH = 5.7; // Matches 11.4m carriageway in main.js
const WATER_LEVEL = -0.5;
const TUNNEL_MIN_T = 0.56;
const TUNNEL_MAX_T = 0.65;

// Deterministic PRNG for consistent Mediterranean village & detail layout
function createRng(seed) {
  let s = seed >>> 0;
  return function next() {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function isTunnelT(t) {
  const nt = ((t % 1) + 1) % 1;
  return nt >= TUNNEL_MIN_T && nt <= TUNNEL_MAX_T;
}

function formatLapTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '00:00.00';
  const mins = Math.floor(sec / 60);
  const rem = sec - mins * 60;
  const whole = Math.floor(rem);
  const hundredths = Math.floor((rem - whole) * 100);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

// ============================================================================
// PROCEDURAL PBR CANVAS TEXTURES
// ============================================================================

function createStuccoTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f0ebe3';
  ctx.fillRect(0, 0, 256, 256);

  const rng = createRng(101);
  for (let i = 0; i < 4200; i++) {
    const x = rng() * 256;
    const y = rng() * 256;
    const r = 1 + rng() * 3.5;
    const v = 215 + Math.floor(rng() * 35);
    ctx.fillStyle = `rgba(${v},${v - 3},${v - 8},0.22)`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Subtle Mediterranean plaster trowel streaks
  for (let i = 0; i < 120; i++) {
    const x = rng() * 256;
    const y = rng() * 256;
    ctx.strokeStyle = rng() > 0.5 ? 'rgba(255,255,255,0.12)' : 'rgba(130,115,98,0.10)';
    ctx.lineWidth = 1 + rng() * 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + 12, y - 6 + rng() * 12, x + 24, y + (rng() - 0.5) * 10);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.repeat.set(2, 2);
  return tex;
}

function createTerracottaRoofTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#7e3622';
  ctx.fillRect(0, 0, 256, 256);

  const rng = createRng(202);
  const rows = 12;
  const cols = 16;
  const rowH = 256 / rows;
  const colW = 256 / cols;

  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    for (let col = 0; col < cols; col++) {
      const x = col * colW;
      const shade = Math.floor((rng() - 0.5) * 28);
      const R = Math.min(255, Math.max(80, 154 + shade));
      const G = Math.min(255, Math.max(40, 68 + Math.floor(shade * 0.55)));
      const B = Math.min(255, Math.max(25, 44 + Math.floor(shade * 0.4)));

      const grad = ctx.createLinearGradient(x, y, x + colW, y);
      grad.addColorStop(0.0, `rgb(${R - 32},${G - 18},${B - 12})`);
      grad.addColorStop(0.42, `rgb(${R + 18},${G + 10},${B + 6})`);
      grad.addColorStop(0.85, `rgb(${R - 14},${G - 8},${B - 6})`);
      grad.addColorStop(1.0, `rgb(${R - 42},${G - 22},${B - 16})`);
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, colW, rowH - 1.5);

      // Scalloped shadow lip at bottom of barrel tile
      ctx.fillStyle = 'rgba(32, 12, 8, 0.55)';
      ctx.fillRect(x, y + rowH - 2.5, colW, 2.5);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.repeat.set(3, 3);
  return tex;
}

function createLimestoneTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#9b9182';
  ctx.fillRect(0, 0, 256, 256);

  const rng = createRng(303);
  const rows = 8;
  const rowH = 256 / rows;

  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    let x = (r % 2) * -22;
    while (x < 256) {
      const w = 36 + Math.floor(rng() * 28);
      const tone = Math.floor((rng() - 0.5) * 30);
      const R = 178 + tone;
      const G = 168 + tone;
      const B = 150 + tone;
      ctx.fillStyle = `rgb(${R},${G},${B})`;
      ctx.fillRect(x + 2, y + 2, w - 3, rowH - 3);

      // Subtle weathered highlight & shadow
      ctx.fillStyle = 'rgba(255,250,240,0.14)';
      ctx.fillRect(x + 2, y + 2, w - 3, 3);
      ctx.fillStyle = 'rgba(55,48,40,0.22)';
      ctx.fillRect(x + 2, y + rowH - 4, w - 3, 3);

      x += w;
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.repeat.set(2, 2);
  return tex;
}

function createBrushedAluminumTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#cfd6de');
  grad.addColorStop(0.5, '#e2e7ed');
  grad.addColorStop(1, '#bcc5cf');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  const rng = createRng(404);
  for (let y = 0; y < 256; y++) {
    const alpha = 0.04 + rng() * 0.12;
    ctx.fillStyle = rng() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(80,90,105,${alpha})`;
    ctx.fillRect(0, y, 256, 1);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.repeat.set(2, 2);
  return tex;
}

function createLighthouseStripeTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d');

  // Classic Italian red & white stone lighthouse bands
  const bands = 6;
  const bandH = 512 / bands;
  for (let i = 0; i < bands; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#f0ebe1' : '#b83227';
    ctx.fillRect(0, i * bandH, 256, bandH);
  }

  // Subtle coastal weathering & stone joint lines
  const rng = createRng(505);
  for (let y = 0; y < 512; y += 16) {
    ctx.fillStyle = 'rgba(40,35,30,0.12)';
    ctx.fillRect(0, y, 256, 1.5);
  }
  for (let i = 0; i < 1800; i++) {
    const x = rng() * 256;
    const y = rng() * 512;
    ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(40,30,25,0.10)';
    ctx.fillRect(x, y, 2 + rng() * 4, 2 + rng() * 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ============================================================================
// 1. AMALFI COASTAL VILLAS (12-18 VILLAS ON HILLSIDE OVERLOOKS, dist > 34m)
// ============================================================================

function createVillaModel(rng, sharedMats, variant) {
  const group = new THREE.Group();

  const wallMat = sharedMats.wallMats[Math.floor(rng() * sharedMats.wallMats.length)];
  const shutterMat = sharedMats.shutterMats[Math.floor(rng() * sharedMats.shutterMats.length)];
  const roofMat = sharedMats.roofMat;
  const stoneMat = sharedMats.stoneMat;
  const trimMat = sharedMats.trimMat;
  const glassMat = sharedMats.glassMat;
  const darkArchMat = sharedMats.darkArchMat;

  const mainW = 9.5 + rng() * 4.5;
  const mainD = 7.5 + rng() * 3.0;
  const floors = variant === 0 ? 2 : (rng() > 0.45 ? 2 : 3);
  const mainH = floors * 3.25 + 0.6;

  // Deep stone terrace foundation extending 20m down into the Amalfi slope (zero floating)
  const terraceW = mainW + 4.4;
  const terraceD = mainD + 4.8;
  const foundH = 20.0;
  const foundation = new THREE.Mesh(new THREE.BoxGeometry(terraceW, foundH, terraceD), stoneMat);
  foundation.position.set(0, -foundH * 0.5, 0.4);
  foundation.receiveShadow = true;
  foundation.castShadow = false;
  group.add(foundation);

  // Terrace stone floor cap & low parapet balustrade on the scenic front (+Z)
  const cap = new THREE.Mesh(new THREE.BoxGeometry(terraceW + 0.4, 0.35, terraceD + 0.4), trimMat);
  cap.position.set(0, 0.15, 0.4);
  cap.receiveShadow = true;
  group.add(cap);

  const parapetFront = new THREE.Mesh(new THREE.BoxGeometry(terraceW, 0.95, 0.32), trimMat);
  parapetFront.position.set(0, 0.72, terraceD * 0.5 + 0.24);
  group.add(parapetFront);

  const parapetL = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.95, terraceD), trimMat);
  parapetL.position.set(-terraceW * 0.5 + 0.16, 0.72, 0.4);
  group.add(parapetL);

  const parapetR = parapetL.clone();
  parapetR.position.x = terraceW * 0.5 - 0.16;
  group.add(parapetR);

  // Main stucco villa body
  const body = new THREE.Mesh(new THREE.BoxGeometry(mainW, mainH, mainD), wallMat);
  body.position.set(0, mainH * 0.5 + 0.25, -0.4);
  body.castShadow = false;
  body.receiveShadow = true;
  group.add(body);

  // Cornice band below eaves
  const cornice = new THREE.Mesh(new THREE.BoxGeometry(mainW + 0.45, 0.28, mainD + 0.45), trimMat);
  cornice.position.set(0, mainH + 0.28, -0.4);
  group.add(cornice);

  // Pitched terracotta hipped roof (4-sided pyramid stretched to rectangular footprint)
  const roofH = 2.4 + rng() * 1.1;
  const roofGeo = new THREE.ConeGeometry(1, roofH, 4);
  roofGeo.rotateY(Math.PI / 4);
  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.scale.set((mainW + 1.3) * 0.72, 1, (mainD + 1.3) * 0.72);
  roof.position.set(0, mainH + 0.35 + roofH * 0.5, -0.4);
  roof.castShadow = false;
  roof.receiveShadow = true;
  group.add(roof);

  // Arched Loggia along front facade (+Z ground level)
  const loggiaDepth = 2.0;
  const loggiaH = 3.2;
  const loggiaW = mainW * 0.78;
  const loggiaZ = mainD * 0.5 - 0.4 + loggiaDepth * 0.5;

  // Loggia dark recessed interior backing
  const loggiaRecess = new THREE.Mesh(new THREE.BoxGeometry(loggiaW - 0.5, loggiaH - 0.3, 0.22), darkArchMat);
  loggiaRecess.position.set(0, loggiaH * 0.5 + 0.25, mainD * 0.5 - 0.35);
  group.add(loggiaRecess);

  // Loggia roof slab & upper balcony balustrade
  const loggiaSlab = new THREE.Mesh(new THREE.BoxGeometry(loggiaW + 0.4, 0.32, loggiaDepth + 0.3), trimMat);
  loggiaSlab.position.set(0, loggiaH + 0.35, loggiaZ);
  loggiaSlab.castShadow = false;
  group.add(loggiaSlab);

  const balconyRail = new THREE.Mesh(new THREE.BoxGeometry(loggiaW + 0.2, 0.82, 0.16), trimMat);
  balconyRail.position.set(0, loggiaH + 0.9, loggiaZ + loggiaDepth * 0.5);
  group.add(balconyRail);

  // Slender stone columns & arched spandrels for the loggia
  const archCount = 3;
  const colSpacing = loggiaW / archCount;
  const colGeo = new THREE.CylinderGeometry(0.16, 0.19, loggiaH - 0.3, 8);
  for (let c = 0; c <= archCount; c++) {
    const cx = -loggiaW * 0.5 + c * colSpacing;
    const col = new THREE.Mesh(colGeo, trimMat);
    col.position.set(cx, loggiaH * 0.5 + 0.2, loggiaZ + loggiaDepth * 0.5 - 0.12);
    col.castShadow = false;
    group.add(col);

    if (c < archCount) {
      const archCenterX = cx + colSpacing * 0.5;
      const archSpan = colSpacing * 0.46;
      const archRing = new THREE.Mesh(
        new THREE.TorusGeometry(archSpan, 0.14, 6, 12, Math.PI),
        trimMat
      );
      archRing.position.set(archCenterX, loggiaH - 0.65, loggiaZ + loggiaDepth * 0.5 - 0.12);
      group.add(archRing);
    }
  }

  // Shuttered windows on upper floors (front + sides)
  const winW = 1.15;
  const winH = 1.65;
  const winGeo = new THREE.BoxGeometry(winW, winH, 0.12);
  const shutterGeo = new THREE.BoxGeometry(winW * 0.46, winH + 0.04, 0.14);
  const sillGeo = new THREE.BoxGeometry(winW + 0.34, 0.14, 0.28);

  const addWindow = (wx, wy, wz, rotY) => {
    const wg = new THREE.Group();
    const pane = new THREE.Mesh(winGeo, glassMat);
    const shL = new THREE.Mesh(shutterGeo, shutterMat);
    shL.position.set(-(winW * 0.72), 0, 0.04);
    const shR = new THREE.Mesh(shutterGeo, shutterMat);
    shR.position.set(winW * 0.72, 0, 0.04);
    const sill = new THREE.Mesh(sillGeo, trimMat);
    sill.position.set(0, -winH * 0.5 - 0.06, 0.08);
    wg.add(pane, shL, shR, sill);
    wg.position.set(wx, wy, wz);
    wg.rotation.y = rotY;
    group.add(wg);
  };

  const frontWinCols = 3;
  for (let f = 1; f < floors; f++) {
    const wy = 0.25 + f * 3.25 + 1.65;
    for (let c = 0; c < frontWinCols; c++) {
      const wx = ((c / (frontWinCols - 1)) - 0.5) * (mainW - 2.8);
      addWindow(wx, wy, mainD * 0.5 - 0.36, 0);
      addWindow(wx, wy, -mainD * 0.5 - 0.44, Math.PI);
    }
    // Side windows
    addWindow(mainW * 0.5 + 0.04, wy, -0.4, Math.PI / 2);
    addWindow(-mainW * 0.5 - 0.04, wy, -0.4, -Math.PI / 2);
  }

  // Optional charming Mediterranean side belvedere / wing on ~60% of villas
  if (rng() > 0.4) {
    const sideSign = rng() > 0.5 ? 1 : -1;
    const wingW = 4.0 + rng() * 1.8;
    const wingD = mainD * 0.65;
    const wingH = mainH + (rng() > 0.5 ? 2.2 : -1.8);
    const wingX = sideSign * (mainW * 0.5 + wingW * 0.42);

    const wing = new THREE.Mesh(new THREE.BoxGeometry(wingW, wingH, wingD), wallMat);
    wing.position.set(wingX, wingH * 0.5 + 0.25, -0.8);
    wing.castShadow = false;
    wing.receiveShadow = true;
    group.add(wing);

    const wRoofH = 1.6;
    const wRoofGeo = new THREE.ConeGeometry(1, wRoofH, 4);
    wRoofGeo.rotateY(Math.PI / 4);
    const wRoof = new THREE.Mesh(wRoofGeo, roofMat);
    wRoof.scale.set((wingW + 0.8) * 0.72, 1, (wingD + 0.8) * 0.72);
    wRoof.position.set(wingX, wingH + 0.25 + wRoofH * 0.5, -0.8);
    wRoof.castShadow = false;
    group.add(wRoof);

    addWindow(wingX, wingH - 1.2, -0.8 + wingD * 0.5 + 0.04, 0);
  }

  return group;
}

function buildAmalfiVillas(scene, trackSamples, sampleTrackClosest, computeTerrainHeight, sharedMats) {
  const rng = createRng(7719);
  const placed = [];
  const targetMin = 14;
  const targetMax = 17;

  // Candidate hillside overlook anchors sampled along the circuit on the inland/hillside side
  const candidateTs = [
    0.04, 0.07, 0.10, 0.14, 0.18, 0.22, 0.26, 0.31,
    0.36, 0.41, 0.46, 0.51, 0.70, 0.75, 0.80, 0.85, 0.90, 0.95
  ];

  const villaGroup = new THREE.Group();
  villaGroup.name = 'AmalfiCoastalVillas';

  for (let idx = 0; idx < candidateTs.length && placed.length < targetMax; idx++) {
    const baseT = candidateTs[idx];
    if (isTunnelT(baseT)) continue;

    const sampleIdx = Math.floor(baseT * trackSamples.length) % trackSamples.length;
    const s = trackSamples[sampleIdx];

    // Try several lateral offsets on the hillside side (-right and +right), picking one strictly > 34m from road
    let chosen = null;
    const offsets = [44, 54, 66, 78, -44, -56, -68];
    for (let oi = 0; oi < offsets.length; oi++) {
      const lat = offsets[oi] + (rng() - 0.5) * 8;
      const vx = s.pos.x + s.right.x * lat;
      const vz = s.pos.z + s.right.z * lat;

      // Stay on land (away from deep ocean at x < -30)
      if (vx < -22) continue;

      const closest = sampleTrackClosest(vx, vz, baseT);
      // Strictly enforce closest.dist > 34.0 (use 38.0 margin so entire villa footprint stays > 30m)
      if (!closest || closest.dist < 38.0) continue;
      if (isTunnelT(closest.t)) continue;

      // Verify all 4 footprint corners stay strictly > 31m from track centerline
      const rCheck = 9.0;
      const c1 = sampleTrackClosest(vx + rCheck, vz + rCheck, closest.t);
      const c2 = sampleTrackClosest(vx - rCheck, vz + rCheck, closest.t);
      const c3 = sampleTrackClosest(vx + rCheck, vz - rCheck, closest.t);
      const c4 = sampleTrackClosest(vx - rCheck, vz - rCheck, closest.t);
      if (c1.dist < 31.0 || c2.dist < 31.0 || c3.dist < 31.0 || c4.dist < 31.0) continue;

      const gy = computeTerrainHeight(vx, vz);
      if (gy < 5.5 || gy > 72.0) continue;

      // Keep clean spacing from already-placed villas
      let tooClose = false;
      for (let p = 0; p < placed.length; p++) {
        const dx = vx - placed[p].x;
        const dz = vz - placed[p].z;
        if (dx * dx + dz * dz < 26 * 26) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      // Sample minimum ground elevation under the terrace corners so foundation never exposes a gap
      const yMin = Math.min(
        gy,
        computeTerrainHeight(vx + 6, vz + 6),
        computeTerrainHeight(vx - 6, vz + 6),
        computeTerrainHeight(vx + 6, vz - 6),
        computeTerrainHeight(vx - 6, vz - 6)
      );
      // Place terrace slightly above highest local slope point while 20m foundation plunges deep into hillside
      const baseY = Math.max(gy, yMin + 1.5);

      chosen = { x: vx, y: baseY, z: vz, centerX: closest.centerX, centerZ: closest.centerZ };
      break;
    }

    if (!chosen) continue;

    const villa = createVillaModel(rng, sharedMats, placed.length % 3);
    villa.position.set(chosen.x, chosen.y, chosen.z);

    // Orient villa facade (+Z) to face toward the coastal road / Mediterranean sea overlook
    const faceX = chosen.centerX - chosen.x;
    const faceZ = chosen.centerZ - chosen.z;
    villa.rotation.y = Math.atan2(faceX, faceZ) + (rng() - 0.5) * 0.35;

    const scale = 0.92 + rng() * 0.24;
    villa.scale.setScalar(scale);

    villaGroup.add(villa);
    placed.push(chosen);
  }

  // Fallback sweep if fewer than targetMin villas placed
  if (placed.length < targetMin) {
    for (let attempt = 0; attempt < 90 && placed.length < targetMin; attempt++) {
      const t = rng();
      if (isTunnelT(t)) continue;
      const s = trackSamples[Math.floor(t * trackSamples.length) % trackSamples.length];
      const side = rng() > 0.35 ? -1 : 1;
      const dist = 42 + rng() * 48;
      const vx = s.pos.x + s.right.x * side * dist;
      const vz = s.pos.z + s.right.z * side * dist;
      if (vx < -20) continue;

      const closest = sampleTrackClosest(vx, vz, t);
      if (!closest || closest.dist < 38.0 || isTunnelT(closest.t)) continue;

      const gy = computeTerrainHeight(vx, vz);
      if (gy < 5.0 || gy > 75.0) continue;

      let tooClose = false;
      for (let p = 0; p < placed.length; p++) {
        if (Math.hypot(vx - placed[p].x, vz - placed[p].z) < 26) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      const villa = createVillaModel(rng, sharedMats, placed.length % 3);
      villa.position.set(vx, gy + 0.5, vz);
      villa.rotation.y = Math.atan2(closest.centerX - vx, closest.centerZ - vz);
      villaGroup.add(villa);
      placed.push({ x: vx, y: gy, z: vz });
    }
  }

  scene.add(villaGroup);
  return placed.length;
}

// ============================================================================
// 2. GRAND FIA START/FINISH & SECTOR GANTRIES
// ============================================================================

function createTrussTower(height, width, depth, aluMat, darkMat) {
  const tower = new THREE.Group();
  const halfW = width * 0.5;
  const halfD = depth * 0.5;
  const colGeo = new THREE.CylinderGeometry(0.11, 0.12, height, 8);

  // 4 corner chords
  const corners = [
    [-halfW, -halfD], [halfW, -halfD],
    [-halfW, halfD], [halfW, halfD]
  ];
  corners.forEach(([cx, cz]) => {
    const col = new THREE.Mesh(colGeo, aluMat);
    col.position.set(cx, height * 0.5, cz);
    col.castShadow = false;
    tower.add(col);
  });

  // Horizontal & diagonal truss bracing
  const bays = 6;
  const bayH = height / bays;
  const hBarXGeo = new THREE.CylinderGeometry(0.055, 0.055, width, 6);
  hBarXGeo.rotateZ(Math.PI / 2);
  const hBarZGeo = new THREE.CylinderGeometry(0.055, 0.055, depth, 6);
  hBarZGeo.rotateX(Math.PI / 2);

  const diagLen = Math.hypot(width, bayH);
  const diagGeo = new THREE.CylinderGeometry(0.045, 0.045, diagLen, 6);
  const diagAngle = Math.atan2(width, bayH);

  for (let b = 0; b <= bays; b++) {
    const y = b * bayH;
    [-halfD, halfD].forEach(z => {
      const bar = new THREE.Mesh(hBarXGeo, aluMat);
      bar.position.set(0, y, z);
      tower.add(bar);
    });
    [-halfW, halfW].forEach(x => {
      const bar = new THREE.Mesh(hBarZGeo, aluMat);
      bar.position.set(x, y, 0);
      tower.add(bar);
    });

    if (b < bays) {
      const midY = y + bayH * 0.5;
      const dir = b % 2 === 0 ? 1 : -1;
      [-halfD, halfD].forEach(z => {
        const d = new THREE.Mesh(diagGeo, aluMat);
        d.position.set(0, midY, z);
        d.rotation.z = dir * diagAngle;
        tower.add(d);
      });
    }
  }

  // Heavy concrete & steel plinth base extending 3.5m down into terrain
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(width + 0.6, 4.2, depth + 0.6), darkMat);
  plinth.position.set(0, -1.4, 0);
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  tower.add(plinth);

  return tower;
}

function buildFiaGantries(scene, trackCurve, trackSamples, sharedMats) {
  const aluMat = sharedMats.aluMat;
  const darkHousingMat = new THREE.MeshStandardMaterial({
    color: 0x11151d,
    metalness: 0.72,
    roughness: 0.28
  });
  const plinthMat = new THREE.MeshStandardMaterial({
    color: 0x3b4048,
    roughness: 0.85,
    metalness: 0.1
  });

  // Pillar offset strictly outside road half-width + 2.2m (5.7 + 2.8 = 8.5m)
  const pillarOffset = ROAD_HALF_WIDTH + 2.8;
  const bridgeSpan = pillarOffset * 2 + 1.4;
  const clearanceY = 7.9; // Strictly >= 7.5m clearance!
  const trussH = 1.65;
  const trussD = 1.15;

  // --- Dynamic CanvasTexture for Overhead LED Race Board ---
  const ledCanvas = document.createElement('canvas');
  ledCanvas.width = 1024;
  ledCanvas.height = 256;
  const ledCtx = ledCanvas.getContext('2d');
  const ledTex = new THREE.CanvasTexture(ledCanvas);
  ledTex.colorSpace = THREE.SRGBColorSpace;
  ledTex.anisotropy = 4;

  let lastLedKey = '';

  function redrawLedBoard(lapTimeSec, speedKmh) {
    const lapStr = formatLapTime(lapTimeSec);
    const spdInt = Math.max(0, Math.round(Number.isFinite(speedKmh) ? speedKmh : 0));
    const spdStr = String(spdInt).padStart(3, '0');
    const key = `${lapStr}|${spdStr}`;
    if (key === lastLedKey) return;
    lastLedKey = key;

    const ctx = ledCtx;
    ctx.fillStyle = '#06080d';
    ctx.fillRect(0, 0, 1024, 256);

    // Subtle LED matrix grid
    ctx.fillStyle = 'rgba(255,255,255,0.035)';
    for (let y = 0; y < 256; y += 6) {
      ctx.fillRect(0, y, 1024, 1);
    }

    // Italian Tricolor racing stripe along top edge
    ctx.fillStyle = '#009246';
    ctx.fillRect(16, 12, 330, 10);
    ctx.fillStyle = '#f4f6f8';
    ctx.fillRect(346, 12, 332, 10);
    ctx.fillStyle = '#ce2b37';
    ctx.fillRect(678, 12, 330, 10);

    // Outer metallic border
    ctx.strokeStyle = '#2c3648';
    ctx.lineWidth = 4;
    ctx.strokeRect(10, 10, 1004, 236);

    // Center header: APEX GT • AMALFI
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 44px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText('APEX GT  •  AMALFI', 512, 68);

    // Divider line
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(42, 106, 940, 3);

    // Left block: LAP TIME
    ctx.textAlign = 'left';
    ctx.font = '700 24px "Inter", "Segoe UI", sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('LIVE LAP TIME', 56, 144);

    ctx.font = '900 58px "JetBrains Mono", "Consolas", monospace';
    ctx.fillStyle = '#22ff88';
    ctx.fillText(lapStr, 54, 204);

    // Center status badge
    ctx.textAlign = 'center';
    const isStartSeq = Number.isFinite(lapTimeSec) && lapTimeSec < 3.5;
    ctx.fillStyle = isStartSeq ? '#dc2626' : '#059669';
    ctx.fillRect(416, 138, 192, 40);
    ctx.font = '800 22px "Inter", "Segoe UI", sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(isStartSeq ? 'START SEQ' : 'TRACK LIVE', 512, 159);

    ctx.font = '700 20px "Inter", "Segoe UI", sans-serif';
    ctx.fillStyle = '#f59e0b';
    ctx.fillText('FIA GRADE 1 COASTAL', 512, 212);

    // Right block: SPEED TRAP
    ctx.textAlign = 'right';
    ctx.font = '700 24px "Inter", "Segoe UI", sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('SPEED TRAP', 968, 144);

    ctx.font = '900 58px "JetBrains Mono", "Consolas", monospace';
    ctx.fillStyle = spdInt >= 200 ? '#ff4d4d' : '#38bdf8';
    ctx.fillText(`${spdStr} KM/H`, 970, 204);

    ledTex.needsUpdate = true;
  }

  redrawLedBoard(0, 0);

  // --- Main Grand FIA Start/Finish Truss Bridge at t = 0.0 ---
  const startPos = trackCurve.getPointAt(0.0);
  const startTan = trackCurve.getTangentAt(0.0).normalize();
  const mainGantry = new THREE.Group();
  mainGantry.name = 'FIAStartFinishGantry';

  const towerH = clearanceY + trussH + 0.3;
  const towerL = createTrussTower(towerH, 1.05, 1.05, aluMat, plinthMat);
  towerL.position.set(-pillarOffset, 0, 0);
  const towerR = createTrussTower(towerH, 1.05, 1.05, aluMat, plinthMat);
  towerR.position.set(pillarOffset, 0, 0);
  mainGantry.add(towerL, towerR);

  // Overhead horizontal brushed-aluminum truss chords
  const chordGeo = new THREE.CylinderGeometry(0.11, 0.11, bridgeSpan, 8);
  chordGeo.rotateZ(Math.PI / 2);
  const chordOffsets = [
    [clearanceY, -trussD * 0.5],
    [clearanceY, trussD * 0.5],
    [clearanceY + trussH, -trussD * 0.5],
    [clearanceY + trussH, trussD * 0.5]
  ];
  chordOffsets.forEach(([cy, cz]) => {
    const chord = new THREE.Mesh(chordGeo, aluMat);
    chord.position.set(0, cy, cz);
    chord.castShadow = true;
    mainGantry.add(chord);
  });

  // Diagonal truss struts across the bridge span
  const spanBays = 12;
  const bayW = bridgeSpan / spanBays;
  const webLen = Math.hypot(bayW, trussH);
  const webGeo = new THREE.CylinderGeometry(0.05, 0.05, webLen, 6);
  const webAngle = Math.atan2(bayW, trussH);
  const vertStrutGeo = new THREE.CylinderGeometry(0.055, 0.055, trussH, 6);

  for (let i = 0; i <= spanBays; i++) {
    const x = -bridgeSpan * 0.5 + i * bayW;
    [-trussD * 0.5, trussD * 0.5].forEach(z => {
      const v = new THREE.Mesh(vertStrutGeo, aluMat);
      v.position.set(x, clearanceY + trussH * 0.5, z);
      mainGantry.add(v);
    });
    if (i < spanBays) {
      const midX = x + bayW * 0.5;
      const dir = i % 2 === 0 ? 1 : -1;
      [-trussD * 0.5, trussD * 0.5].forEach(z => {
        const d = new THREE.Mesh(webGeo, aluMat);
        d.position.set(midX, clearanceY + trussH * 0.5, z);
        d.rotation.z = dir * webAngle;
        mainGantry.add(d);
      });
    }
  }

  // Overhead LED Race Board housing & dual-sided display screens
  const boardW = 11.4;
  const boardH = 2.45;
  const boardCenterY = clearanceY + boardH * 0.5 + 0.18;
  const boardHousing = new THREE.Mesh(new THREE.BoxGeometry(boardW + 0.36, boardH + 0.28, 0.72), darkHousingMat);
  boardHousing.position.set(0, boardCenterY, 0);
  boardHousing.castShadow = true;
  mainGantry.add(boardHousing);

  const ledMat = new THREE.MeshStandardMaterial({
    map: ledTex,
    emissiveMap: ledTex,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 1.25,
    roughness: 0.22,
    metalness: 0.1
  });

  // Front screen (-Z faces approaching cars travelling in +tangent direction) & Rear screen (+Z)
  const screenGeo = new THREE.PlaneGeometry(boardW, boardH);
  const frontScreen = new THREE.Mesh(screenGeo, ledMat);
  frontScreen.position.set(0, boardCenterY, -0.37);
  frontScreen.rotation.y = Math.PI;
  mainGantry.add(frontScreen);

  const rearScreen = new THREE.Mesh(screenGeo, ledMat);
  rearScreen.position.set(0, boardCenterY, 0.37);
  mainGantry.add(rearScreen);

  // 5 FIA Starting Gantry Light Pods suspended at y = 7.62m (strictly >= 7.5m clearance)
  const podLightMats = [];
  const podHousingGeo = new THREE.BoxGeometry(0.68, 0.42, 0.56);
  const podLensGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.08, 12);
  podLensGeo.rotateX(Math.PI / 2);

  for (let p = 0; p < 5; p++) {
    const px = (p - 2) * 1.45;
    const podGroup = new THREE.Group();
    const housing = new THREE.Mesh(podHousingGeo, darkHousingMat);
    podGroup.add(housing);

    const lightMat = new THREE.MeshStandardMaterial({
      color: 0x22ff55,
      emissive: 0x22ff55,
      emissiveIntensity: 2.2,
      roughness: 0.15
    });
    podLightMats.push(lightMat);

    // Dual lenses on both front (-Z) and back (+Z) faces
    [-0.16, 0.16].forEach(lx => {
      const lensF = new THREE.Mesh(podLensGeo, lightMat);
      lensF.position.set(lx, 0, -0.28);
      podGroup.add(lensF);

      const lensB = new THREE.Mesh(podLensGeo, lightMat);
      lensB.position.set(lx, 0, 0.28);
      podGroup.add(lensB);
    });

    podGroup.position.set(px, clearanceY - 0.18, 0);
    mainGantry.add(podGroup);
  }

  mainGantry.position.copy(startPos);
  mainGantry.rotation.y = Math.atan2(startTan.x, startTan.z);
  scene.add(mainGantry);

  // --- Secondary Sleek FIA Sector Timing Gantries at t = 0.33 and t = 0.68 ---
  const sectorStripMats = [];
  const sectorTs = [0.33, 0.68];
  sectorTs.forEach((tVal, sIdx) => {
    const pos = trackCurve.getPointAt(tVal);
    const tan = trackCurve.getTangentAt(tVal).normalize();
    const secG = new THREE.Group();
    secG.name = `FIASectorGantry_${sIdx + 1}`;

    const sTowerL = createTrussTower(clearanceY + 1.15, 0.78, 0.78, aluMat, plinthMat);
    sTowerL.position.set(-pillarOffset, 0, 0);
    const sTowerR = createTrussTower(clearanceY + 1.15, 0.78, 0.78, aluMat, plinthMat);
    sTowerR.position.set(pillarOffset, 0, 0);
    secG.add(sTowerL, sTowerR);

    const beam = new THREE.Mesh(new THREE.BoxGeometry(bridgeSpan, 0.95, 0.85), darkHousingMat);
    beam.position.set(0, clearanceY + 0.65, 0);
    beam.castShadow = true;
    secG.add(beam);

    // Brushed aluminum top & bottom trim rails
    const trimBar = new THREE.Mesh(new THREE.BoxGeometry(bridgeSpan + 0.1, 0.14, 0.92), aluMat);
    trimBar.position.set(0, clearanceY + 1.15, 0);
    secG.add(trimBar);

    const stripMat = new THREE.MeshStandardMaterial({
      color: sIdx === 0 ? 0x00e5ff : 0x22ff88,
      emissive: sIdx === 0 ? 0x00e5ff : 0x22ff88,
      emissiveIntensity: 2.0,
      roughness: 0.2
    });
    sectorStripMats.push(stripMat);

    const ledStrip = new THREE.Mesh(new THREE.BoxGeometry(bridgeSpan - 2.4, 0.16, 0.92), stripMat);
    ledStrip.position.set(0, clearanceY + 0.22, 0);
    secG.add(ledStrip);

    secG.position.copy(pos);
    secG.rotation.y = Math.atan2(tan.x, tan.z);
    scene.add(secG);
  });

  return { redrawLedBoard, podLightMats, sectorStripMats };
}

// ============================================================================
// 3. STONE RETAINING ARCHES & REFLECTIVE DELINEATOR POSTS (INSTANCED)
// ============================================================================

function buildRoadsideInfrastructure(scene, trackCurve, trackSamples, computeTerrainHeight, sharedMats) {
  const trackLength = trackCurve.getLength();

  // --- Instanced White/Red Reflective Delineator Posts every 28m ---
  // Strictly placed at road edge halfWidth + 1.1m (6.8m > halfWidth + 1.0m)
  const postLateralDist = ROAD_HALF_WIDTH + 1.1;
  const postStep = 28.0;
  const postCountEst = Math.floor(trackLength / postStep);

  const postMatrices = [];
  const redRefMatrices = [];
  const whiteRefMatrices = [];

  const dummy = new THREE.Object3D();
  const up = new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3();

  for (let i = 0; i < postCountEst; i++) {
    const t = (i * postStep) / trackLength;
    if (isTunnelT(t)) continue;

    // Keep slight clearance around start/finish gantry at t = 0.0
    if (t < 0.008 || t > 0.992) continue;

    const pos = trackCurve.getPointAt(t);
    const tan = trackCurve.getTangentAt(t).normalize();
    right.crossVectors(tan, up).normalize();
    const yaw = Math.atan2(tan.x, tan.z);

    // Place on both outer shoulders (gives intense peripheral speed cues on straights & corners)
    [-1, 1].forEach(side => {
      const px = pos.x + right.x * side * postLateralDist;
      const pz = pos.z + right.z * side * postLateralDist;
      const py = pos.y;

      // Main white guidepost body
      dummy.position.set(px, py + 0.48, pz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      postMatrices.push(dummy.matrix.clone());

      // Red retro-reflective strip facing oncoming traffic (-tangent)
      dummy.position.set(px - tan.x * 0.055, py + 0.74, pz - tan.z * 0.055);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      redRefMatrices.push(dummy.matrix.clone());

      // White/amber retro-reflective strip facing rear (+tangent)
      dummy.position.set(px + tan.x * 0.055, py + 0.74, pz + tan.z * 0.055);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      whiteRefMatrices.push(dummy.matrix.clone());
    });
  }

  if (postMatrices.length > 0) {
    const postGeo = new THREE.BoxGeometry(0.14, 0.98, 0.09);
    const postMat = new THREE.MeshStandardMaterial({
      color: 0xf4f5f7,
      roughness: 0.42,
      metalness: 0.08
    });
    const postInst = new THREE.InstancedMesh(postGeo, postMat, postMatrices.length);
    postInst.castShadow = false;
    postInst.receiveShadow = true;

    const refGeo = new THREE.BoxGeometry(0.11, 0.22, 0.025);
    const redRefMat = new THREE.MeshStandardMaterial({
      color: 0xff2222,
      emissive: 0xff1a1a,
      emissiveIntensity: 1.55,
      roughness: 0.2
    });
    const whiteRefMat = new THREE.MeshStandardMaterial({
      color: 0xfff4d6,
      emissive: 0xffe4a8,
      emissiveIntensity: 1.0,
      roughness: 0.2
    });

    const redInst = new THREE.InstancedMesh(refGeo, redRefMat, redRefMatrices.length);
    const whiteInst = new THREE.InstancedMesh(refGeo, whiteRefMat, whiteRefMatrices.length);

    for (let i = 0; i < postMatrices.length; i++) {
      postInst.setMatrixAt(i, postMatrices[i]);
      redInst.setMatrixAt(i, redRefMatrices[i]);
      whiteInst.setMatrixAt(i, whiteRefMatrices[i]);
    }
    postInst.instanceMatrix.needsUpdate = true;
    redInst.instanceMatrix.needsUpdate = true;
    whiteInst.instanceMatrix.needsUpdate = true;

    scene.add(postInst, redInst, whiteInst);
  }

  // --- Instanced Stone Retaining Arches along Hillside Cut-Banks ---
  // Placed well outside the shoulder & guardrail (halfWidth + 5.6m = 11.3m from centerline)
  const archLateralDist = ROAD_HALF_WIDTH + 5.6;
  const archZones = [
    { startT: 0.14, endT: 0.23, side: -1 },
    { startT: 0.36, endT: 0.46, side: -1 },
    { startT: 0.72, endT: 0.81, side: -1 }
  ];

  const pierMatrices = [];
  const lintelMatrices = [];
  const recessMatrices = [];

  archZones.forEach(zone => {
    const zoneLen = (zone.endT - zone.startT) * trackLength;
    const bays = Math.max(4, Math.floor(zoneLen / 10.5));
    for (let b = 0; b < bays; b++) {
      const t = zone.startT + ((b + 0.5) / bays) * (zone.endT - zone.startT);
      if (isTunnelT(t)) continue;

      const pos = trackCurve.getPointAt(t);
      const tan = trackCurve.getTangentAt(t).normalize();
      right.crossVectors(tan, up).normalize();
      const yaw = Math.atan2(tan.x, tan.z);

      const ax = pos.x + right.x * zone.side * archLateralDist;
      const az = pos.z + right.z * zone.side * archLateralDist;
      const ay = pos.y;

      // Stone pier buttress (extends deep below road level so never floats)
      dummy.position.set(ax, ay + 1.2, az);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      pierMatrices.push(dummy.matrix.clone());

      // Continuous upper stone coping & arch crown wall
      dummy.position.set(ax, ay + 4.35, az);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      lintelMatrices.push(dummy.matrix.clone());

      // Dark shadowed Roman arch recess between piers
      const rx = pos.x + right.x * zone.side * (archLateralDist + 0.55);
      const rz = pos.z + right.z * zone.side * (archLateralDist + 0.55);
      dummy.position.set(rx, ay + 1.8, rz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      recessMatrices.push(dummy.matrix.clone());
    }
  });

  if (pierMatrices.length > 0) {
    const pierGeo = new THREE.BoxGeometry(2.1, 8.2, 2.2);
    const lintelGeo = new THREE.BoxGeometry(2.3, 1.4, 10.8);
    const recessGeo = new THREE.BoxGeometry(1.4, 5.2, 8.6);

    const pierInst = new THREE.InstancedMesh(pierGeo, sharedMats.stoneMat, pierMatrices.length);
    const lintelInst = new THREE.InstancedMesh(lintelGeo, sharedMats.stoneMat, lintelMatrices.length);
    const recessInst = new THREE.InstancedMesh(recessGeo, sharedMats.darkArchMat, recessMatrices.length);

    pierInst.receiveShadow = true;
    lintelInst.receiveShadow = true;

    for (let i = 0; i < pierMatrices.length; i++) {
      pierInst.setMatrixAt(i, pierMatrices[i]);
      lintelInst.setMatrixAt(i, lintelMatrices[i]);
      recessInst.setMatrixAt(i, recessMatrices[i]);
    }
    pierInst.instanceMatrix.needsUpdate = true;
    lintelInst.instanceMatrix.needsUpdate = true;
    recessInst.instanceMatrix.needsUpdate = true;

    scene.add(pierInst, lintelInst, recessInst);
  }
}

// ============================================================================
// 4. COASTAL LIGHTHOUSE & HARBOR PIER (closest.dist > 60m)
// ============================================================================

function buildLighthouseAndPier(scene, sampleTrackClosest, sharedMats) {
  // Select a dramatic coastal rocky headland out by the Mediterranean water, strictly > 60m from track
  const candidates = [
    { x: -105, z: 120 },
    { x: -115, z: -90 },
    { x: -95, z: 240 },
    { x: -130, z: 40 }
  ];

  let site = candidates[0];
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const info = sampleTrackClosest(c.x, c.z, 0.15);
    if (info && info.dist > 68.0) {
      site = c;
      break;
    }
  }

  const headland = new THREE.Group();
  headland.name = 'AmalfiLighthouseAndHarbor';
  headland.position.set(site.x, WATER_LEVEL, site.z);

  // --- Sculpted Rocky Limestone Headland rising out of the sea ---
  const rockMat = new THREE.MeshStandardMaterial({
    map: sharedMats.stoneTex,
    color: 0x7b7368,
    roughness: 0.92,
    metalness: 0.04
  });

  const mainRock = new THREE.Mesh(new THREE.CylinderGeometry(14.5, 23.0, 14.5, 11), rockMat);
  mainRock.position.set(0, 1.0, 0);
  mainRock.receiveShadow = true;
  mainRock.castShadow = true;
  headland.add(mainRock);

  // Secondary craggy sea-stack boulders around the headland perimeter
  const rockClusters = [
    [13, -0.5, 9, 7.5, 8.0],
    [-12, -1.2, 11, 8.2, 7.2],
    [-14, -1.5, -10, 7.0, 6.5],
    [11, -1.8, -12, 6.8, 6.2]
  ];
  rockClusters.forEach(([rx, ry, rz, rad, h]) => {
    const rMesh = new THREE.Mesh(new THREE.DodecahedronGeometry(rad, 1), rockMat);
    rMesh.scale.set(1.15, h / (rad * 1.6), 1.0);
    rMesh.position.set(rx, ry, rz);
    rMesh.receiveShadow = true;
    headland.add(rMesh);
  });

  const deckY = 8.25;

  // --- Classic Italian Striped Stone Lighthouse ---
  const stripeTex = createLighthouseStripeTexture();
  const towerMat = new THREE.MeshStandardMaterial({
    map: stripeTex,
    roughness: 0.72,
    metalness: 0.05
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x1c2128,
    metalness: 0.75,
    roughness: 0.35
  });
  const copperMat = new THREE.MeshStandardMaterial({
    color: 0x3b6e64,
    metalness: 0.6,
    roughness: 0.42
  });

  // Stone octagonal plinth
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 5.4, 3.6, 8), sharedMats.stoneMat);
  plinth.position.set(0, deckY + 1.5, 0);
  plinth.castShadow = true;
  headland.add(plinth);

  // Tapered striped lighthouse tower
  const towerH = 24.0;
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 3.75, towerH, 20), towerMat);
  tower.position.set(0, deckY + 3.2 + towerH * 0.5, 0);
  tower.castShadow = true;
  tower.receiveShadow = true;
  headland.add(tower);

  // Corbelled stone gallery & wrought-iron balcony railing
  const galleryY = deckY + 3.2 + towerH;
  const gallery = new THREE.Mesh(new THREE.CylinderGeometry(3.35, 2.5, 0.9, 16), sharedMats.trimMat);
  gallery.position.set(0, galleryY + 0.45, 0);
  headland.add(gallery);

  const railRing = new THREE.Mesh(new THREE.TorusGeometry(3.2, 0.08, 6, 20), ironMat);
  railRing.rotation.x = Math.PI / 2;
  railRing.position.set(0, galleryY + 1.65, 0);
  headland.add(railRing);

  // Glazed Lantern Room
  const lanternY = galleryY + 2.4;
  const lanternGlassMat = new THREE.MeshStandardMaterial({
    color: 0xfff3cc,
    emissive: 0xffcf70,
    emissiveIntensity: 1.6,
    transparent: true,
    opacity: 0.75,
    roughness: 0.1
  });
  const lanternRoom = new THREE.Mesh(new THREE.CylinderGeometry(1.95, 1.95, 3.0, 12), lanternGlassMat);
  lanternRoom.position.set(0, lanternY, 0);
  headland.add(lanternRoom);

  // Copper cupola dome & lightning finial
  const cupola = new THREE.Mesh(
    new THREE.SphereGeometry(2.05, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52),
    copperMat
  );
  cupola.position.set(0, lanternY + 1.45, 0);
  headland.add(cupola);

  const finial = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.16, 2.2, 6), ironMat);
  finial.position.set(0, lanternY + 4.1, 0);
  headland.add(finial);

  // --- Slowly Rotating Warm Beacon Light & Volumetric Beams ---
  const beaconPivot = new THREE.Group();
  beaconPivot.position.set(0, lanternY + 0.1, 0);

  const coreMat = new THREE.MeshBasicMaterial({ color: 0xfff4c2 });
  const fresnelCore = new THREE.Mesh(new THREE.SphereGeometry(0.95, 12, 10), coreMat);
  beaconPivot.add(fresnelCore);

  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xffd27d,
    transparent: true,
    opacity: 0.18,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide
  });

  const beamLen = 78.0;
  const beamGeo = new THREE.ConeGeometry(13.5, beamLen, 16, 1, true);
  // Orient cone tip at origin extending outward along +Z and -Z
  const beam1 = new THREE.Mesh(beamGeo, beamMat);
  beam1.rotation.x = -Math.PI / 2;
  beam1.position.z = beamLen * 0.5;
  beaconPivot.add(beam1);

  const beam2 = new THREE.Mesh(beamGeo, beamMat);
  beam2.rotation.x = Math.PI / 2;
  beam2.position.z = -beamLen * 0.5;
  beaconPivot.add(beam2);

  // Subtle warm beacon point light (limited range so it doesn't impact performance)
  const beaconLight = { position: new THREE.Vector3(), rotation: new THREE.Euler(), intensity: 0 };
  beaconPivot.add(beaconLight);

  headland.add(beaconPivot);

  // Small whitewashed keeper's cottage beside the lighthouse
  const cottage = new THREE.Mesh(new THREE.BoxGeometry(7.2, 4.2, 5.4), sharedMats.wallMats[0]);
  cottage.position.set(7.6, deckY + 2.0, 2.5);
  cottage.castShadow = true;
  headland.add(cottage);

  const cRoofGeo = new THREE.ConeGeometry(1, 1.8, 4);
  cRoofGeo.rotateY(Math.PI / 4);
  const cRoof = new THREE.Mesh(cRoofGeo, sharedMats.roofMat);
  cRoof.scale.set(5.8, 1, 4.5);
  cRoof.position.set(7.6, deckY + 4.9, 2.5);
  headland.add(cRoof);

  // --- Harbor Pier extending from headland toward the coast/bay ---
  const pierLen = 36.0;
  const pierW = 5.4;
  const pierY = 1.65;
  const pierStartZ = 15.0;

  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x6b513b,
    roughness: 0.88,
    metalness: 0.04
  });
  const warmLampMat = new THREE.MeshStandardMaterial({
    color: 0xffe8b3,
    emissive: 0xffb84d,
    emissiveIntensity: 2.2,
    roughness: 0.2
  });

  // Pier timber deck
  const pierDeck = new THREE.Mesh(new THREE.BoxGeometry(pierW, 0.55, pierLen), woodMat);
  pierDeck.position.set(4.0, pierY, pierStartZ + pierLen * 0.5);
  pierDeck.receiveShadow = true;
  pierDeck.castShadow = true;
  headland.add(pierDeck);

  // Stone/timber support pilings plunging deep below water level
  const pilingGeo = new THREE.CylinderGeometry(0.32, 0.36, 10.0, 8);
  const bollardGeo = new THREE.CylinderGeometry(0.18, 0.22, 0.65, 8);
  const lampPostGeo = new THREE.CylinderGeometry(0.07, 0.09, 3.0, 6);
  const lampHeadGeo = new THREE.SphereGeometry(0.24, 8, 8);

  for (let z = pierStartZ + 3; z <= pierStartZ + pierLen - 2; z += 6.5) {
    [-pierW * 0.42, pierW * 0.42].forEach(dx => {
      const piling = new THREE.Mesh(pilingGeo, sharedMats.stoneMat);
      piling.position.set(4.0 + dx, pierY - 4.8, z);
      headland.add(piling);
    });

    // Iron mooring bollards
    const bollard = new THREE.Mesh(bollardGeo, ironMat);
    bollard.position.set(4.0 + pierW * 0.42, pierY + 0.55, z);
    headland.add(bollard);

    // Warm harbor lanterns on alternating bays
    if (Math.round(z) % 2 === 0) {
      const post = new THREE.Mesh(lampPostGeo, ironMat);
      post.position.set(4.0 - pierW * 0.42, pierY + 1.75, z);
      const globe = new THREE.Mesh(lampHeadGeo, warmLampMat);
      globe.position.set(4.0 - pierW * 0.42, pierY + 3.3, z);
      headland.add(post, globe);
    }
  }

  // 2 Moored Mediterranean Wooden Skiffs gently bobbing beside the pier
  const boats = [];
  const hullMat1 = new THREE.MeshStandardMaterial({ color: 0xf0ece2, roughness: 0.55 });
  const hullMat2 = new THREE.MeshStandardMaterial({ color: 0x2a5478, roughness: 0.55 });
  const boatPositions = [
    { x: 10.6, z: pierStartZ + 14.0, rot: 0.15, mat: hullMat1 },
    { x: 11.2, z: pierStartZ + 27.5, rot: -0.22, mat: hullMat2 }
  ];

  boatPositions.forEach((bp, idx) => {
    const boat = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.85, 6.2), bp.mat);
    hull.position.y = 0.2;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.9, 2.2), sharedMats.trimMat);
    cabin.position.set(0, 0.95, -0.5);
    boat.add(hull, cabin);
    boat.position.set(bp.x, 0.05, bp.z);
    boat.rotation.y = bp.rot;
    headland.add(boat);
    boats.push({ mesh: boat, baseY: 0.05, phase: idx * 2.1 });
  });

  scene.add(headland);
  return { beaconPivot, boats };
}

// ============================================================================
// MAIN EXPORT
// ============================================================================

export function buildAmalfiArchitecture(scene, trackCurve, trackSamples, sampleTrackClosest, computeTerrainHeight) {
  const stuccoTex = createStuccoTexture();
  const roofTex = createTerracottaRoofTexture();
  const stoneTex = createLimestoneTexture();
  const aluTex = createBrushedAluminumTexture();

  // Warm Mediterranean Amalfi stucco palette
  const stuccoColors = [
    0xf2e6d0, // Warm cream
    0xd98b6c, // Terracotta pastel
    0xe3b568, // Amalfi ochre
    0xe6b3a3, // Blush stucco
    0xefe0a8  // Lemon-cream
  ];
  const shutterColors = [
    0x2f523b, // Classic Italian shutter green
    0x3e6349, // Olive-sage green
    0x3b5970, // Mediterranean slate blue
    0x5c3d2e  // Warm walnut
  ];

  const sharedMats = {
    stoneTex,
    wallMats: stuccoColors.map(col => new THREE.MeshStandardMaterial({
      map: stuccoTex,
      color: col,
      roughness: 0.86,
      metalness: 0.02
    })),
    shutterMats: shutterColors.map(col => new THREE.MeshStandardMaterial({
      color: col,
      roughness: 0.72,
      metalness: 0.04
    })),
    roofMat: new THREE.MeshStandardMaterial({
      map: roofTex,
      color: 0xd9c5ba,
      roughness: 0.82,
      metalness: 0.04
    }),
    stoneMat: new THREE.MeshStandardMaterial({
      map: stoneTex,
      color: 0xd2c9bc,
      roughness: 0.9,
      metalness: 0.03
    }),
    trimMat: new THREE.MeshStandardMaterial({
      color: 0xebe3d5,
      roughness: 0.78,
      metalness: 0.02
    }),
    glassMat: new THREE.MeshStandardMaterial({
      color: 0x26313c,
      emissive: 0x4a3518,
      emissiveIntensity: 0.25,
      roughness: 0.18,
      metalness: 0.55
    }),
    darkArchMat: new THREE.MeshStandardMaterial({
      color: 0x201d1a,
      roughness: 0.95,
      metalness: 0.0
    }),
    aluMat: new THREE.MeshStandardMaterial({
      map: aluTex,
      color: 0xdce2e8,
      metalness: 0.84,
      roughness: 0.24
    })
  };

  // Build all 4 Mediterranean architectural & FIA infrastructure systems
  buildAmalfiVillas(scene, trackSamples, sampleTrackClosest, computeTerrainHeight, sharedMats);
  const gantry = buildFiaGantries(scene, trackCurve, trackSamples, sharedMats);
  buildRoadsideInfrastructure(scene, trackCurve, trackSamples, computeTerrainHeight, sharedMats);
  const coastal = buildLighthouseAndPier(scene, sampleTrackClosest, sharedMats);

  let elapsed = 0;
  let ledAccum = 0;

  return {
    update(dt, lapTimeSec, speedKmh) {
      const safeDt = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.1);
      elapsed += safeDt;
      ledAccum += safeDt;

      // 1. Rotate coastal lighthouse warm beacon smoothly
      if (coastal.beaconPivot) {
        coastal.beaconPivot.rotation.y += safeDt * 0.62;
      }

      // 2. Gentle wave bobbing for moored harbor boats
      for (let i = 0; i < coastal.boats.length; i++) {
        const b = coastal.boats[i];
        b.mesh.position.y = b.baseY + Math.sin(elapsed * 1.45 + b.phase) * 0.14;
        b.mesh.rotation.z = Math.sin(elapsed * 1.1 + b.phase) * 0.045;
      }

      // 3. Animate FIA Start/Finish gantry light pods (red launch sequence -> glowing green)
      const tLap = Number.isFinite(lapTimeSec) ? lapTimeSec : 0;
      const inStartSeq = tLap >= 0 && tLap < 3.5;
      for (let i = 0; i < gantry.podLightMats.length; i++) {
        const mat = gantry.podLightMats[i];
        if (inStartSeq) {
          const lit = tLap >= i * 0.55;
          mat.color.setHex(lit ? 0xff1e1e : 0x260808);
          mat.emissive.setHex(lit ? 0xff1e1e : 0x000000);
          mat.emissiveIntensity = lit ? 2.8 : 0.0;
        } else {
          const pulse = 1.9 + Math.sin(elapsed * 3.5 + i * 0.4) * 0.35;
          mat.color.setHex(0x18ff66);
          mat.emissive.setHex(0x18ff66);
          mat.emissiveIntensity = pulse;
        }
      }

      // Subtle pulse on sector timing strips
      for (let i = 0; i < gantry.sectorStripMats.length; i++) {
        gantry.sectorStripMats[i].emissiveIntensity = 1.7 + Math.sin(elapsed * 4.0 + i * 1.5) * 0.4;
      }

      // 4. Throttled live update of overhead LED race board CanvasTexture (~12 Hz)
      if (ledAccum >= 0.08) {
        ledAccum = 0;
        gantry.redrawLedBoard(lapTimeSec, speedKmh);
      }
    }
  };
}
