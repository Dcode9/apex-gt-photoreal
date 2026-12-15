import * as THREE from 'three';

const TRACK_WIDTH = 11.4;
const HALF_W = TRACK_WIDTH * 0.5;
const SHOULDER_WIDTH = 2.2;
const RAIL_DIST = HALF_W + SHOULDER_WIDTH + 0.6;

const TUNNEL_START_T = 0.585;
const TUNNEL_END_T = 0.665;
const TUNNEL_RADIUS = HALF_W + 3.2;

const STUD_SPACING_M = 18.0;
const TUNNEL_LAMP_SPACING_M = 14.5;
const STREETLAMP_SAMPLE_STEP = 10;
const DYNAMIC_TUNNEL_LIGHT_POOL = 2;

const WORLD_UP = new THREE.Vector3(0, 1, 0);
const FALLBACK_UP = new THREE.Vector3(0, 0, 1);

/**
 * Generates a soft radial additive glow texture for streetlamp and tunnel halos.
 */
function createRadialHaloTexture(size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const half = size * 0.5;

  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, 'rgba(255, 248, 232, 1.0)');
  grad.addColorStop(0.16, 'rgba(255, 214, 145, 0.85)');
  grad.addColorStop(0.42, 'rgba(255, 162, 64, 0.34)');
  grad.addColorStop(0.72, 'rgba(255, 118, 28, 0.08)');
  grad.addColorStop(1.0, 'rgba(255, 96, 12, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a downward-fading volumetric sodium light-cone sprite texture for tunnel lamps.
 */
function createVolumetricConeTexture(width = 128, height = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, width, height);

  // Soft trapezoidal volumetric beam with feathered edges
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0.0, 'rgba(255, 238, 200, 0.62)');
  grad.addColorStop(0.18, 'rgba(255, 192, 108, 0.36)');
  grad.addColorStop(0.55, 'rgba(255, 152, 56, 0.13)');
  grad.addColorStop(1.0, 'rgba(255, 120, 24, 0.0)');

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(width * 0.34, 0);
  ctx.lineTo(width * 0.66, 0);
  ctx.lineTo(width * 0.96, height);
  ctx.lineTo(width * 0.04, height);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.restore();

  // Soft horizontal feathering mask via radial overlay at top source
  const topGlow = ctx.createRadialGradient(
    width * 0.5, height * 0.06, 2,
    width * 0.5, height * 0.14, width * 0.48
  );
  topGlow.addColorStop(0.0, 'rgba(255, 248, 228, 0.85)');
  topGlow.addColorStop(0.45, 'rgba(255, 188, 92, 0.28)');
  topGlow.addColorStop(1.0, 'rgba(255, 140, 32, 0.0)');
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = topGlow;
  ctx.fillRect(0, 0, width, height * 0.5);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Normalizes a position/vector input (THREE.Vector3, plain {x,y,z}, or [x,y,z]) into `out`.
 */
function readVec3(input, out) {
  if (!input) return out;
  if (Array.isArray(input)) {
    return out.set(input[0] || 0, input[1] || 0, input[2] || 0);
  }
  return out.set(input.x || 0, input.y || 0, input.z || 0);
}

/**
 * Creates hyper-realistic lighting, reflective cat's-eye road studs, tunnel lighting strips
 * with volumetric sodium halos, coastal streetlamp glow billboards, and texel-snapped
 * directional shadow stabilization.
 *
 * @param {THREE.Scene} scene
 * @param {THREE.Curve<THREE.Vector3>} trackCurve
 * @param {Array<{t:number, pos:THREE.Vector3, tangent:THREE.Vector3, right:THREE.Vector3}>} trackSamples
 * @returns {{ update: (dt:number, carPos:THREE.Vector3|{x:number,y:number,z:number}, sunLight:THREE.DirectionalLight, sunDir:THREE.Vector3|number[]|{x:number,y:number,z:number}, presetIndex:number, headlightsOn:boolean) => void, group: THREE.Group, dispose: () => void }}
 */
