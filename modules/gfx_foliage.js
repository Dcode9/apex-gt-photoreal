import * as THREE from 'three';

/**
 * Photorealistic 3D Mediterranean Vegetation Module (v6)
 * Uses real Poly Haven bark PBR textures + high-detail 512x512 alpha-cutout
 * botanical branch clusters arranged in multi-angled 3D canopies (Assetto Corsa /
 * Forza Horizon style) — ZERO Roblox icosahedron/sphere blobs!
 */

function createRNG(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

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
    positions.set(pos.array, offset * 3);
    normals.set(g.attributes.normal.array, offset * 3);
    if (uvs) uvs.set(g.attributes.uv.array, offset * 2);
    if (colors) colors.set(g.attributes.color.array, offset * 3);
    offset += pos.count;
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  if (uvs) merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  if (colors) merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return merged;
}

/**
 * Generates a 512x512 crisp alpha-cutout botanical branch/needle cluster texture.
 * mode: 'pine' | 'cypress' | 'olive' | 'bougainvillea'
 */
function createBotanicalBranchTexture(mode, seed) {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const rng = createRNG(seed);

  ctx.clearRect(0, 0, size, size);

  // Draw organic woody sub-twigs radiating from center-bottom
  const drawTwig = (x0, y0, angle, len, width, depth) => {
    if (depth <= 0 || len < 10) return;
    const x1 = x0 + Math.cos(angle) * len;
    const y1 = y0 + Math.sin(angle) * len;

    ctx.strokeStyle = depth > 2 ? '#3d2c1e' : '#4c3a28';
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();

    // Draw foliage along twig
    const steps = mode === 'pine' ? 14 : 18;
    for (let s = 0; s < steps; s++) {
      const t = 0.25 + (s / steps) * 0.75;
      const bx = x0 + (x1 - x0) * t;
      const by = y0 + (y1 - y0) * t;

      if (mode === 'pine') {
        // Fan of crisp Mediterranean stone-pine needles
        const needleCount = 11;
        for (let n = 0; n < needleCount; n++) {
          const na = angle + (rng() - 0.5) * 2.1;
          const nlen = 16 + rng() * 24;
          const shade = rng();
          ctx.strokeStyle =
            shade < 0.3 ? '#1b3519' : shade < 0.75 ? '#2b4d24' : '#3d6630';
          ctx.lineWidth = 1.6 + rng() * 1.1;
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.lineTo(bx + Math.cos(na) * nlen, by + Math.sin(na) * nlen);
          ctx.stroke();
        }
      } else if (mode === 'cypress') {
        // Dense scale-like upward-cupping cypress sprigs
        for (let n = 0; n < 8; n++) {
          const na = angle + (rng() - 0.5) * 1.5;
          const dist = 4 + rng() * 18;
          const lx = bx + Math.cos(na) * dist;
          const ly = by + Math.sin(na) * dist;
          const shade = rng();
          ctx.fillStyle =
            shade < 0.35 ? '#162b17' : shade < 0.75 ? '#213d21' : '#2d5129';
          ctx.beginPath();
          ctx.ellipse(lx, ly, 4 + rng() * 5, 2.2 + rng() * 2.5, na, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (mode === 'olive') {
        // Silvery-sage elongated olive leaves
        for (let n = 0; n < 7; n++) {
          const na = angle + (rng() - 0.5) * 2.4;
          const dist = 4 + rng() * 20;
          const lx = bx + Math.cos(na) * dist;
          const ly = by + Math.sin(na) * dist;
          const shade = rng();
          ctx.fillStyle =
            shade < 0.35 ? '#485c3a' : shade < 0.72 ? '#5e734e' : '#7b8f6b';
          ctx.beginPath();
          ctx.ellipse(lx, ly, 7 + rng() * 5, 2.3 + rng() * 1.4, na, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        // Bougainvillea: dark leaves + vibrant magenta/crimson paper bracts
        for (let n = 0; n < 7; n++) {
          const na = angle + (rng() - 0.5) * 2.6;
          const dist = 4 + rng() * 22;
          const lx = bx + Math.cos(na) * dist;
          const ly = by + Math.sin(na) * dist;
          const isFlower = rng() < 0.56;
          if (isFlower) {
            const s2 = rng();
            ctx.fillStyle = s2 < 0.4 ? '#b81552' : s2 < 0.8 ? '#d62468' : '#ec4888';
            ctx.beginPath();
            ctx.ellipse(lx, ly, 5.5 + rng() * 4.5, 4.0 + rng() * 3.5, na, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.fillStyle = rng() < 0.5 ? '#264420' : '#355c2b';
            ctx.beginPath();
            ctx.ellipse(lx, ly, 6 + rng() * 4, 3.2 + rng() * 2, na, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }

    const branches = 2 + (rng() < 0.5 ? 1 : 0);
    for (let b = 0; b < branches; b++) {
      const spread = (b - (branches - 1) * 0.5) * 0.62 + (rng() - 0.5) * 0.35;
      drawTwig(x1, y1, angle + spread, len * (0.64 + rng() * 0.14), width * 0.68, depth - 1);
    }
  };

  // Build dense irregular organic silhouette inside [0..512]
  if (mode === 'pine') {
    drawTwig(256, 355, -Math.PI / 2, 105, 7, 4);
    drawTwig(256, 355, -Math.PI / 2 - 0.55, 92, 6, 3);
    drawTwig(256, 355, -Math.PI / 2 + 0.55, 92, 6, 3);
    drawTwig(256, 355, -Math.PI / 2 - 1.05, 76, 5, 3);
    drawTwig(256, 355, -Math.PI / 2 + 1.05, 76, 5, 3);
  } else if (mode === 'cypress') {
    drawTwig(256, 460, -Math.PI / 2, 130, 7, 4);
    drawTwig(256, 390, -Math.PI / 2 - 0.25, 110, 5, 3);
    drawTwig(256, 390, -Math.PI / 2 + 0.25, 110, 5, 3);
    drawTwig(256, 310, -Math.PI / 2 - 0.20, 95, 4, 3);
    drawTwig(256, 310, -Math.PI / 2 + 0.20, 95, 4, 3);
  } else {
    drawTwig(256, 380, -Math.PI / 2, 100, 6, 4);
    drawTwig(256, 380, -Math.PI / 2 - 0.7, 90, 5, 3);
    drawTwig(256, 380, -Math.PI / 2 + 0.7, 90, 5, 3);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Builds a 3D multi-angled cluster of curved botanical cards (zero flat X-cards!)
 */
function buildFoliageClusterGeo(cards) {
  const parts = [];
  for (const c of cards) {
    const plane = new THREE.PlaneGeometry(c.w, c.h, 2, 2);
    // Subtle dome curvature on each branch card for realistic 3D shading
    const pos = plane.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i);
      const py = pos.getY(i);
      const r2 = (px * px) / (c.w * c.w + 0.01) + (py * py) / (c.h * c.h + 0.01);
      pos.setZ(i, -r2 * (c.dome ?? 0.35));
    }
    plane.computeVertexNormals();
    if (c.rx) plane.rotateX(c.rx);
    if (c.ry) plane.rotateY(c.ry);
    if (c.rz) plane.rotateZ(c.rz);
    plane.translate(c.x || 0, c.y || 0, c.z || 0);
    parts.push(plane);
  }
  return mergeGeometries(parts);
}

function buildCurvedTrunkGeo(height, rBot, rTop, bendX, bendZ) {
  const segs = 5;
  const geo = new THREE.CylinderGeometry(rTop, rBot, height, 7, segs);
  geo.translate(0, height * 0.5, 0);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = y / height;
    const curve = Math.sin(t * Math.PI * 0.85);
    pos.setX(i, pos.getX(i) + bendX * curve);
    pos.setZ(i, pos.getZ(i) + bendZ * curve);
  }
  geo.computeVertexNormals();
  return geo;
}

function attachWindSway(mat, uTime, amp = 0.14) {
  mat.customProgramCacheKey = () => `apex_foliage_wind_${amp}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>\nuniform float uTime;`
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float instSeed = instanceMatrix[3][0] * 0.17 + instanceMatrix[3][2] * 0.13;
      #else
        float instSeed = 0.0;
      #endif
      float swayH = clamp(position.y * 0.14, 0.0, 1.4);
      transformed.x += sin(uTime * 1.65 + instSeed + position.y * 0.35) * ${amp.toFixed(3)} * swayH;
      transformed.z += cos(uTime * 1.32 + instSeed * 1.3 + position.x * 0.3) * ${(amp * 0.72).toFixed(3)} * swayH;`
    );
  };
}

export function buildMediterraneanFoliage(scene, trackCurve, sampleTrackClosest, computeTerrainHeight, barkTextures = {}) {
  const rng = createRNG(884217);
  const uTime = { value: 0 };
  const foliageGroup = new THREE.Group();
  foliageGroup.name = 'MediterraneanFoliage';

  const barkMat = new THREE.MeshStandardMaterial({
    map: barkTextures.barkAlbedo || null,
    normalMap: barkTextures.barkNormal || null,
    normalScale: new THREE.Vector2(1.1, 1.1),
    color: barkTextures.barkAlbedo ? 0xd2c4b4 : 0x523b2a,
    roughness: 0.94,
    metalness: 0.0
  });

  const makeLeafMat = (tex, tint, amp) => {
    const m = new THREE.MeshStandardMaterial({
      map: tex,
      color: tint,
      alphaTest: 0.34,
      side: THREE.DoubleSide,
      roughness: 0.82,
      metalness: 0.0,
      envMapIntensity: 0.65
    });
    attachWindSway(m, uTime, amp);
    return m;
  };

  const pineTex = createBotanicalBranchTexture('pine', 101);
  const cypressTex = createBotanicalBranchTexture('cypress', 202);
  const oliveTex = createBotanicalBranchTexture('olive', 303);
  const bougTex = createBotanicalBranchTexture('bougainvillea', 404);

  const pineLeafMat = makeLeafMat(pineTex, 0xdfe6d8, 0.16);
  const cypressLeafMat = makeLeafMat(cypressTex, 0xd8e0d2, 0.12);
  const oliveLeafMat = makeLeafMat(oliveTex, 0xe2e8dc, 0.15);
  const bougLeafMat = makeLeafMat(bougTex, 0xffffff, 0.12);

  // Build 3D Archetype Geometries
  // 1. Stone Pine (umbrella canopy of 8 layered horizontal/tilted bough cards)
  const pineTrunkGeo = buildCurvedTrunkGeo(6.8, 0.34, 0.17, 0.55, 0.25);
  const pineCards = [];
  for (let i = 0; i < 7; i++) {
    const ang = (i / 7) * Math.PI * 2;
    const rad = i === 0 ? 0 : 1.75;
    pineCards.push({
      w: 4.4, h: 3.4, dome: 0.55,
      rx: -Math.PI * 0.40 + (i % 2) * 0.14,
      ry: ang,
      x: Math.sin(ang) * rad + 0.45,
      y: 6.4 + (i % 3) * 0.45,
      z: Math.cos(ang) * rad + 0.2
    });
  }
  const pineCrownGeo = buildFoliageClusterGeo(pineCards);

  // 2. Tuscan Cypress (tall columnar cluster of 6 vertical/angled bough cards)
  const cypressTrunkGeo = buildCurvedTrunkGeo(8.2, 0.24, 0.08, 0.12, 0.08);
  const cypressCards = [];
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI;
    cypressCards.push({
      w: 2.5, h: 8.6, dome: 0.28,
      rx: 0.06, ry: ang,
      x: 0, y: 5.5 + (i % 2) * 0.4, z: 0
    });
  }
  const cypressCrownGeo = buildFoliageClusterGeo(cypressCards);

  // 3. Olive Tree (gnarled low trunk + 6 airy silvery-green cards)
  const oliveTrunkGeo = buildCurvedTrunkGeo(2.4, 0.28, 0.16, 0.35, -0.2);
  const oliveCards = [];
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2;
    oliveCards.push({
      w: 3.0, h: 2.5, dome: 0.4,
      rx: -Math.PI * 0.25, ry: ang,
      x: Math.sin(ang) * 0.85 + 0.25, y: 2.8 + (i % 2) * 0.4, z: Math.cos(ang) * 0.85 - 0.15
    });
  }
  const oliveCrownGeo = buildFoliageClusterGeo(oliveCards);

  // 4. Bougainvillea Shrub (4 overlapping blossom/leaf cards)
  const bougCards = [];
  for (let i = 0; i < 4; i++) {
    bougCards.push({
      w: 2.3, h: 1.85, dome: 0.35,
      rx: -0.35, ry: (i / 4) * Math.PI,
      x: 0, y: 0.82, z: 0
    });
  }
  const bougGeo = buildFoliageClusterGeo(bougCards);

  // Sample valid placement spots strictly outside road & tunnel
  const pineSpots = [], cypressSpots = [], oliveSpots = [], bougSpots = [];
  const totalSamples = 620;

  for (let i = 0; i < totalSamples; i++) {
    const t = i / totalSamples;
    if (t >= 0.555 && t <= 0.655) continue; // Keep tunnel clear
    const pt = trackCurve.getPointAt(t);
    const tan = trackCurve.getTangentAt(t).normalize();
    const right = new THREE.Vector3(-tan.z, 0, tan.x).normalize();

    const side = rng() < 0.5 ? 1 : -1;
    const isShrub = rng() < 0.34;
    const offset = isShrub ? (9.8 + rng() * 14.0) : (14.5 + rng() * 48.0);
    const wx = pt.x + right.x * side * offset + (rng() - 0.5) * 4;
    const wz = pt.z + right.z * side * offset + (rng() - 0.5) * 4;

    const closest = sampleTrackClosest(wx, wz, t);
    if (closest.t >= 0.555 && closest.t <= 0.655) continue;
    if (closest.dist < (isShrub ? 9.5 : 13.8)) continue;

    const wy = computeTerrainHeight(wx, wz);
    if (wy < 2.2) continue;

    const spot = { x: wx, y: wy - 0.55, z: wz, sc: (isShrub ? 0.8 : 0.78) + rng() * 0.55, rot: rng() * Math.PI * 2 };
    if (isShrub) bougSpots.push(spot);
    else {
      const r = rng();
      if (r < 0.42) pineSpots.push(spot);
      else if (r < 0.74) cypressSpots.push(spot);
      else oliveSpots.push(spot);
    }
  }

  const dummy = new THREE.Object3D();
  const cTmp = new THREE.Color();

  const populateTree = (spots, trunkGeo, crownGeo, crownMat, castShadow) => {
    if (!spots.length) return;
    const tInst = new THREE.InstancedMesh(trunkGeo, barkMat, spots.length);
    const cInst = new THREE.InstancedMesh(crownGeo, crownMat, spots.length);
    tInst.castShadow = castShadow;
    cInst.castShadow = castShadow;
    cInst.receiveShadow = true;

    spots.forEach((s, i) => {
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set((rng() - 0.5) * 0.06, s.rot, (rng() - 0.5) * 0.06);
      dummy.scale.setScalar(s.sc);
      dummy.updateMatrix();
      tInst.setMatrixAt(i, dummy.matrix);
      cInst.setMatrixAt(i, dummy.matrix);
      cTmp.setHSL(0.26 + (rng() - 0.5) * 0.04, 0.22 + rng() * 0.12, 0.78 + rng() * 0.24);
      cInst.setColorAt(i, cTmp);
    });
    if (cInst.instanceColor) cInst.instanceColor.needsUpdate = true;
    foliageGroup.add(tInst, cInst);
  };

  populateTree(pineSpots, pineTrunkGeo, pineCrownGeo, pineLeafMat, true);
  populateTree(cypressSpots, cypressTrunkGeo, cypressCrownGeo, cypressLeafMat, true);
  populateTree(oliveSpots, oliveTrunkGeo, oliveCrownGeo, oliveLeafMat, false);

  if (bougSpots.length) {
    const bInst = new THREE.InstancedMesh(bougGeo, bougLeafMat, bougSpots.length);
    bInst.receiveShadow = true;
    bougSpots.forEach((s, i) => {
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(0, s.rot, 0);
      dummy.scale.setScalar(s.sc);
      dummy.updateMatrix();
      bInst.setMatrixAt(i, dummy.matrix);
    });
    foliageGroup.add(bInst);
  }

  scene.add(foliageGroup);
  return {
    update(dt) {
      uTime.value = (uTime.value + Math.min(Math.max(dt || 0, 0), 0.1)) % 1000;
    }
  };
}
