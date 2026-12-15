import * as THREE from 'three';

/**
 * Hyper-realistic 3D Mediterranean Vegetation & Wind-Animated Foliage Module
 * Three.js r170 ES Module — zero flat billboard quads, 100% real 3D instanced geometry.
 */

// ---------------------------------------------------------------------------
// Deterministic PRNG (Mulberry32) for reproducible, well-balanced placement
// ---------------------------------------------------------------------------
function createRNG(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Self-contained BufferGeometry merger (avoids external addon imports)
// ---------------------------------------------------------------------------
function mergeGeometries(geometries) {
  const nonIndexed = geometries.map((g) => (g.index ? g.toNonIndexed() : g.clone()));
  let totalVerts = 0;
  let hasUV = true;
  let hasColor = true;

  for (const g of nonIndexed) {
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) hasUV = false;
    if (!g.attributes.color) hasColor = false;
    totalVerts += g.attributes.position.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = hasUV ? new Float32Array(totalVerts * 2) : null;
  const colors = hasColor ? new Float32Array(totalVerts * 3) : null;

  let offset = 0;
  for (const g of nonIndexed) {
    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    const count = pos.count;

    positions.set(pos.array, offset * 3);
    normals.set(norm.array, offset * 3);
    if (uvs) uvs.set(g.attributes.uv.array, offset * 2);
    if (colors) colors.set(g.attributes.color.array, offset * 3);

    offset += count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  if (uvs) merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  if (colors) merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return merged;
}

// ---------------------------------------------------------------------------
// Procedural Canvas Textures (bark fissures + botanical leaf/needle breakup)
// ---------------------------------------------------------------------------
function createBarkTexture() {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const rng = createRNG(104729);
  ctx.fillStyle = '#5a4332';
  ctx.fillRect(0, 0, 256, 256);

  // Vertical bark plates and deep furrows
  for (let i = 0; i < 240; i++) {
    const x = rng() * 256;
    const y = rng() * 256;
    const w = 2 + rng() * 7;
    const h = 18 + rng() * 68;
    const shade = Math.floor(42 + rng() * 64);
    const warm = Math.floor(shade * 0.78);
    const cool = Math.floor(shade * 0.56);
    ctx.fillStyle = `rgb(${shade + 22}, ${warm + 12}, ${cool + 6})`;
    ctx.fillRect(x, y, w, h);
    if (y + h > 256) ctx.fillRect(x, y - 256, w, h);
  }

  // Dark vertical crevices
  for (let i = 0; i < 110; i++) {
    const x = rng() * 256;
    const y = rng() * 256;
    const w = 1 + rng() * 2.5;
    const h = 24 + rng() * 80;
    ctx.fillStyle = 'rgba(22, 14, 9, 0.55)';
    ctx.fillRect(x, y, w, h);
    if (y + h > 256) ctx.fillRect(x, y - 256, w, h);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 4);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFoliageTexture() {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const rng = createRNG(331999);
  ctx.fillStyle = '#cfd4c8';
  ctx.fillRect(0, 0, 256, 256);

  // Micro-leaf & pine-needle stipple in neutral luminance for clean tinting
  for (let i = 0; i < 1800; i++) {
    const x = rng() * 256;
    const y = rng() * 256;
    const rx = 1.5 + rng() * 4.5;
    const ry = 0.9 + rng() * 2.4;
    const ang = rng() * Math.PI;
    const v = Math.floor(148 + rng() * 102);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.fillStyle = `rgb(${v}, ${Math.min(255, v + 4)}, ${Math.max(0, v - 6)})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------------------------------------------------------------------------
// Organic 3D Lobe & Curved Trunk Builders
// ---------------------------------------------------------------------------
function makeOrganicLobe(radius, detail, scaleX, scaleY, scaleZ, noiseAmp, seedOffset, offsetX, offsetY, offsetZ) {
  const geo = new THREE.IcosahedronGeometry(radius, detail);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const nx = v.x / radius;
    const ny = v.y / radius;
    const nz = v.z / radius;

    const n1 = Math.sin(nx * 3.7 + seedOffset) * Math.cos(ny * 3.3 - seedOffset * 0.7) * Math.sin(nz * 3.9 + seedOffset * 1.3);
    const n2 = Math.cos((nx + nz) * 5.4 + seedOffset * 2.1) * Math.sin(ny * 4.8 + seedOffset);
    const disp = 1.0 + (n1 * 0.65 + n2 * 0.35) * noiseAmp;

    pos.setXYZ(
      i,
      v.x * scaleX * disp + offsetX,
      v.y * scaleY * disp + offsetY,
      v.z * scaleZ * disp + offsetZ
    );
  }

  geo.computeVertexNormals();
  return geo;
}

function applyVerticalGradientColors(geo, minY, maxY, lowColorHex, midColorHex, highColorHex) {
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  const cLow = new THREE.Color(lowColorHex);
  const cMid = new THREE.Color(midColorHex);
  const cHigh = new THREE.Color(highColorHex);
  const tmp = new THREE.Color();
  const span = Math.max(0.001, maxY - minY);

  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const ny = norm ? norm.getY(i) : 0.0;
    const h = Math.max(0, Math.min(1, (y - minY) / span));
    // Combine height and upward normal so sunlit tops glow warmly while undersides stay shaded
    const sunFactor = Math.max(0, Math.min(1, h * 0.72 + (ny * 0.5 + 0.5) * 0.28));

    if (sunFactor < 0.5) {
      tmp.copy(cLow).lerp(cMid, sunFactor * 2.0);
    } else {
      tmp.copy(cMid).lerp(cHigh, (sunFactor - 0.5) * 2.0);
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function buildTaperedCurvedTube(points, radiusBottom, radiusTop, radialSegments, tubularSegments, rootFlare = 0.0) {
  const curve = new THREE.CatmullRomCurve3(points);
  const frames = curve.computeFrenetFrames(tubularSegments, false);
  const ringCount = tubularSegments + 1;
  const vertCount = ringCount * (radialSegments + 1);

  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices = [];

  const pt = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const vertex = new THREE.Vector3();

  let vi = 0;
  let ui = 0;

  for (let i = 0; i <= tubularSegments; i++) {
    const t = i / tubularSegments;
    curve.getPointAt(t, pt);
    const N = frames.normals[i];
    const B = frames.binormals[i];

    const flare = rootFlare * Math.pow(Math.max(0, 1.0 - t * 4.0), 2.0);
    const r = radiusBottom * (1.0 - t) + radiusTop * t + flare;

    for (let j = 0; j <= radialSegments; j++) {
      const u = j / radialSegments;
      const theta = u * Math.PI * 2.0;
      const sin = Math.sin(theta);
      const cos = -Math.cos(theta);

      normal.x = cos * N.x + sin * B.x;
      normal.y = cos * N.y + sin * B.y;
      normal.z = cos * N.z + sin * B.z;
      normal.normalize();

      // Subtle bark irregularity near the root collar
      const rib = 1.0 + Math.sin(theta * 5.0 + t * 3.0) * 0.06 * (1.0 - t * 0.7);
      vertex.copy(pt).addScaledVector(normal, r * rib);

      positions[vi] = vertex.x;
      positions[vi + 1] = vertex.y;
      positions[vi + 2] = vertex.z;

      normals[vi] = normal.x;
      normals[vi + 1] = normal.y;
      normals[vi + 2] = normal.z;
      vi += 3;

      uvs[ui] = u;
      uvs[ui + 1] = t * 3.0;
      ui += 2;
    }
  }

  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * (radialSegments + 1) + j;
      const b = (i + 1) * (radialSegments + 1) + j;
      const c = (i + 1) * (radialSegments + 1) + (j + 1);
      const d = i * (radialSegments + 1) + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

// ---------------------------------------------------------------------------
// 1. Italian Stone Pine (Pinus pinea) — Curved Trunk + Umbrella Multi-Lobe Crown
// ---------------------------------------------------------------------------
function buildStonePineGeometries() {
  // Curved main trunk + 3 structural upper fork limbs supporting the umbrella crown
  const mainTrunk = buildTaperedCurvedTube(
    [
      new THREE.Vector3(0.0, 0.0, 0.0),
      new THREE.Vector3(0.14, 2.2, 0.08),
      new THREE.Vector3(0.28, 4.6, -0.06),
      new THREE.Vector3(0.16, 6.8, -0.14),
      new THREE.Vector3(0.06, 8.2, -0.05)
    ],
    0.42,
    0.18,
    8,
    10,
    0.16
  );

  const limb1 = buildTaperedCurvedTube(
    [
      new THREE.Vector3(0.18, 6.2, -0.10),
      new THREE.Vector3(1.15, 7.4, 0.45),
      new THREE.Vector3(2.05, 8.35, 0.85)
    ],
    0.17,
    0.07,
    6,
    5
  );

  const limb2 = buildTaperedCurvedTube(
    [
      new THREE.Vector3(0.16, 6.4, -0.12),
      new THREE.Vector3(-0.95, 7.55, 0.65),
      new THREE.Vector3(-1.85, 8.45, 1.15)
    ],
    0.16,
    0.065,
    6,
    5
  );

  const limb3 = buildTaperedCurvedTube(
    [
      new THREE.Vector3(0.14, 6.3, -0.12),
      new THREE.Vector3(-0.25, 7.5, -1.25),
      new THREE.Vector3(-0.45, 8.4, -2.15)
    ],
    0.15,
    0.065,
    6,
    5
  );

  const trunkGeo = mergeGeometries([mainTrunk, limb1, limb2, limb3]);
  mainTrunk.dispose();
  limb1.dispose();
  limb2.dispose();
  limb3.dispose();

  // Multi-lobe flattened umbrella needle crown
  const lobes = [
    // Central high dome
    makeOrganicLobe(2.35, 2, 1.28, 0.56, 1.25, 0.16, 1.1, 0.05, 9.15, -0.05),
    // Outer umbrella ring lobes
    makeOrganicLobe(1.85, 2, 1.22, 0.48, 1.12, 0.19, 2.4, 2.15, 8.55, 0.78),
    makeOrganicLobe(1.80, 2, 1.18, 0.46, 1.15, 0.18, 3.7, -1.95, 8.65, 1.05),
    makeOrganicLobe(1.75, 2, 1.16, 0.47, 1.20, 0.18, 5.2, -0.45, 8.60, -2.10),
    makeOrganicLobe(1.65, 2, 1.15, 0.45, 1.15, 0.20, 6.8, 1.75, 8.45, -1.55),
    makeOrganicLobe(1.60, 2, 1.12, 0.44, 1.18, 0.19, 8.3, -2.05, 8.40, -1.10),
    // Sun-kissed upper cap puff
    makeOrganicLobe(1.55, 2, 1.18, 0.42, 1.12, 0.15, 9.7, 0.35, 9.65, 0.25)
  ];

  const canopyGeo = mergeGeometries(lobes);
  lobes.forEach((l) => l.dispose());
  // Shaded underside -> rich neutral midtone -> sun-warmed golden-green highlight
  applyVerticalGradientColors(canopyGeo, 7.5, 10.4, 0x5c6e58, 0xb8c4a8, 0xf2f0c8);

  return { trunkGeo, canopyGeo };
}

// ---------------------------------------------------------------------------
// 2. Tuscan Cypress (Cupressus sempervirens) — 3 Stacked Tapered Organic Clusters
//    Normalized to 10.0m total height so instance scale 0.70..1.40 => 7m..14m
// ---------------------------------------------------------------------------
function makeCypressCluster(height, baseRadius, topRadius, centerY, offsetX, offsetZ, seedOffset) {
  const geo = new THREE.IcosahedronGeometry(1.0, 2);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    // Normalize vertical coordinate u in [0, 1] from bottom (-1) to top (+1)
    const u = (v.y + 1.0) * 0.5;
    const angle = Math.atan2(v.z, v.x);

    // Sculpted flame-like cypress profile: gentle bulge near lower-mid, clean taper upward
    const envelope = Math.sin(Math.pow(u, 0.72) * Math.PI);
    const radiusAtU = (baseRadius * (1.0 - u) + topRadius * u) * (0.45 + 0.85 * envelope);

    // Organic foliage tufts & vertical cypress fluting
    const tuft =
      1.0 +
      Math.sin(angle * 5.0 + u * 6.5 + seedOffset) * 0.12 +
      Math.cos(angle * 3.0 - u * 9.0 + seedOffset * 1.7) * 0.09 +
      Math.sin(u * 14.0 + seedOffset) * 0.05;

    const radialLen = Math.hypot(v.x, v.z) || 1.0;
    const rx = (v.x / radialLen) * radiusAtU * tuft;
    const rz = (v.z / radialLen) * radiusAtU * tuft;
    const ry = (u - 0.5) * height;

    pos.setXYZ(i, rx + offsetX, ry + centerY, rz + offsetZ);
  }

  geo.computeVertexNormals();
  return geo;
}

function buildTuscanCypressGeometries() {
  // Short visible dark bark trunk at base (0.0m to 2.2m)
  const trunkGeo = buildTaperedCurvedTube(
    [
      new THREE.Vector3(0.0, 0.0, 0.0),
      new THREE.Vector3(0.02, 1.1, 0.01),
      new THREE.Vector3(0.0, 2.2, 0.0)
    ],
    0.26,
    0.16,
    7,
    5,
    0.07
  );

  // 3 stacked tapered irregular foliage clusters reaching 10.0m total height
  const tier1 = makeCypressCluster(4.2, 1.08, 0.76, 3.25, 0.0, 0.0, 1.3);
  const tier2 = makeCypressCluster(3.8, 0.82, 0.46, 6.05, 0.06, -0.05, 4.1);
  const tier3 = makeCypressCluster(3.1, 0.50, 0.08, 8.45, -0.04, 0.04, 7.6);

  const canopyGeo = mergeGeometries([tier1, tier2, tier3]);
  tier1.dispose();
  tier2.dispose();
  tier3.dispose();
  applyVerticalGradientColors(canopyGeo, 1.2, 10.0, 0x5c705c, 0xa8ba9e, 0xdce6c4);

  return { trunkGeo, canopyGeo };
}

// ---------------------------------------------------------------------------
// 3A. Coastal Olive Tree — Gnarled Multi-Stem Trunk + Airy Silvery-Green Crown
// ---------------------------------------------------------------------------
function buildOliveTreeGeometries() {
  const stem1 = buildTaperedCurvedTube(
    [
      new THREE.Vector3(0.0, 0.0, 0.0),
      new THREE.Vector3(-0.18, 1.0, 0.12),
      new THREE.Vector3(0.12, 2.05, 0.06),
      new THREE.Vector3(0.55, 2.85, -0.25)
    ],
    0.30,
    0.11,
    7,
    7,
    0.12
  );

  const stem2 = buildTaperedCurvedTube(
    [
      new THREE.Vector3(-0.10, 1.15, 0.08),
      new THREE.Vector3(-0.62, 2.0, -0.28),
      new THREE.Vector3(-0.98, 2.75, -0.52)
    ],
    0.16,
    0.07,
    6,
    5
  );

  const stem3 = buildTaperedCurvedTube(
    [
      new THREE.Vector3(0.04, 1.45, 0.08),
      new THREE.Vector3(0.28, 2.25, 0.68),
      new THREE.Vector3(0.45, 2.8, 1.05)
    ],
    0.14,
    0.06,
    6,
    5
  );

  const trunkGeo = mergeGeometries([stem1, stem2, stem3]);
  stem1.dispose();
  stem2.dispose();
  stem3.dispose();

  const lobes = [
    makeOrganicLobe(1.45, 2, 1.15, 0.72, 1.12, 0.22, 2.1, 0.05, 3.35, 0.05),
    makeOrganicLobe(1.22, 2, 1.10, 0.68, 1.08, 0.24, 3.8, 1.15, 3.05, -0.45),
    makeOrganicLobe(1.20, 2, 1.12, 0.70, 1.05, 0.23, 5.4, -1.18, 3.10, -0.55),
    makeOrganicLobe(1.12, 2, 1.08, 0.66, 1.14, 0.22, 7.0, 0.45, 3.00, 1.15),
    makeOrganicLobe(1.05, 2, 1.10, 0.64, 1.06, 0.23, 8.6, -0.68, 2.95, 0.92),
    makeOrganicLobe(0.95, 2, 1.05, 0.62, 1.05, 0.18, 10.2, -0.10, 3.90, -0.10)
  ];

  const canopyGeo = mergeGeometries(lobes);
  lobes.forEach((l) => l.dispose());
  // Silvery-sage sunlit top sheen
  applyVerticalGradientColors(canopyGeo, 2.2, 4.6, 0x6f7d69, 0xc0cab6, 0xeef2e2);

  return { trunkGeo, canopyGeo };
}

// ---------------------------------------------------------------------------
// 3B. Coastal Bougainvillea Shrub — Sculpted Leafy Mound + Vibrant Bract Clusters
// ---------------------------------------------------------------------------
function buildBougainvilleaGeometries() {
  // Dense leafy shrub base (extends to y = -0.25 so slopes never expose a gap)
  const leafLobes = [
    makeOrganicLobe(1.15, 2, 1.24, 0.76, 1.18, 0.22, 1.7, 0.0, 0.72, 0.0),
    makeOrganicLobe(0.92, 2, 1.16, 0.70, 1.10, 0.24, 3.2, 0.92, 0.56, 0.36),
    makeOrganicLobe(0.88, 2, 1.14, 0.68, 1.16, 0.23, 4.9, -0.84, 0.58, -0.32),
    makeOrganicLobe(0.84, 2, 1.12, 0.66, 1.12, 0.24, 6.4, -0.24, 0.54, 0.84)
  ];

  const leafGeo = mergeGeometries(leafLobes);
  leafLobes.forEach((l) => l.dispose());
  applyVerticalGradientColors(leafGeo, 0.0, 1.65, 0x566c4c, 0x9eb38d, 0xcad9b4);

  // Vibrant magenta/crimson bougainvillea bract clusters draped across the upper crown
  const flowerLobes = [
    makeOrganicLobe(0.56, 1, 1.25, 0.72, 1.15, 0.26, 2.5, 0.12, 1.48, 0.14),
    makeOrganicLobe(0.50, 1, 1.18, 0.74, 1.12, 0.28, 4.3, 0.96, 1.08, 0.44),
    makeOrganicLobe(0.52, 1, 1.15, 0.70, 1.18, 0.27, 6.1, -0.88, 1.12, -0.26),
    makeOrganicLobe(0.48, 1, 1.20, 0.68, 1.15, 0.26, 7.8, -0.22, 1.04, 0.96),
    makeOrganicLobe(0.46, 1, 1.15, 0.72, 1.12, 0.28, 9.4, 0.46, 1.02, -0.88),
    makeOrganicLobe(0.42, 1, 1.12, 0.68, 1.14, 0.25, 11.1, -0.52, 1.32, 0.52)
  ];

  const blossomGeo = mergeGeometries(flowerLobes);
  flowerLobes.forEach((l) => l.dispose());
  applyVerticalGradientColors(blossomGeo, 0.65, 1.95, 0x8d4a62, 0xd8a8ba, 0xfff0f6);

  return { leafGeo, blossomGeo };
}

// ---------------------------------------------------------------------------
// Subtle GPU Wind Sway via onBeforeCompile (WebGL2 / iOS Safari safe GLSL)
// ---------------------------------------------------------------------------
function createWindFoliageMaterial(options, sharedTimeUniform, windParams) {
  const mat = new THREE.MeshStandardMaterial(options);
  const cacheKey = `med_foliage_wind_${windParams.key}`;
  mat.customProgramCacheKey = () => cacheKey;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = sharedTimeUniform;
    shader.uniforms.uWindAmp = { value: windParams.amp };
    shader.uniforms.uWindFreq = { value: windParams.freq };
    shader.uniforms.uSwayBaseY = { value: windParams.baseY };
    shader.uniforms.uSwayHeight = { value: windParams.height };

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
uniform float uTime;
uniform float uWindAmp;
uniform float uWindFreq;
uniform float uSwayBaseY;
uniform float uSwayHeight;`
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
float medSwayMask = clamp((position.y - uSwayBaseY) / uSwayHeight, 0.0, 1.0);
medSwayMask = medSwayMask * medSwayMask;
#ifdef USE_INSTANCING
vec3 medInstPos = instanceMatrix[3].xyz;
#else
vec3 medInstPos = vec3(0.0);
#endif
float medPhaseA = uTime * uWindFreq + medInstPos.x * 0.055 + medInstPos.z * 0.045 + position.y * 0.30;
float medPhaseB = uTime * (uWindFreq * 1.85) + medInstPos.z * 0.095 - medInstPos.x * 0.04 + position.x * 0.45;
float medGustX = (sin(medPhaseA) * 0.72 + cos(medPhaseB) * 0.28) * uWindAmp * medSwayMask;
float medGustZ = (cos(medPhaseA * 0.92 + 0.6) * 0.68 + sin(medPhaseB * 1.1) * 0.32) * uWindAmp * medSwayMask;
transformed.x += medGustX;
transformed.z += medGustZ;
transformed.y -= abs(medGustX) * 0.08;`
    );
  };

  return mat;
}

// ---------------------------------------------------------------------------
// Spatial Hash Helper for clean non-overlapping placement
// ---------------------------------------------------------------------------
function createSpatialGrid(cellSize) {
  const cells = new Map();
  return {
    canPlace(x, z, minDist) {
      const minDistSq = minDist * minDist;
      const cx = Math.floor(x / cellSize);
      const cz = Math.floor(z / cellSize);
      const span = Math.ceil(minDist / cellSize);
      for (let gx = cx - span; gx <= cx + span; gx++) {
        for (let gz = cz - span; gz <= cz + span; gz++) {
          const bucket = cells.get(`${gx},${gz}`);
          if (!bucket) continue;
          for (let i = 0; i < bucket.length; i++) {
            const dx = x - bucket[i][0];
            const dz = z - bucket[i][1];
            if (dx * dx + dz * dz < minDistSq) return false;
          }
        }
      }
      return true;
    },
    add(x, z) {
      const key = `${Math.floor(x / cellSize)},${Math.floor(z / cellSize)}`;
      let bucket = cells.get(key);
      if (!bucket) {
        bucket = [];
        cells.set(key, bucket);
      }
      bucket.push([x, z]);
    }
  };
}

// ---------------------------------------------------------------------------
// Main Export: buildMediterraneanFoliage
// ---------------------------------------------------------------------------
export function buildMediterraneanFoliage(scene, trackCurve, sampleTrackClosest, computeTerrainHeight) {
  const rng = createRNG(20260719);
  const upVec = new THREE.Vector3(0, 1, 0);
  const rightVec = new THREE.Vector3();

  const uTime = { value: 0.0 };
  const barkTex = createBarkTexture();
  const foliageTex = createFoliageTexture();

  // Placement rules
  const TREE_MIN_TRACK_DIST = 13.5;
  const SHRUB_MIN_TRACK_DIST = 9.5;
  const MIN_SEA_LEVEL_Y = 2.2;
  const TUNNEL_START_T = 0.56;
  const TUNNEL_END_T = 0.69;
  const TRUNK_SINK_Y = -0.6;

  // Pre-sample track points for fast, evenly distributed Mediterranean placement
  const TRACK_SAMPLES = 360;
  const splinePts = [];
  for (let i = 0; i < TRACK_SAMPLES; i++) {
    const t = i / TRACK_SAMPLES;
    const pos = trackCurve.getPointAt(t);
    const tangent = trackCurve.getTangentAt(t).normalize();
    rightVec.crossVectors(tangent, upVec).normalize();
    splinePts.push({
      t,
      x: pos.x,
      z: pos.z,
      rx: rightVec.x,
      rz: rightVec.z
    });
  }

  const treeGrid = createSpatialGrid(12.0);
  const shrubGrid = createSpatialGrid(6.0);

  function evaluateSpot(x, z, hintT, minTrackDist) {
    // Always pass numeric hintT so callers with a hint-based sampleTrackClosest work safely
    const closest = sampleTrackClosest(x, z, hintT);
    if (!closest) return null;
    if (closest.dist < minTrackDist) return null;
    if (closest.t >= TUNNEL_START_T && closest.t <= TUNNEL_END_T) return null;

    const y = computeTerrainHeight(x, z);
    if (!Number.isFinite(y) || y < MIN_SEA_LEVEL_Y) return null;

    return { x, y, z, closest };
  }

  // -------------------------------------------------------------------------
  // 1. Sample Italian Stone Pines (~180 instances)
  // -------------------------------------------------------------------------
  const TARGET_PINES = 180;
  const pineSpots = [];
  let attempts = 0;
  while (pineSpots.length < TARGET_PINES && attempts < 4500) {
    attempts++;
    const idx = Math.floor(rng() * TRACK_SAMPLES);
    const sp = splinePts[idx];
    const side = rng() < 0.52 ? 1.0 : -1.0;
    // Spread from scenic mid-roadside (15m) out across coastal hills (115m)
    const offset = 15.0 + Math.pow(rng(), 1.25) * 100.0;
    const jitterX = (rng() - 0.5) * 10.0;
    const jitterZ = (rng() - 0.5) * 10.0;
    const x = sp.x + sp.rx * side * offset + jitterX;
    const z = sp.z + sp.rz * side * offset + jitterZ;

    if (!treeGrid.canPlace(x, z, 7.2)) continue;
    const spot = evaluateSpot(x, z, sp.t, TREE_MIN_TRACK_DIST);
    if (!spot) continue;

    treeGrid.add(x, z);
    pineSpots.push({
      x: spot.x,
      y: spot.y + TRUNK_SINK_Y,
      z: spot.z,
      scaleY: 0.85 + rng() * 0.45,
      scaleXZ: 0.82 + rng() * 0.48,
      rotY: rng() * Math.PI * 2.0,
      tiltX: (rng() - 0.5) * 0.08,
      tiltZ: (rng() - 0.5) * 0.08
    });
  }

  // -------------------------------------------------------------------------
  // 2. Sample Tuscan Cypress Trees (~160 instances, 7m-14m height)
  // -------------------------------------------------------------------------
  const TARGET_CYPRESS = 160;
  const cypressSpots = [];

  // Scenic roadside Tuscan cypress avenues (small rhythmic rows along sweeping hills)
  const avenueAnchors = [0.04, 0.14, 0.27, 0.39, 0.48, 0.74, 0.86, 0.94];
  for (const anchorT of avenueAnchors) {
    if (cypressSpots.length >= 64) break;
    const side = rng() < 0.5 ? 1.0 : -1.0;
    const baseOffset = 15.0 + rng() * 8.0;
    for (let k = 0; k < 6; k++) {
      const t = (anchorT + k * 0.0055) % 1.0;
      const sp = splinePts[Math.floor(t * TRACK_SAMPLES) % TRACK_SAMPLES];
      const offset = baseOffset + (rng() - 0.5) * 2.2;
      const x = sp.x + sp.rx * side * offset;
      const z = sp.z + sp.rz * side * offset;

      if (!treeGrid.canPlace(x, z, 4.2)) continue;
      const spot = evaluateSpot(x, z, t, TREE_MIN_TRACK_DIST);
      if (!spot) continue;

      treeGrid.add(x, z);
      const heightScale = 0.7 + rng() * 0.7; // 7m to 14m (base geometry is 10m)
      cypressSpots.push({
        x: spot.x,
        y: spot.y + TRUNK_SINK_Y,
        z: spot.z,
        scaleY: heightScale,
        scaleXZ: heightScale * (0.85 + rng() * 0.25),
        rotY: rng() * Math.PI * 2.0,
        tiltX: (rng() - 0.5) * 0.04,
        tiltZ: (rng() - 0.5) * 0.04
      });
    }
  }

  // Fill remaining cypresses across hillside groves & ridges
  attempts = 0;
  while (cypressSpots.length < TARGET_CYPRESS && attempts < 4500) {
    attempts++;
    const idx = Math.floor(rng() * TRACK_SAMPLES);
    const sp = splinePts[idx];
    const side = rng() < 0.5 ? 1.0 : -1.0;
    const offset = 14.5 + Math.pow(rng(), 1.3) * 95.0;
    const x = sp.x + sp.rx * side * offset + (rng() - 0.5) * 8.0;
    const z = sp.z + sp.rz * side * offset + (rng() - 0.5) * 8.0;

    if (!treeGrid.canPlace(x, z, 4.5)) continue;
    const spot = evaluateSpot(x, z, sp.t, TREE_MIN_TRACK_DIST);
    if (!spot) continue;

    treeGrid.add(x, z);
    const heightScale = 0.7 + rng() * 0.7; // 7m to 14m
    cypressSpots.push({
      x: spot.x,
      y: spot.y + TRUNK_SINK_Y,
      z: spot.z,
      scaleY: heightScale,
      scaleXZ: heightScale * (0.82 + rng() * 0.28),
      rotY: rng() * Math.PI * 2.0,
      tiltX: (rng() - 0.5) * 0.05,
      tiltZ: (rng() - 0.5) * 0.05
    });
  }

  // -------------------------------------------------------------------------
  // 3A. Sample Coastal Olive Trees (~115 instances)
  // -------------------------------------------------------------------------
  const TARGET_OLIVES = 115;
  const oliveSpots = [];
  attempts = 0;
  while (oliveSpots.length < TARGET_OLIVES && attempts < 3500) {
    attempts++;
    const idx = Math.floor(rng() * TRACK_SAMPLES);
    const sp = splinePts[idx];
    const side = rng() < 0.55 ? 1.0 : -1.0;
    const offset = 14.0 + Math.pow(rng(), 1.35) * 78.0;
    const x = sp.x + sp.rx * side * offset + (rng() - 0.5) * 7.0;
    const z = sp.z + sp.rz * side * offset + (rng() - 0.5) * 7.0;

    if (!treeGrid.canPlace(x, z, 5.2)) continue;
    const spot = evaluateSpot(x, z, sp.t, TREE_MIN_TRACK_DIST);
    if (!spot) continue;

    treeGrid.add(x, z);
    oliveSpots.push({
      x: spot.x,
      y: spot.y + TRUNK_SINK_Y,
      z: spot.z,
      scaleY: 0.78 + rng() * 0.44,
      scaleXZ: 0.85 + rng() * 0.5,
      rotY: rng() * Math.PI * 2.0,
      tiltX: (rng() - 0.5) * 0.09,
      tiltZ: (rng() - 0.5) * 0.09
    });
  }

  // -------------------------------------------------------------------------
  // 3B. Sample Bougainvillea Shrubs (~105 instances, lining shoulders & hills)
  // -------------------------------------------------------------------------
  const TARGET_BOUG = 105;
  const bougSpots = [];
  attempts = 0;
  while (bougSpots.length < TARGET_BOUG && attempts < 3500) {
    attempts++;
    const idx = Math.floor(rng() * TRACK_SAMPLES);
    const sp = splinePts[idx];
    const side = rng() < 0.5 ? 1.0 : -1.0;
    // Favor road shoulders (9.8m-24m) with some spilling onto sunlit slopes
    const offset = 9.8 + Math.pow(rng(), 1.8) * 38.0;
    const x = sp.x + sp.rx * side * offset + (rng() - 0.5) * 4.5;
    const z = sp.z + sp.rz * side * offset + (rng() - 0.5) * 4.5;

    if (!shrubGrid.canPlace(x, z, 3.6)) continue;
    const spot = evaluateSpot(x, z, sp.t, SHRUB_MIN_TRACK_DIST);
    if (!spot) continue;

    shrubGrid.add(x, z);
    bougSpots.push({
      x: spot.x,
      y: spot.y - 0.35,
      z: spot.z,
      scaleY: 0.75 + rng() * 0.55,
      scaleXZ: 0.85 + rng() * 0.65,
      rotY: rng() * Math.PI * 2.0,
      tiltX: (rng() - 0.5) * 0.08,
      tiltZ: (rng() - 0.5) * 0.08
    });
  }

  // -------------------------------------------------------------------------
  // Build Geometries, Materials, and InstancedMeshes
  // -------------------------------------------------------------------------
  const foliageGroup = new THREE.Group();
  foliageGroup.name = 'MediterraneanFoliage';

  const pineBarkMat = new THREE.MeshStandardMaterial({
    color: 0x7a5740,
    map: barkTex,
    bumpMap: barkTex,
    bumpScale: 0.22,
    roughness: 0.94,
    metalness: 0.0
  });

  const cypressBarkMat = new THREE.MeshStandardMaterial({
    color: 0x523f32,
    map: barkTex,
    bumpMap: barkTex,
    bumpScale: 0.18,
    roughness: 0.96,
    metalness: 0.0
  });

  const oliveBarkMat = new THREE.MeshStandardMaterial({
    color: 0x7f7769,
    map: barkTex,
    bumpMap: barkTex,
    bumpScale: 0.24,
    roughness: 0.95,
    metalness: 0.0
  });

  const pineCanopyMat = createWindFoliageMaterial(
    {
      color: 0xffffff,
      map: foliageTex,
      bumpMap: foliageTex,
      bumpScale: 0.18,
      vertexColors: true,
      roughness: 0.86,
      metalness: 0.0
    },
    uTime,
    { key: 'pine', amp: 0.24, freq: 1.15, baseY: 7.4, height: 3.2 }
  );

  const cypressCanopyMat = createWindFoliageMaterial(
    {
      color: 0xffffff,
      map: foliageTex,
      bumpMap: foliageTex,
      bumpScale: 0.20,
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.0
    },
    uTime,
    { key: 'cypress', amp: 0.34, freq: 1.35, baseY: 1.4, height: 8.6 }
  );

  const oliveCanopyMat = createWindFoliageMaterial(
    {
      color: 0xffffff,
      map: foliageTex,
      bumpMap: foliageTex,
      bumpScale: 0.16,
      vertexColors: true,
      roughness: 0.84,
      metalness: 0.0
    },
    uTime,
    { key: 'olive', amp: 0.16, freq: 1.45, baseY: 2.1, height: 2.6 }
  );

  const bougLeafMat = createWindFoliageMaterial(
    {
      color: 0xffffff,
      map: foliageTex,
      bumpMap: foliageTex,
      bumpScale: 0.14,
      vertexColors: true,
      roughness: 0.84,
      metalness: 0.0
    },
    uTime,
    { key: 'boug_leaf', amp: 0.09, freq: 1.85, baseY: 0.1, height: 1.6 }
  );

  const bougBlossomMat = createWindFoliageMaterial(
    {
      color: 0xffffff,
      map: foliageTex,
      bumpMap: foliageTex,
      bumpScale: 0.12,
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.0
    },
    uTime,
    { key: 'boug_blossom', amp: 0.11, freq: 1.9, baseY: 0.2, height: 1.8 }
  );

  const dummy = new THREE.Object3D();
  const colorTmp = new THREE.Color();

  function populateInstancedPair(spots, geoA, matA, geoB, matB, paletteB, paletteA = null) {
    const count = spots.length;
    if (count === 0) return;

    const meshA = new THREE.InstancedMesh(geoA, matA, count);
    const meshB = new THREE.InstancedMesh(geoB, matB, count);
    meshA.castShadow = true;
    meshA.receiveShadow = true;
    meshB.castShadow = true;
    meshB.receiveShadow = true;
    meshA.frustumCulled = false;
    meshB.frustumCulled = false;

    for (let i = 0; i < count; i++) {
      const s = spots[i];
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(s.tiltX, s.rotY, s.tiltZ);
      dummy.scale.set(s.scaleXZ, s.scaleY, s.scaleXZ);
      dummy.updateMatrix();

      meshA.setMatrixAt(i, dummy.matrix);
      meshB.setMatrixAt(i, dummy.matrix);

      if (paletteA) {
        const hexA = paletteA[Math.floor(rng() * paletteA.length)];
        colorTmp.setHex(hexA).offsetHSL((rng() - 0.5) * 0.015, (rng() - 0.5) * 0.04, (rng() - 0.5) * 0.04);
        meshA.setColorAt(i, colorTmp);
      }

      const hexB = paletteB[Math.floor(rng() * paletteB.length)];
      colorTmp.setHex(hexB).offsetHSL((rng() - 0.5) * 0.02, (rng() - 0.5) * 0.06, (rng() - 0.5) * 0.05);
      meshB.setColorAt(i, colorTmp);
    }

    meshA.instanceMatrix.needsUpdate = true;
    meshB.instanceMatrix.needsUpdate = true;
    if (meshA.instanceColor) meshA.instanceColor.needsUpdate = true;
    if (meshB.instanceColor) meshB.instanceColor.needsUpdate = true;

    foliageGroup.add(meshA, meshB);
  }

  // Italian Stone Pines
  const pineGeos = buildStonePineGeometries();
  populateInstancedPair(
    pineSpots,
    pineGeos.trunkGeo,
    pineBarkMat,
    pineGeos.canopyGeo,
    pineCanopyMat,
    [0x2d4c25, 0x36582a, 0x3e6230, 0x294422, 0x466834]
  );

  // Tuscan Cypress Trees
  const cypressGeos = buildTuscanCypressGeometries();
  populateInstancedPair(
    cypressSpots,
    cypressGeos.trunkGeo,
    cypressBarkMat,
    cypressGeos.canopyGeo,
    cypressCanopyMat,
    [0x1a341d, 0x1f3b21, 0x244225, 0x162d19, 0x294827]
  );

  // Coastal Olive Trees
  const oliveGeos = buildOliveTreeGeometries();
  populateInstancedPair(
    oliveSpots,
    oliveGeos.trunkGeo,
    oliveBarkMat,
    oliveGeos.canopyGeo,
    oliveCanopyMat,
    [0x6b7f5d, 0x768b67, 0x617654, 0x829573, 0x687b5b]
  );

  // Coastal Bougainvillea Shrubs (deep leafy mound + magenta/crimson bracts)
  const bougGeos = buildBougainvilleaGeometries();
  populateInstancedPair(
    bougSpots,
    bougGeos.leafGeo,
    bougLeafMat,
    bougGeos.blossomGeo,
    bougBlossomMat,
    [0xc81d5c, 0xdc266d, 0xb01548, 0xe4347a, 0xa81944, 0xd41f52],
    [0x2a4824, 0x315229, 0x243f1f, 0x38592e]
  );

  scene.add(foliageGroup);

  return {
    update(dt) {
      const step = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.1);
      uTime.value += step;
    }
  };
}