export function createHyperLighting(scene, trackCurve, trackSamples = []) {
  const rootGroup = new THREE.Group();
  rootGroup.name = 'HyperLightingGroup';
  scene.add(rootGroup);

  const disposables = [];
  const trackLength = trackCurve && typeof trackCurve.getLength === 'function'
    ? trackCurve.getLength()
    : 2400;

  // Helper to sample track frame at normalized t in [0, 1)
  const tmpPos = new THREE.Vector3();
  const tmpTan = new THREE.Vector3();
  const tmpRight = new THREE.Vector3();
  const tmpNormal = new THREE.Vector3();
  const tmpMat = new THREE.Matrix4();
  const tmpQuat = new THREE.Quaternion();
  const tmpScale = new THREE.Vector3(1, 1, 1);
  const tmpBasis = new THREE.Matrix4();

  function sampleFrameAt(tNorm, outPos, outTan, outRight) {
    const t = ((tNorm % 1) + 1) % 1;
    if (trackCurve && typeof trackCurve.getPointAt === 'function') {
      trackCurve.getPointAt(t, outPos);
      trackCurve.getTangentAt(t, outTan).normalize();
    } else if (trackSamples.length > 0) {
      const idx = Math.floor(t * trackSamples.length) % trackSamples.length;
      const s = trackSamples[idx];
      outPos.copy(s.pos);
      outTan.copy(s.tangent).normalize();
    } else {
      outPos.set(0, 0, 0);
      outTan.set(0, 0, 1);
    }
    outRight.crossVectors(outTan, WORLD_UP);
    if (outRight.lengthSq() < 1e-6) {
      outRight.set(1, 0, 0);
    } else {
      outRight.normalize();
    }
  }

  function buildOrientedMatrix(pos, right, tan, scaleVec, outMat) {
    tmpNormal.crossVectors(right, tan).normalize();
    if (tmpNormal.y < 0) tmpNormal.negate();
    tmpBasis.makeBasis(right, tmpNormal, tan);
    tmpQuat.setFromRotationMatrix(tmpBasis);
    outMat.compose(pos, tmpQuat, scaleVec);
  }

  // =========================================================================
  // 1. REFLECTIVE CAT'S-EYE ROAD STUDS (InstancedMesh, every 18m)
  // =========================================================================
  const studCountAlong = Math.max(1, Math.floor(trackLength / STUD_SPACING_M));
  const housingMatrices = [];
  const outdoorAmberMatrices = [];
  const outdoorWhiteMatrices = [];
  const tunnelAmberMatrices = [];
  const tunnelWhiteMatrices = [];

  const studPos = new THREE.Vector3();
  const edgeOffset = HALF_W - 0.16;

  for (let i = 0; i < studCountAlong; i++) {
    const t = i / studCountAlong;
    sampleFrameAt(t, tmpPos, tmpTan, tmpRight);
    const inTunnel = t >= TUNNEL_START_T && t <= TUNNEL_END_T;

    // Three lanes of studs: left edge (amber), centerline (white), right edge (amber)
    const offsets = [-edgeOffset, 0, edgeOffset];
    for (let k = 0; k < 3; k++) {
      const lateral = offsets[k];
      studPos.copy(tmpPos).addScaledVector(tmpRight, lateral);
      studPos.y += 0.068;

      const housingMat = new THREE.Matrix4();
      buildOrientedMatrix(studPos, tmpRight, tmpTan, tmpScale, housingMat);
      housingMatrices.push(housingMat);

      const lensPos = studPos.clone();
      lensPos.y += 0.016;
      const lensMat = new THREE.Matrix4();
      buildOrientedMatrix(lensPos, tmpRight, tmpTan, tmpScale, lensMat);

      const isCenter = k === 1;
      if (inTunnel) {
        if (isCenter) tunnelWhiteMatrices.push(lensMat);
        else tunnelAmberMatrices.push(lensMat);
      } else {
        if (isCenter) outdoorWhiteMatrices.push(lensMat);
        else outdoorAmberMatrices.push(lensMat);
      }
    }
  }

  // Cast-aluminum road stud body
  const studHousingGeo = new THREE.BoxGeometry(0.16, 0.028, 0.14);
  const studHousingMat = new THREE.MeshStandardMaterial({
    color: 0x262b33,
    metalness: 0.78,
    roughness: 0.36
  });
  const studHousingInst = new THREE.InstancedMesh(studHousingGeo, studHousingMat, housingMatrices.length);
  studHousingInst.receiveShadow = true;
  for (let i = 0; i < housingMatrices.length; i++) {
    studHousingInst.setMatrixAt(i, housingMatrices[i]);
  }
  studHousingInst.instanceMatrix.needsUpdate = true;
  rootGroup.add(studHousingInst);
  disposables.push(studHousingGeo, studHousingMat);

  // Retro-reflective lens geometry (slightly raised prism strip)
  const studLensGeo = new THREE.BoxGeometry(0.11, 0.018, 0.148);
  disposables.push(studLensGeo);

  const outdoorAmberMat = new THREE.MeshStandardMaterial({
    color: 0xffb338,
    emissive: 0xff9414,
    emissiveIntensity: 0.6,
    roughness: 0.14,
    metalness: 0.12
  });
  const outdoorWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xf4f8ff,
    emissive: 0xdbeeff,
    emissiveIntensity: 0.55,
    roughness: 0.12,
    metalness: 0.1
  });
  const tunnelAmberMat = new THREE.MeshStandardMaterial({
    color: 0xffc04d,
    emissive: 0xff9818,
    emissiveIntensity: 4.8,
    roughness: 0.12,
    metalness: 0.1
  });
  const tunnelWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xe6f2ff,
    emissiveIntensity: 4.4,
    roughness: 0.1,
    metalness: 0.1
  });
  disposables.push(outdoorAmberMat, outdoorWhiteMat, tunnelAmberMat, tunnelWhiteMat);

  function createInstancedFromMatrices(geo, mat, mats) {
    if (mats.length === 0) return null;
    const mesh = new THREE.InstancedMesh(geo, mat, mats.length);
    for (let i = 0; i < mats.length; i++) {
      mesh.setMatrixAt(i, mats[i]);
    }
    mesh.instanceMatrix.needsUpdate = true;
    rootGroup.add(mesh);
    return mesh;
  }

  createInstancedFromMatrices(studLensGeo, outdoorAmberMat, outdoorAmberMatrices);
  createInstancedFromMatrices(studLensGeo, outdoorWhiteMat, outdoorWhiteMatrices);
  createInstancedFromMatrices(studLensGeo, tunnelAmberMat, tunnelAmberMatrices);
  createInstancedFromMatrices(studLensGeo, tunnelWhiteMat, tunnelWhiteMatrices);

  // =========================================================================
  // 2. TUNNEL INTERIOR LIGHT STRIPS & WARM SODIUM GLOW HALOS (0.585 -> 0.665)
  // =========================================================================
  const haloTex = createRadialHaloTexture(128);
  const coneTex = createVolumetricConeTexture(128, 256);
  disposables.push(haloTex, coneTex);

  const tunnelSpanT = TUNNEL_END_T - TUNNEL_START_T;
  const tunnelLengthM = Math.max(20, trackLength * tunnelSpanT);
  const tunnelLampCount = Math.max(4, Math.floor(tunnelLengthM / TUNNEL_LAMP_SPACING_M));

  const fixtureHousingGeo = new THREE.BoxGeometry(3.2, 0.18, 0.88);
  const fixtureHousingMat = new THREE.MeshStandardMaterial({
    color: 0x1a1e26,
    metalness: 0.82,
    roughness: 0.34
  });

  const lightStripGeo = new THREE.BoxGeometry(2.85, 0.09, 0.42);
  const lightStripMat = new THREE.MeshStandardMaterial({
    color: 0xfff0d4,
    emissive: 0xffa638,
    emissiveIntensity: 6.2,
    roughness: 0.15,
    metalness: 0.05
  });

  // Recessed side-wall guide strips for high-speed tunnel perspective
  const wallStripGeo = new THREE.BoxGeometry(0.08, 0.14, 3.2);
  const wallStripMat = new THREE.MeshStandardMaterial({
    color: 0xffd599,
    emissive: 0xff8c24,
    emissiveIntensity: 3.4,
    roughness: 0.25
  });

  const fixtureHousingInst = new THREE.InstancedMesh(fixtureHousingGeo, fixtureHousingMat, tunnelLampCount);
  const lightStripInst = new THREE.InstancedMesh(lightStripGeo, lightStripMat, tunnelLampCount);
  const wallStripInst = new THREE.InstancedMesh(wallStripGeo, wallStripMat, tunnelLampCount * 2);

  disposables.push(
    fixtureHousingGeo, fixtureHousingMat,
    lightStripGeo, lightStripMat,
    wallStripGeo, wallStripMat
  );

  const tunnelConeMat = new THREE.SpriteMaterial({
    map: coneTex,
    color: 0xffb85c,
    transparent: true,
    opacity: 0.30,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false
  });
  const tunnelHaloMat = new THREE.SpriteMaterial({
    map: haloTex,
    color: 0xffbe6b,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false
  });
  disposables.push(tunnelConeMat, tunnelHaloMat);

  const tunnelLampPositions = [];
  const ceilingHeight = TUNNEL_RADIUS - 0.82;
  const fixturePos = new THREE.Vector3();
  const stripPos = new THREE.Vector3();
  const wallPos = new THREE.Vector3();

  for (let i = 0; i < tunnelLampCount; i++) {
    const frac = (i + 0.5) / tunnelLampCount;
    const t = TUNNEL_START_T + frac * tunnelSpanT;
    sampleFrameAt(t, tmpPos, tmpTan, tmpRight);

    // Overhead recessed housing
    fixturePos.set(tmpPos.x, tmpPos.y + ceilingHeight, tmpPos.z);
    buildOrientedMatrix(fixturePos, tmpRight, tmpTan, tmpScale, tmpMat);
    fixtureHousingInst.setMatrixAt(i, tmpMat);

    // Overhead warm sodium/LED diffuser strip
    stripPos.set(tmpPos.x, tmpPos.y + ceilingHeight - 0.08, tmpPos.z);
    buildOrientedMatrix(stripPos, tmpRight, tmpTan, tmpScale, tmpMat);
    lightStripInst.setMatrixAt(i, tmpMat);

    // Left & right low tunnel wall guide strips
    for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
      const side = sideIdx === 0 ? -1 : 1;
      wallPos.copy(tmpPos).addScaledVector(tmpRight, side * (HALF_W + 2.45));
      wallPos.y += 1.45;
      buildOrientedMatrix(wallPos, tmpRight, tmpTan, tmpScale, tmpMat);
      wallStripInst.setMatrixAt(i * 2 + sideIdx, tmpMat);
    }

    // Store world position for pooled dynamic PointLights
    const lampWorldPos = new THREE.Vector3(tmpPos.x, tmpPos.y + ceilingHeight - 0.55, tmpPos.z);
    tunnelLampPositions.push(lampWorldPos);

    // Subtle additive overhead sodium halo sprite
    const haloSprite = new THREE.Sprite(tunnelHaloMat);
    haloSprite.position.set(tmpPos.x, tmpPos.y + ceilingHeight - 0.2, tmpPos.z);
    haloSprite.scale.set(5.4, 2.8, 1);
    rootGroup.add(haloSprite);

    // Subtle additive volumetric light-cone sprite underneath each lamp
    const coneSprite = new THREE.Sprite(tunnelConeMat);
    coneSprite.position.set(tmpPos.x, tmpPos.y + ceilingHeight - 3.3, tmpPos.z);
    coneSprite.scale.set(6.8, 6.4, 1);
    rootGroup.add(coneSprite);
  }

  fixtureHousingInst.instanceMatrix.needsUpdate = true;
  lightStripInst.instanceMatrix.needsUpdate = true;
  wallStripInst.instanceMatrix.needsUpdate = true;
  rootGroup.add(fixtureHousingInst, lightStripInst, wallStripInst);

  // Pooled dynamic PointLights that leapfrog to the nearest tunnel lamps around the car
  // so driving at 250 km/h produces crisp, rapid specular flashes across the car body.
  const tunnelPointLights = [];
  for (let i = 0; i < DYNAMIC_TUNNEL_LIGHT_POOL; i++) {
    const pl = new THREE.PointLight(0xffb454, 0, 34, 1.55);
    pl.visible = false;
    rootGroup.add(pl);
    tunnelPointLights.push(pl);
  }

  // =========================================================================
  // 3. COASTAL STREETLAMP LIGHT HALOS (Sunset 0.45, Night 1.0, Daylight 0.0)
  // =========================================================================
  const streetHaloGroup = new THREE.Group();
  streetHaloGroup.name = 'StreetlampHalos';
  rootGroup.add(streetHaloGroup);

  const streetHaloMat = new THREE.SpriteMaterial({
    map: haloTex,
    color: 0xffc06a,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: true
  });
  disposables.push(streetHaloMat);

  const sampleCount = trackSamples.length > 0 ? trackSamples.length : 560;
  const lampDist = RAIL_DIST + 0.8;

  for (let i = 0; i < sampleCount; i += STREETLAMP_SAMPLE_STEP) {
    const t = i / sampleCount;
    // Skip tunnel zone (matching both main.js 0.57..0.64 and hyper tunnel 0.585..0.665)
    if (t >= 0.57 && t <= TUNNEL_END_T) continue;

    if (trackSamples.length > 0) {
      const s = trackSamples[i];
      tmpPos.copy(s.pos);
      tmpTan.copy(s.tangent).normalize();
      tmpRight.copy(s.right).normalize();
    } else {
      sampleFrameAt(t, tmpPos, tmpTan, tmpRight);
    }

    const side = (i % (STREETLAMP_SAMPLE_STEP * 2) === 0) ? 1 : -1;
    const rotY = Math.atan2(tmpTan.x, tmpTan.z);
    const cosY = Math.cos(rotY);
    const sinY = Math.sin(rotY);

    // Match streetlamp bulb transform from world layout: pole at side*lampDist, bulb local (-side*1.85, 7.38, 0)
    const poleX = tmpPos.x + tmpRight.x * side * lampDist;
    const poleZ = tmpPos.z + tmpRight.z * side * lampDist;
    const localBulbX = -side * 1.85;
    const bulbX = poleX + localBulbX * cosY;
    const bulbY = tmpPos.y + 7.28;
    const bulbZ = poleZ - localBulbX * sinY;

    const sprite = new THREE.Sprite(streetHaloMat);
    sprite.position.set(bulbX, bulbY, bulbZ);
    sprite.scale.set(6.2, 6.2, 1);
    streetHaloGroup.add(sprite);
  }

  // =========================================================================
  // 4. UPDATE LOOP: DYNAMIC LIGHTING + TEXEL-SNAPPED SUN SHADOW STABILIZER
  // =========================================================================
  let currentHaloFactor = 0.0;
  let currentStudGlow = 0.6;
  let elapsed = 0.0;

  // Scratch vectors (zero per-frame heap allocations)
  const _carPos = new THREE.Vector3();
  const _sunDir = new THREE.Vector3();
  const _lightRight = new THREE.Vector3();
  const _lightUp = new THREE.Vector3();
  const _snappedTarget = new THREE.Vector3();
  const _nearestIndices = new Array(DYNAMIC_TUNNEL_LIGHT_POOL).fill(-1);
  const _nearestDistSq = new Array(DYNAMIC_TUNNEL_LIGHT_POOL).fill(Infinity);

  function getStreetHaloTarget(presetIndex) {
    // 0: Sunset -> 0.45, 1: Daylight -> 0.0, 2: Night -> 1.0
    if (presetIndex === 0) return 0.45;
    if (presetIndex === 2) return 1.0;
    return 0.0;
  }

  function update(dt, carPos, sunLight, sunDir, presetIndex = 0, headlightsOn = false) {
    const safeDt = Math.min(Math.max(dt || 0.016, 0.0001), 0.1);
    elapsed += safeDt;
    const smooth = 1.0 - Math.exp(-safeDt * 4.5);

    readVec3(carPos, _carPos);

    // --- A. Streetlamp Light Halos (smooth fade across presets) ---
    const targetHalo = getStreetHaloTarget(presetIndex);
    currentHaloFactor += (targetHalo - currentHaloFactor) * smooth;
    streetHaloMat.opacity = currentHaloFactor * 0.78;
    streetHaloGroup.visible = currentHaloFactor > 0.004;

    // --- B. Outdoor Reflective Cat's-Eye Studs ---
    // Bright at night or when headlights illuminate them; subtle specular glint in daylight.
    const baseStudGlow = presetIndex === 2 ? 4.2 : (presetIndex === 0 ? 1.65 : 0.18);
    const headlightBoost = headlightsOn ? (presetIndex === 1 ? 1.2 : 2.1) : 0.0;
    const targetStudGlow = baseStudGlow + headlightBoost;
    currentStudGlow += (targetStudGlow - currentStudGlow) * smooth;

    outdoorAmberMat.emissiveIntensity = currentStudGlow;
    outdoorWhiteMat.emissiveIntensity = currentStudGlow * 0.92;

    // Tunnel studs & lamps stay bright 24/7 with subtle organic electrical hum
    const subtlePulse = 1.0 + Math.sin(elapsed * 18.0) * 0.015;
    lightStripMat.emissiveIntensity = 6.2 * subtlePulse;
    tunnelAmberMat.emissiveIntensity = headlightsOn ? 6.0 : 4.6;
    tunnelWhiteMat.emissiveIntensity = headlightsOn ? 5.6 : 4.2;

    // --- C. Pooled Dynamic Tunnel PointLights (nearest 4 lamps to car) ---
    for (let k = 0; k < DYNAMIC_TUNNEL_LIGHT_POOL; k++) {
      _nearestIndices[k] = -1;
      _nearestDistSq[k] = Infinity;
    }

    const maxActiveDistSq = 85 * 85;
    for (let i = 0; i < tunnelLampPositions.length; i++) {
      const lp = tunnelLampPositions[i];
      const dx = lp.x - _carPos.x;
      const dy = lp.y - _carPos.y;
      const dz = lp.z - _carPos.z;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq > maxActiveDistSq) continue;

      // Insert into small sorted nearest list
      for (let k = 0; k < DYNAMIC_TUNNEL_LIGHT_POOL; k++) {
        if (dSq < _nearestDistSq[k]) {
          for (let j = DYNAMIC_TUNNEL_LIGHT_POOL - 1; j > k; j--) {
            _nearestDistSq[j] = _nearestDistSq[j - 1];
            _nearestIndices[j] = _nearestIndices[j - 1];
          }
          _nearestDistSq[k] = dSq;
          _nearestIndices[k] = i;
          break;
        }
      }
    }

    for (let k = 0; k < DYNAMIC_TUNNEL_LIGHT_POOL; k++) {
      const pl = tunnelPointLights[k];
      const lampIdx = _nearestIndices[k];
      if (lampIdx >= 0) {
        const lp = tunnelLampPositions[lampIdx];
        const dist = Math.sqrt(_nearestDistSq[k]);
        const fade = Math.max(0, Math.min(1, 1.0 - (dist - 40) / 45));
        pl.position.copy(lp);
        pl.intensity = 58.0 * fade;
        pl.visible = fade > 0.01;
      } else {
        pl.intensity = 0;
        pl.visible = false;
      }
    }

    // --- D. Texel-Snapped Sun Shadow Stabilizer ---
    if (sunLight && sunLight.shadow && sunLight.shadow.camera) {
      readVec3(sunDir, _sunDir);
      if (_sunDir.lengthSq() < 1e-6) {
        _sunDir.set(-0.6, 0.5, -0.6);
      }
      _sunDir.normalize();

      const cam = sunLight.shadow.camera;
      const dShadow = Math.max(1, (cam.right - cam.left) * 0.5);
      const shadowMapSize = Math.max(1, sunLight.shadow.mapSize.width || 2048);
      const worldUnitsPerTexel = (2.0 * dShadow) / shadowMapSize;

      // Build orthonormal light-space basis aligned with DirectionalLight.lookAt
      const upRef = Math.abs(_sunDir.y) > 0.995 ? FALLBACK_UP : WORLD_UP;
      _lightRight.crossVectors(upRef, _sunDir).normalize();
      _lightUp.crossVectors(_sunDir, _lightRight).normalize();

      // Project car position into light space and snap X/Y to exact shadow-map texel grid
      const projRight = _carPos.dot(_lightRight);
      const projUp = _carPos.dot(_lightUp);
      const projForward = _carPos.dot(_sunDir);

      const snappedRight = Math.floor(projRight / worldUnitsPerTexel + 0.5) * worldUnitsPerTexel;
      const snappedUp = Math.floor(projUp / worldUnitsPerTexel + 0.5) * worldUnitsPerTexel;

      _snappedTarget
        .copy(_lightRight).multiplyScalar(snappedRight)
        .addScaledVector(_lightUp, snappedUp)
        .addScaledVector(_sunDir, projForward);

      // Keep car centered between shadow camera near and far planes
      const sunDistance = Math.max(60, (cam.near + cam.far) * 0.45);
      sunLight.target.position.copy(_snappedTarget);
      sunLight.position.copy(_snappedTarget).addScaledVector(_sunDir, sunDistance);
      sunLight.target.updateMatrixWorld();
      sunLight.updateMatrixWorld();
    }
  }

  function dispose() {
    scene.remove(rootGroup);
    for (let i = 0; i < disposables.length; i++) {
      if (disposables[i] && typeof disposables[i].dispose === 'function') {
        disposables[i].dispose();
      }
    }
  }

  return {
    update,
    group: rootGroup,
    dispose
  };
}
