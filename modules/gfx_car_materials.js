import * as THREE from 'three';

/**
 * Deterministic PRNG (Mulberry32) for repeatable procedural textures.
 */
function createSeededRandom(seed = 0x4580f3) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Procedurally generates a subtle 256x256 tileable metallic paint micro-flake
 * tangent-space normal map for realistic automotive clearcoat sparkle.
 *
 * @param {number} [repeat=18] - UV tiling factor across the car body.
 * @returns {THREE.CanvasTexture}
 */
export function createMetallicFlakeNormalMap(repeat = 18) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;

  const ctx = canvas.getContext('2d');
  const imgData = ctx.createImageData(size, size);
  const data = imgData.data;
  const rand = createSeededRandom(0x458f1a4e);

  // Neutral tangent-space normal base (0, 0, 1) -> RGB (128, 128, 255)
  const nxField = new Float32Array(size * size);
  const nyField = new Float32Array(size * size);

  // Fine micro-grain across every pixel
  for (let i = 0; i < size * size; i++) {
    const angle = rand() * Math.PI * 2;
    const mag = 0.08 + rand() * 0.22;
    nxField[i] = Math.cos(angle) * mag;
    nyField[i] = Math.sin(angle) * mag;
  }

  // Scatter slightly larger 2x2 aluminum/mica flakes with wrapped tile edges
  const flakeCount = 4200;
  for (let f = 0; f < flakeCount; f++) {
    const fx = Math.floor(rand() * size);
    const fy = Math.floor(rand() * size);
    const angle = rand() * Math.PI * 2;
    // Occasional sharper specular glint flakes mixed with softer orientation shifts
    const isGlint = rand() > 0.82;
    const tilt = isGlint ? 0.45 + rand() * 0.42 : 0.18 + rand() * 0.28;
    const dx = Math.cos(angle) * tilt;
    const dy = Math.sin(angle) * tilt;
    const w = rand() > 0.55 ? 2 : 1;
    const h = rand() > 0.55 ? 2 : 1;

    for (let oy = 0; oy < h; oy++) {
      const py = (fy + oy) & (size - 1);
      for (let ox = 0; ox < w; ox++) {
        const px = (fx + ox) & (size - 1);
        const idx = py * size + px;
        nxField[idx] = dx;
        nyField[idx] = dy;
      }
    }
  }

  // Normalize and pack tangent-space normals into RGBA
  for (let i = 0; i < size * size; i++) {
    const nx = nxField[i];
    const ny = nyField[i];
    const nzSq = Math.max(0.05, 1.0 - nx * nx - ny * ny);
    const nz = Math.sqrt(nzSq);
    const invLen = 1.0 / Math.hypot(nx, ny, nz);

    const o = i * 4;
    data[o] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
    data[o + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
    data[o + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
    data[o + 3] = 255;
  }

  ctx.putImageData(imgData, 0, 0);

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  texture.colorSpace = THREE.NoColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;

  return texture;
}

/**
 * Generates a subtle tileable 2x2 twill carbon-fiber weave texture for trim parts
 * that lack an embedded weave map.
 */
function createCarbonWeaveTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#14161a';
  ctx.fillRect(0, 0, size, size);

  const cell = 8;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const phase = ((x / cell) + (y / cell)) % 4;
      const bright = phase < 2;
      const grad = ctx.createLinearGradient(x, y, x + cell, y + cell);
      if (bright) {
        grad.addColorStop(0, '#2c313a');
        grad.addColorStop(0.5, '#1b1f26');
        grad.addColorStop(1, '#101318');
      } else {
        grad.addColorStop(0, '#101318');
        grad.addColorStop(0.5, '#222730');
        grad.addColorStop(1, '#14171c');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, cell, cell);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(24, 24);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a radial brushed & cross-drilled carbon-ceramic rotor texture.
 */
function createBrakeRotorTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const cx = size * 0.5;
  const cy = size * 0.5;

  // Base dark carbon-ceramic disc
  ctx.fillStyle = '#33363d';
  ctx.fillRect(0, 0, size, size);

  // Concentric wear rings
  for (let r = 34; r < 122; r += 2) {
    const shade = 44 + ((r * 7) % 18);
    ctx.strokeStyle = `rgb(${shade}, ${shade + 2}, ${shade + 6})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Center hat
  ctx.fillStyle = '#1b1d22';
  ctx.beginPath();
  ctx.arc(cx, cy, 46, 0, Math.PI * 2);
  ctx.fill();

  // Cross-drilled ventilation holes in curved Ferrari pattern
  ctx.fillStyle = '#0e1014';
  const spokes = 12;
  for (let s = 0; s < spokes; s++) {
    const baseAngle = (s / spokes) * Math.PI * 2;
    for (let h = 0; h < 4; h++) {
      const r = 60 + h * 15;
      const a = baseAngle + h * 0.095;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Enhances Ferrari car paint, glass, trim, interior, dynamic CubeCamera reflections,
 * and heat-reactive carbon-ceramic brake rotors.
 *
 * @param {THREE.Object3D} root - Player Ferrari model root or parent car group.
 * @param {THREE.WebGLRenderer} renderer - Active WebGLRenderer.
 * @param {THREE.Scene} scene - Active Three.js Scene.
 * @param {object} baseMaterials - `{ bodyPaintMat, glassMat, taillightMat, headlightLensMat }`.
 * @returns {{
 *   update: (dt: number, carWorldPos: THREE.Vector3, brakeIntensity?: number, speedKmh?: number, dynamicReflections?: boolean) => void,
 *   setPaintColor: (hex: number | string | THREE.Color) => void,
 *   brakeDiscMat: THREE.MeshStandardMaterial
 * }}
 */
export function enhanceFerrariMaterials(root, renderer, scene, baseMaterials = {}) {
  const { bodyPaintMat, glassMat, taillightMat, headlightLensMat } = baseMaterials;

  const flakeNormalMap = createMetallicFlakeNormalMap(18);
  const carbonWeaveTex = createCarbonWeaveTexture();
  const rotorTex = createBrakeRotorTexture();

  // Track materials that receive the real-time CubeCamera environment map
  const dynamicEnvMaterials = new Set();

  // 1. Enhance primary Ferrari body paint with clearcoat + metallic micro-flakes
  if (bodyPaintMat) {
    bodyPaintMat.normalMap = flakeNormalMap;
    if (!bodyPaintMat.normalScale) {
      bodyPaintMat.normalScale = new THREE.Vector2(0.04, 0.04);
    } else {
      bodyPaintMat.normalScale.set(0.04, 0.04);
    }
    if ('clearcoat' in bodyPaintMat) {
      bodyPaintMat.clearcoat = 1.0;
      bodyPaintMat.clearcoatRoughness = 0.04;
    }
    bodyPaintMat.envMapIntensity = 1.75;
    bodyPaintMat.needsUpdate = true;
    dynamicEnvMaterials.add(bodyPaintMat);
  }

  // Enhance windshield & cabin glass for crisp real-time reflections
  if (glassMat) {
    if ('clearcoat' in glassMat) {
      glassMat.clearcoat = 1.0;
      glassMat.clearcoatRoughness = 0.02;
    }
    glassMat.roughness = Math.min(glassMat.roughness ?? 0.04, 0.05);
    glassMat.envMapIntensity = 1.85;
    glassMat.needsUpdate = true;
    dynamicEnvMaterials.add(glassMat);
  }

  if (taillightMat) {
    taillightMat.roughness = 0.14;
    taillightMat.metalness = 0.2;
    taillightMat.envMapIntensity = 1.3;
    taillightMat.needsUpdate = true;
  }

  if (headlightLensMat) {
    headlightLensMat.roughness = 0.08;
    headlightLensMat.metalness = 0.15;
    headlightLensMat.envMapIntensity = 1.5;
    headlightLensMat.needsUpdate = true;
  }

  // 2. Shared glowing carbon-ceramic brake rotor material
  const brakeDiscMat = new THREE.MeshStandardMaterial({
    name: 'Carbon_Ceramic_Brake_Rotor',
    color: 0x3b3f47,
    map: rotorTex,
    metalness: 0.78,
    roughness: 0.36,
    emissive: new THREE.Color(0xff3800),
    emissiveIntensity: 0.0,
    envMapIntensity: 0.9
  });

  // 3. Traverse Ferrari root to enhance carbon fiber, chrome, leather/alcantara, and brake rotors
  const enhancedBrakeMeshes = [];
  const clonedMaterials = new Map();

  const getClonedMaterial = (mat, key, configure) => {
    const cacheKey = `${mat.uuid}_${key}`;
    if (clonedMaterials.has(cacheKey)) return clonedMaterials.get(cacheKey);
    const next = mat.clone();
    configure(next);
    next.needsUpdate = true;
    clonedMaterials.set(cacheKey, next);
    return next;
  };

  if (root && typeof root.traverse === 'function') {
    root.traverse((child) => {
      if (!child.isMesh || !child.material) return;

      // Skip already-bound base materials
      if (
        child.material === bodyPaintMat ||
        child.material === glassMat ||
        child.material === taillightMat ||
        child.material === headlightLensMat
      ) {
        return;
      }

      const meshName = (child.name || '').toLowerCase();
      const matName = (child.material.name || '').toLowerCase();
      const parentName = (child.parent?.name || '').toLowerCase();

      // Brake rotor meshes inside wheel hubs (distinct from brake calipers named 'brakes')
      const isWheelBrakeRotor =
        (meshName === 'brake' || /rotor|brake_disc|brakedisc/.test(meshName)) ||
        (parentName.startsWith('wheel_') && meshName.includes('brake'));

      if (isWheelBrakeRotor) {
        child.material = brakeDiscMat;
        enhancedBrakeMeshes.push(child);
        return;
      }

      // Brake calipers ('brakes') -> glossy painted Brembo-style finish
      if (meshName === 'brakes' || /caliper/.test(meshName) || /caliper/.test(matName)) {
        child.material = getClonedMaterial(child.material, 'caliper', (m) => {
          m.roughness = 0.24;
          m.metalness = 0.35;
          m.envMapIntensity = 1.4;
        });
        return;
      }

      // Carbon-fiber trim & diffuser/splitter/steering accents
      if (/carbon/.test(matName) || /carbon/.test(meshName)) {
        const carbonMat = new THREE.MeshPhysicalMaterial({
          name: child.material.name || 'Carbon_Fiber_Enhanced',
          color: 0x262a32,
          map: child.material.map || carbonWeaveTex,
          metalness: 0.32,
          roughness: 0.26,
          clearcoat: 0.92,
          clearcoatRoughness: 0.08,
          envMapIntensity: 1.45
        });
        child.material = carbonMat;
        dynamicEnvMaterials.add(carbonMat);
        return;
      }

      // Chrome exhaust tips, badges, and mirror-finish brightwork
      if (/chrome|exhaust/.test(matName) || /chrome|exhaust/.test(meshName)) {
        const chromeMat = getClonedMaterial(child.material, 'chrome', (m) => {
          m.color.setHex(0xeef2f7);
          m.metalness = 0.98;
          m.roughness = 0.06;
          m.envMapIntensity = 1.9;
        });
        child.material = chromeMat;
        dynamicEnvMaterials.add(chromeMat);
        return;
      }

      // Machined alloy rims & satin metal hardware
      if (/metal_gray|rim|alloy|steering_metal/.test(matName) || /rim_|nuts|steering_metal/.test(meshName)) {
        child.material = getClonedMaterial(child.material, 'alloy', (m) => {
          m.metalness = 0.88;
          m.roughness = 0.22;
          m.envMapIntensity = 1.5;
        });
        return;
      }

      // Interior leather
      if (/leather/.test(matName) || /leather/.test(meshName)) {
        child.material = getClonedMaterial(child.material, 'leather', (m) => {
          m.metalness = 0.04;
          m.roughness = 0.62;
          m.envMapIntensity = 0.55;
        });
        return;
      }

      // Interior alcantara, headliner, carpet, and dark cabin trim
      if (/alcantara|interior|carpet/.test(matName) || /alcantara|interior|carpet/.test(meshName)) {
        child.material = getClonedMaterial(child.material, 'alcantara', (m) => {
          m.metalness = 0.0;
          m.roughness = 0.88;
          m.envMapIntensity = 0.3;
        });
        return;
      }

      // Tires / rubber
      if (/tire|rubber/.test(matName) || /tire/.test(meshName)) {
        child.material = getClonedMaterial(child.material, 'tire', (m) => {
          m.metalness = 0.02;
          m.roughness = 0.84;
          m.envMapIntensity = 0.35;
        });
      }
    });
  }

  // Fallback: attach procedural carbon-ceramic rotor discs behind the 4 wheels
  // if the model did not already expose 4 wheel brake rotor meshes.
  if (root && enhancedBrakeMeshes.length < 4) {
    const rotorGeo = new THREE.CylinderGeometry(0.185, 0.185, 0.028, 28);
    rotorGeo.rotateZ(Math.PI / 2);

    const wheelNames = ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'];
    let attachedCount = 0;

    for (const wn of wheelNames) {
      const wheelObj = root.getObjectByName(wn);
      if (!wheelObj) continue;
      // Skip if this wheel already has an enhanced rotor
      const alreadyHas = enhancedBrakeMeshes.some(
        (m) => m === wheelObj || wheelObj.getObjectById(m.id)
      );
      if (alreadyHas) continue;

      const disc = new THREE.Mesh(rotorGeo, brakeDiscMat);
      disc.name = `${wn}_ceramic_rotor`;
      // Tuck slightly inboard of the wheel face
      const isLeft = wn.endsWith('l');
      disc.position.set(isLeft ? 0.045 : -0.045, 0, 0);
      wheelObj.add(disc);
      enhancedBrakeMeshes.push(disc);
      attachedCount++;
    }

    // Last-resort fallback if wheel nodes don't exist at all
    if (enhancedBrakeMeshes.length === 0 && attachedCount === 0) {
      const fallbackOffsets = [
        [-0.78, 0.34, 1.32],
        [0.78, 0.34, 1.32],
        [-0.80, 0.34, -1.33],
        [0.80, 0.34, -1.33]
      ];
      for (let i = 0; i < fallbackOffsets.length; i++) {
        const [x, y, z] = fallbackOffsets[i];
        const disc = new THREE.Mesh(rotorGeo, brakeDiscMat);
        disc.name = `ceramic_rotor_${i}`;
        disc.position.set(x, y, z);
        root.add(disc);
        enhancedBrakeMeshes.push(disc);
      }
    }
  }

  // 4. Lightweight real-time CubeCamera for dynamic reflections around the player car
  const useHalfFloat = !renderer || renderer.capabilities?.isWebGL2 !== false;
  const cubeRenderTarget = new THREE.WebGLCubeRenderTarget(128, {
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    type: useHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType
  });

  const cubeCamera = new THREE.CubeCamera(0.45, 550, cubeRenderTarget);
  if (scene && typeof scene.add === 'function') {
    scene.add(cubeCamera);
  }

  // Runtime state
  let frameCounter = 0;
  let envBound = false;
  let brakeHeat = 0; // 0.0 (cool) -> 1.0 (white-orange hot)
  const coolGlowColor = new THREE.Color(0xb81800);
  const midGlowColor = new THREE.Color(0xff4206);
  const peakGlowColor = new THREE.Color(0xff8420);
  const workingColor = new THREE.Color();

  function applyDynamicEnv(enabled) {
    if (enabled === envBound) return;
    envBound = enabled;
    const targetEnv = enabled ? cubeRenderTarget.texture : null;
    for (const mat of dynamicEnvMaterials) {
      mat.envMap = targetEnv;
      mat.needsUpdate = true;
    }
  }

  /**
   * Per-frame update for real-time CubeCamera reflections and glowing brake rotors.
   *
   * @param {number} dt - Frame delta time in seconds.
   * @param {THREE.Vector3} carWorldPos - Player car world position.
   * @param {number} [brakeIntensity=0] - Normalized brake input (0..1).
   * @param {number} [speedKmh=0] - Current vehicle speed in km/h.
   * @param {boolean} [dynamicReflections=true] - Toggle real-time CubeCamera capture.
   */
  function update(dt, carWorldPos, brakeIntensity = 0, speedKmh = 0, dynamicReflections = true) {
    const safeDt = Math.min(Math.max(dt || 0, 0), 0.1);
    const envActive = dynamicReflections !== false && Boolean(renderer && scene);

    // 4a. Real-time reflections (every 3rd frame) with clean fallback to scene.environment
    if (envActive) {
      applyDynamicEnv(true);
      if (frameCounter % 3 === 0 && carWorldPos) {
        cubeCamera.position.set(
          carWorldPos.x,
          carWorldPos.y + 0.95,
          carWorldPos.z
        );

        const prevVisible = root ? root.visible : true;
        if (root) root.visible = false;
        try {
          cubeCamera.update(renderer, scene);
        } finally {
          if (root) root.visible = prevVisible;
        }
      }
      frameCounter++;
    } else {
      applyDynamicEnv(false);
    }

    // 4b. Carbon-ceramic brake rotor thermal simulation
    const clampedBrake = Math.min(Math.max(brakeIntensity || 0, 0), 1);
    const absSpeed = Math.abs(speedKmh || 0);
    // Kinetic energy dissipation scales with speed; negligible heating below ~18 km/h
    const speedFactor = THREE.MathUtils.clamp((absSpeed - 18) / 170, 0, 1.35);
    const heatGain = clampedBrake * speedFactor * 1.45 * safeDt;
    // Convective airflow + radiative cooling
    const airFlowCool = 0.24 + THREE.MathUtils.clamp(absSpeed / 260, 0, 1) * 0.36;
    const coolLoss = (airFlowCool * (0.25 + brakeHeat * 0.95)) * safeDt;

    brakeHeat = THREE.MathUtils.clamp(brakeHeat + heatGain - coolLoss, 0, 1);

    // Non-linear blackbody glow curve: subtle threshold before glowing bright orange-red
    const glowCurve = Math.pow(brakeHeat, 1.55);
    if (brakeHeat < 0.55) {
      workingColor.copy(coolGlowColor).lerp(midGlowColor, brakeHeat / 0.55);
    } else {
      workingColor.copy(midGlowColor).lerp(peakGlowColor, (brakeHeat - 0.55) / 0.45);
    }

    brakeDiscMat.emissive.copy(workingColor);
    brakeDiscMat.emissiveIntensity = glowCurve * 3.4;
  }

  /**
   * Updates the player Ferrari's metallic body paint color.
   *
   * @param {number | string | THREE.Color} hex
   */
  function setPaintColor(hex) {
    if (!bodyPaintMat || hex === undefined || hex === null) return;
    if (hex && hex.isColor) {
      bodyPaintMat.color.copy(hex);
    } else if (typeof hex === 'number') {
      bodyPaintMat.color.setHex(hex);
    } else {
      bodyPaintMat.color.set(hex);
    }
    bodyPaintMat.needsUpdate = true;
  }

  return {
    update,
    setPaintColor,
    brakeDiscMat
  };
}
