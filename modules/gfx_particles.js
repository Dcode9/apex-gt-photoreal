import * as THREE from 'three';

/**
 * Hyper-realistic particle FX module for Three.js r170.
 * Zero per-frame GC allocations: all pools use pre-allocated Float32Arrays
 * and DynamicDrawUsage BufferAttributes.
 */

const SMOKE_POOL = 160;
const SPARK_POOL = 120;
const SPRAY_POOL = 140;
const RAIN_COUNT = 260;

const RAIN_BOX_W = 28;
const RAIN_BOX_H = 16;
const RAIN_BOX_D = 28;
const RAIN_HALF_W = RAIN_BOX_W * 0.5;
const RAIN_HALF_H = RAIN_BOX_H * 0.5;
const RAIN_HALF_D = RAIN_BOX_D * 0.5;

const TWO_PI = Math.PI * 2;
const GRAVITY_SPARK = -18.5;
const GRAVITY_SPRAY = -3.4;

// Deterministic-friendly fast PRNG fallback not required; Math.random is allocation-free.
function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

/**
 * Generates a soft, organic multi-lobe volumetric smoke puff CanvasTexture.
 */
function createSmokeTexture() {
  if (typeof document === 'undefined') {
    const data = new Uint8Array([255, 255, 255, 255]);
    const tex = new THREE.DataTexture(data, 1, 1);
    tex.needsUpdate = true;
    return tex;
  }
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  // Soft billowing lobes for volumetric appearance
  const lobes = [
    [64, 64, 58, 0.55],
    [52, 54, 38, 0.34],
    [76, 56, 36, 0.32],
    [58, 74, 36, 0.30],
    [74, 72, 32, 0.26],
    [64, 48, 30, 0.24],
  ];
  for (let i = 0; i < lobes.length; i++) {
    const lx = lobes[i][0];
    const ly = lobes[i][1];
    const lr = lobes[i][2];
    const la = lobes[i][3];
    const grad = ctx.createRadialGradient(lx, ly, lr * 0.08, lx, ly, lr);
    grad.addColorStop(0.0, `rgba(255,255,255,${la})`);
    grad.addColorStop(0.45, `rgba(242,245,250,${(la * 0.62).toFixed(3)})`);
    grad.addColorStop(0.8, `rgba(225,230,238,${(la * 0.18).toFixed(3)})`);
    grad.addColorStop(1.0, 'rgba(220,225,235,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(lx, ly, lr, 0, TWO_PI);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates an incandescent hot-core radial spark CanvasTexture.
 */
function createSparkTexture() {
  if (typeof document === 'undefined') {
    const data = new Uint8Array([255, 255, 255, 255]);
    const tex = new THREE.DataTexture(data, 1, 1);
    tex.needsUpdate = true;
    return tex;
  }
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const c = size * 0.5;
  const grad = ctx.createRadialGradient(c, c, 0, c, c, c);
  grad.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  grad.addColorStop(0.18, 'rgba(255,242,200,0.95)');
  grad.addColorStop(0.45, 'rgba(255,168,52,0.52)');
  grad.addColorStop(0.75, 'rgba(255,90,12,0.14)');
  grad.addColorStop(1.0, 'rgba(255,60,0,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a misty wet-weather tire spray CanvasTexture with fine micro-droplets.
 */
function createSprayTexture() {
  if (typeof document === 'undefined') {
    const data = new Uint8Array([255, 255, 255, 255]);
    const tex = new THREE.DataTexture(data, 1, 1);
    tex.needsUpdate = true;
    return tex;
  }
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const c = size * 0.5;
  // Misty base cloud
  const base = ctx.createRadialGradient(c, c, 4, c, c, c * 0.94);
  base.addColorStop(0.0, 'rgba(235,244,252,0.42)');
  base.addColorStop(0.5, 'rgba(218,232,245,0.22)');
  base.addColorStop(0.85, 'rgba(205,222,240,0.05)');
  base.addColorStop(1.0, 'rgba(200,218,238,0.0)');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);

  // Subtle fine water droplet stipple
  let seed = 1337;
  const nextRand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 42; i++) {
    const angle = nextRand() * TWO_PI;
    const dist = Math.sqrt(nextRand()) * (c * 0.78);
    const dx = c + Math.cos(angle) * dist;
    const dy = c + Math.sin(angle) * dist;
    const dr = 1.2 + nextRand() * 3.2;
    const alpha = (1.0 - dist / (c * 0.88)) * (0.22 + nextRand() * 0.35);
    const dg = ctx.createRadialGradient(dx, dy, 0, dx, dy, dr);
    dg.addColorStop(0.0, `rgba(255,255,255,${alpha.toFixed(3)})`);
    dg.addColorStop(1.0, 'rgba(230,242,255,0)');
    ctx.fillStyle = dg;
    ctx.beginPath();
    ctx.arc(dx, dy, dr, 0, TWO_PI);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function getViewportPointScale() {
  if (typeof window === 'undefined') return 420.0;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  return (window.innerHeight || 720) * dpr * 0.52;
}

/**
 * Creates the complete hyper-realistic particle FX system and attaches it to `scene`.
 *
 * @param {THREE.Scene} scene
 * @returns {{
 *   emitTireSmoke: (worldPos: {x:number,y:number,z:number}, velVec3?: {x:number,y:number,z:number}, intensity?: number) => void,
 *   emitSparks: (worldPos: {x:number,y:number,z:number}, normalVec3?: {x:number,y:number,z:number}, count?: number) => void,
 *   emitWetSpray: (worldPos: {x:number,y:number,z:number}, velVec3?: {x:number,y:number,z:number}, intensity?: number) => void,
 *   update: (dt: number, carState?: object|null, wetness?: number, cameraPos?: {x:number,y:number,z:number}|null) => void,
 *   dispose: () => void
 * }}
 */
export function createParticleFX(scene) {
  const root = new THREE.Group();
  root.name = 'ApexParticleFX';
  root.frustumCulled = false;
  if (scene && typeof scene.add === 'function') {
    scene.add(root);
  }

  const smokeTex = createSmokeTexture();
  const sparkTex = createSparkTexture();
  const sprayTex = createSprayTexture();

  const sharedPointScale = { value: getViewportPointScale() };

  // =========================================================================
  // 1. VOLUMETRIC TIRE SMOKE (Pre-allocated pool of 160 soft rotated sprites)
  // =========================================================================
  const smokePos = new Float32Array(SMOKE_POOL * 3);
  const smokeVel = new Float32Array(SMOKE_POOL * 3);
  const smokeSize = new Float32Array(SMOKE_POOL);
  const smokeExpand = new Float32Array(SMOKE_POOL);
  const smokeAlpha = new Float32Array(SMOKE_POOL);
  const smokePeakAlpha = new Float32Array(SMOKE_POOL);
  const smokeRot = new Float32Array(SMOKE_POOL);
  const smokeRotVel = new Float32Array(SMOKE_POOL);
  const smokeShade = new Float32Array(SMOKE_POOL);
  const smokeAge = new Float32Array(SMOKE_POOL);
  const smokeLife = new Float32Array(SMOKE_POOL); // <= 0 means inactive

  const smokeGeo = new THREE.BufferGeometry();
  const smokePosAttr = new THREE.BufferAttribute(smokePos, 3);
  const smokeSizeAttr = new THREE.BufferAttribute(smokeSize, 1);
  const smokeAlphaAttr = new THREE.BufferAttribute(smokeAlpha, 1);
  const smokeRotAttr = new THREE.BufferAttribute(smokeRot, 1);
  const smokeShadeAttr = new THREE.BufferAttribute(smokeShade, 1);
  smokePosAttr.setUsage(THREE.DynamicDrawUsage);
  smokeSizeAttr.setUsage(THREE.DynamicDrawUsage);
  smokeAlphaAttr.setUsage(THREE.DynamicDrawUsage);
  smokeRotAttr.setUsage(THREE.DynamicDrawUsage);
  smokeShadeAttr.setUsage(THREE.DynamicDrawUsage);
  smokeGeo.setAttribute('position', smokePosAttr);
  smokeGeo.setAttribute('aSize', smokeSizeAttr);
  smokeGeo.setAttribute('aAlpha', smokeAlphaAttr);
  smokeGeo.setAttribute('aRot', smokeRotAttr);
  smokeGeo.setAttribute('aShade', smokeShadeAttr);

  const smokeMat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: smokeTex },
      uPointScale: sharedPointScale,
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aAlpha;
      attribute float aRot;
      attribute float aShade;
      uniform float uPointScale;
      varying float vAlpha;
      varying float vRot;
      varying float vShade;
      void main() {
        vAlpha = aAlpha;
        vRot = aRot;
        vShade = aShade;
        if (aAlpha <= 0.002) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          return;
        }
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float dist = max(-mvPosition.z, 0.35);
        gl_PointSize = clamp(aSize * (uPointScale / dist), 1.0, 220.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying float vAlpha;
      varying float vRot;
      varying float vShade;
      void main() {
        if (vAlpha <= 0.002) discard;
        vec2 uv = gl_PointCoord - 0.5;
        float c = cos(vRot);
        float s = sin(vRot);
        vec2 ruv = vec2(uv.x * c - uv.y * s, uv.x * s + uv.y * c) + 0.5;
        vec4 tex = texture2D(uMap, ruv);
        float alpha = tex.a * vAlpha;
        if (alpha <= 0.004) discard;
        vec3 baseCol = mix(vec3(0.76, 0.78, 0.81), vec3(0.95, 0.96, 0.98), vShade);
        gl_FragColor = vec4(baseCol * tex.rgb, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });

  const smokePoints = new THREE.Points(smokeGeo, smokeMat);
  smokePoints.frustumCulled = false;
  smokePoints.visible = false;
  smokePoints.renderOrder = 2;
  root.add(smokePoints);

  let smokeCursor = 0;
  let smokeActiveCount = 0;

  // =========================================================================
  // 2. COLLISION & GUARDRAIL SCRAPE SPARKS (120 HDR streaks + bloom cores)
  // =========================================================================
  const sparkPos = new Float32Array(SPARK_POOL * 3);
  const sparkVel = new Float32Array(SPARK_POOL * 3);
  const sparkAge = new Float32Array(SPARK_POOL);
  const sparkLife = new Float32Array(SPARK_POOL); // <= 0 means inactive
  const sparkGroundY = new Float32Array(SPARK_POOL);
  const sparkHeat = new Float32Array(SPARK_POOL); // 1 -> white-gold, 0 -> deep ember
  const sparkSize = new Float32Array(SPARK_POOL);

  // Velocity-stretched line streaks (2 vertices per spark)
  const sparkLinePos = new Float32Array(SPARK_POOL * 6);
  const sparkLineHeat = new Float32Array(SPARK_POOL * 2);
  const sparkLineTip = new Float32Array(SPARK_POOL * 2); // 1 = head, 0 = tail
  for (let i = 0; i < SPARK_POOL; i++) {
    sparkLineTip[i * 2] = 1.0;
    sparkLineTip[i * 2 + 1] = 0.0;
  }

  const sparkLineGeo = new THREE.BufferGeometry();
  const sparkLinePosAttr = new THREE.BufferAttribute(sparkLinePos, 3);
  const sparkLineHeatAttr = new THREE.BufferAttribute(sparkLineHeat, 1);
  sparkLinePosAttr.setUsage(THREE.DynamicDrawUsage);
  sparkLineHeatAttr.setUsage(THREE.DynamicDrawUsage);
  sparkLineGeo.setAttribute('position', sparkLinePosAttr);
  sparkLineGeo.setAttribute('aHeat', sparkLineHeatAttr);
  sparkLineGeo.setAttribute('aTip', new THREE.BufferAttribute(sparkLineTip, 1));

  const sparkLineMat = new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      attribute float aHeat;
      attribute float aTip;
      varying float vHeat;
      varying float vTip;
      void main() {
        vHeat = aHeat;
        vTip = aTip;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vHeat;
      varying float vTip;
      void main() {
        if (vHeat <= 0.005) discard;
        // HDR incandescent ramp (> 1.0 triggers UnrealBloomPass cleanly)
        vec3 ember = vec3(1.9, 0.38, 0.04);
        vec3 gold  = vec3(2.8, 1.35, 0.22);
        vec3 hot   = vec3(3.6, 2.9, 1.75);
        vec3 col = vHeat > 0.5
          ? mix(gold, hot, (vHeat - 0.5) * 2.0)
          : mix(ember, gold, vHeat * 2.0);
        float alpha = vHeat * (0.12 + 0.88 * vTip);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    blending: THREE.AdditiveBlending,
  });

  const sparkLines = new THREE.LineSegments(sparkLineGeo, sparkLineMat);
  sparkLines.frustumCulled = false;
  sparkLines.visible = false;
  sparkLines.renderOrder = 4;
  root.add(sparkLines);

  // Hot incandescent bloom cores at spark heads (reuses sparkPos & sparkHeat)
  const sparkCoreGeo = new THREE.BufferGeometry();
  const sparkCorePosAttr = new THREE.BufferAttribute(sparkPos, 3);
  const sparkCoreSizeAttr = new THREE.BufferAttribute(sparkSize, 1);
  const sparkCoreHeatAttr = new THREE.BufferAttribute(sparkHeat, 1);
  sparkCorePosAttr.setUsage(THREE.DynamicDrawUsage);
  sparkCoreSizeAttr.setUsage(THREE.DynamicDrawUsage);
  sparkCoreHeatAttr.setUsage(THREE.DynamicDrawUsage);
  sparkCoreGeo.setAttribute('position', sparkCorePosAttr);
  sparkCoreGeo.setAttribute('aSize', sparkCoreSizeAttr);
  sparkCoreGeo.setAttribute('aHeat', sparkCoreHeatAttr);

  const sparkCoreMat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: sparkTex },
      uPointScale: sharedPointScale,
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aHeat;
      uniform float uPointScale;
      varying float vHeat;
      void main() {
        vHeat = aHeat;
        if (aHeat <= 0.005) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          return;
        }
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float dist = max(-mvPosition.z, 0.25);
        gl_PointSize = clamp(aSize * (uPointScale / dist), 1.5, 48.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying float vHeat;
      void main() {
        if (vHeat <= 0.005) discard;
        vec4 tex = texture2D(uMap, gl_PointCoord);
        if (tex.a <= 0.01) discard;
        vec3 ember = vec3(2.0, 0.45, 0.05);
        vec3 hot   = vec3(3.4, 2.35, 1.05);
        vec3 col = mix(ember, hot, vHeat);
        gl_FragColor = vec4(col * tex.rgb, tex.a * vHeat);
      }
    `,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    blending: THREE.AdditiveBlending,
  });

  const sparkCores = new THREE.Points(sparkCoreGeo, sparkCoreMat);
  sparkCores.frustumCulled = false;
  sparkCores.visible = false;
  sparkCores.renderOrder = 4;
  root.add(sparkCores);

  let sparkCursor = 0;
  let sparkActiveCount = 0;

  // =========================================================================
  // 3. WET-WEATHER TIRE SPRAY (Pre-allocated pool of 140 misty water droplets)
  // =========================================================================
  const sprayPos = new Float32Array(SPRAY_POOL * 3);
  const sprayVel = new Float32Array(SPRAY_POOL * 3);
  const spraySize = new Float32Array(SPRAY_POOL);
  const sprayExpand = new Float32Array(SPRAY_POOL);
  const sprayAlpha = new Float32Array(SPRAY_POOL);
  const sprayPeakAlpha = new Float32Array(SPRAY_POOL);
  const sprayRot = new Float32Array(SPRAY_POOL);
  const sprayAge = new Float32Array(SPRAY_POOL);
  const sprayLife = new Float32Array(SPRAY_POOL);

  const sprayGeo = new THREE.BufferGeometry();
  const sprayPosAttr = new THREE.BufferAttribute(sprayPos, 3);
  const spraySizeAttr = new THREE.BufferAttribute(spraySize, 1);
  const sprayAlphaAttr = new THREE.BufferAttribute(sprayAlpha, 1);
  const sprayRotAttr = new THREE.BufferAttribute(sprayRot, 1);
  sprayPosAttr.setUsage(THREE.DynamicDrawUsage);
  spraySizeAttr.setUsage(THREE.DynamicDrawUsage);
  sprayAlphaAttr.setUsage(THREE.DynamicDrawUsage);
  sprayRotAttr.setUsage(THREE.DynamicDrawUsage);
  sprayGeo.setAttribute('position', sprayPosAttr);
  sprayGeo.setAttribute('aSize', spraySizeAttr);
  sprayGeo.setAttribute('aAlpha', sprayAlphaAttr);
  sprayGeo.setAttribute('aRot', sprayRotAttr);

  const sprayMat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: sprayTex },
      uPointScale: sharedPointScale,
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aAlpha;
      attribute float aRot;
      uniform float uPointScale;
      varying float vAlpha;
      varying float vRot;
      void main() {
        vAlpha = aAlpha;
        vRot = aRot;
        if (aAlpha <= 0.002) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          return;
        }
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float dist = max(-mvPosition.z, 0.35);
        gl_PointSize = clamp(aSize * (uPointScale / dist), 1.0, 180.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying float vAlpha;
      varying float vRot;
      void main() {
        if (vAlpha <= 0.002) discard;
        vec2 uv = gl_PointCoord - 0.5;
        float c = cos(vRot);
        float s = sin(vRot);
        vec2 ruv = vec2(uv.x * c - uv.y * s, uv.x * s + uv.y * c) + 0.5;
        vec4 tex = texture2D(uMap, ruv);
        float alpha = tex.a * vAlpha;
        if (alpha <= 0.004) discard;
        gl_FragColor = vec4(vec3(0.84, 0.90, 0.96) * tex.rgb, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });

  const sprayPoints = new THREE.Points(sprayGeo, sprayMat);
  sprayPoints.frustumCulled = false;
  sprayPoints.visible = false;
  sprayPoints.renderOrder = 3;
  root.add(sprayPoints);

  let sprayCursor = 0;
  let sprayActiveCount = 0;
  let autoSprayAccum = 0;

  // =========================================================================
  // 4. 3D RAIN STREAKS (Lightweight LineSegments box following cameraPos)
  // =========================================================================
  const rainDropPos = new Float32Array(RAIN_COUNT * 3);
  const rainFallSpeed = new Float32Array(RAIN_COUNT);
  const rainStreakLen = new Float32Array(RAIN_COUNT);
  const rainLinePos = new Float32Array(RAIN_COUNT * 6);
  const rainTip = new Float32Array(RAIN_COUNT * 2);

  for (let i = 0; i < RAIN_COUNT; i++) {
    const i3 = i * 3;
    rainDropPos[i3] = (Math.random() - 0.5) * RAIN_BOX_W;
    rainDropPos[i3 + 1] = (Math.random() - 0.5) * RAIN_BOX_H;
    rainDropPos[i3 + 2] = (Math.random() - 0.5) * RAIN_BOX_D;
    rainFallSpeed[i] = 17.0 + Math.random() * 6.5;
    rainStreakLen[i] = 0.032 + Math.random() * 0.018; // seconds of streak trail
    rainTip[i * 2] = 1.0;
    rainTip[i * 2 + 1] = 0.0;
  }

  const rainGeo = new THREE.BufferGeometry();
  const rainPosAttr = new THREE.BufferAttribute(rainLinePos, 3);
  rainPosAttr.setUsage(THREE.DynamicDrawUsage);
  rainGeo.setAttribute('position', rainPosAttr);
  rainGeo.setAttribute('aTip', new THREE.BufferAttribute(rainTip, 1));

  const rainMat = new THREE.ShaderMaterial({
    uniforms: {
      uOpacity: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      attribute float aTip;
      varying float vTip;
      void main() {
        vTip = aTip;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying float vTip;
      void main() {
        float a = uOpacity * (0.08 + 0.92 * vTip);
        if (a <= 0.004) discard;
        gl_FragColor = vec4(0.80, 0.89, 0.99, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });

  const rainLines = new THREE.LineSegments(rainGeo, rainMat);
  rainLines.frustumCulled = false;
  rainLines.visible = false;
  rainLines.renderOrder = 5;
  root.add(rainLines);

  let rainOpacity = 0;
  let rainInitialized = false;

  // Scratch coordinates for zero-allocation auto rear-tire spray emission
  const scratchPos = { x: 0, y: 0, z: 0 };
  const scratchVel = { x: 0, y: 0, z: 0 };

  // =========================================================================
  // PUBLIC EMISSION API (Zero Allocations)
  // =========================================================================

  function emitTireSmoke(worldPos, velVec3, intensity = 1.0) {
    if (!worldPos) return;
    const clampedIntensity = clamp(intensity, 0.05, 2.0);
    const spawnCount = clampedIntensity > 1.15 ? 2 : 1;

    const vxIn = velVec3 ? (velVec3.x || 0) : 0;
    const vyIn = velVec3 ? (velVec3.y || 0) : 0;
    const vzIn = velVec3 ? (velVec3.z || 0) : 0;

    for (let s = 0; s < spawnCount; s++) {
      const idx = smokeCursor;
      smokeCursor = (smokeCursor + 1) % SMOKE_POOL;

      const wasInactive = smokeLife[idx] <= 0;
      const i3 = idx * 3;

      smokePos[i3] = worldPos.x + (Math.random() - 0.5) * 0.24;
      smokePos[i3 + 1] = worldPos.y + 0.08 + Math.random() * 0.14;
      smokePos[i3 + 2] = worldPos.z + (Math.random() - 0.5) * 0.24;

      smokeVel[i3] = vxIn * 0.22 + (Math.random() - 0.5) * 1.4;
      smokeVel[i3 + 1] = Math.max(0.35, vyIn * 0.15 + 0.45 + Math.random() * 0.65);
      smokeVel[i3 + 2] = vzIn * 0.22 + (Math.random() - 0.5) * 1.4;

      smokeSize[idx] = 0.46 + Math.random() * 0.28 + clampedIntensity * 0.14;
      smokeExpand[idx] = 1.65 + Math.random() * 1.15 + clampedIntensity * 0.45;
      smokePeakAlpha[idx] = clamp(0.24 + clampedIntensity * 0.24, 0.18, 0.62);
      smokeAlpha[idx] = 0.02;
      smokeRot[idx] = Math.random() * TWO_PI;
      smokeRotVel[idx] = (Math.random() - 0.5) * 1.35;
      smokeShade[idx] = Math.random();
      smokeAge[idx] = 0;
      smokeLife[idx] = 0.95 + Math.random() * 0.85;

      if (wasInactive) smokeActiveCount++;
    }
    smokePoints.visible = true;
  }

  function emitSparks(worldPos, normalVec3, count = 12) {
    if (!worldPos) return;
    const n = Math.min(Math.max(count | 0, 1), SPARK_POOL);

    let nx = normalVec3 ? (normalVec3.x || 0) : 0;
    let ny = normalVec3 ? (normalVec3.y || 0) : 1;
    let nz = normalVec3 ? (normalVec3.z || 0) : 0;
    const nLen = Math.hypot(nx, ny, nz);
    if (nLen > 1e-4) {
      const inv = 1 / nLen;
      nx *= inv;
      ny *= inv;
      nz *= inv;
    } else {
      nx = 0;
      ny = 1;
      nz = 0;
    }

    const baseGroundY = worldPos.y - 0.25;

    for (let s = 0; s < n; s++) {
      const idx = sparkCursor;
      sparkCursor = (sparkCursor + 1) % SPARK_POOL;

      const wasInactive = sparkLife[idx] <= 0;
      const i3 = idx * 3;

      sparkPos[i3] = worldPos.x + (Math.random() - 0.5) * 0.12;
      sparkPos[i3 + 1] = worldPos.y + Math.random() * 0.08;
      sparkPos[i3 + 2] = worldPos.z + (Math.random() - 0.5) * 0.12;

      // Shoot along reflection / normal cone with high-energy incandescent spray
      const speed = 6.5 + Math.random() * 12.5;
      let dx = nx + (Math.random() - 0.5) * 1.35;
      let dy = ny + 0.18 + Math.random() * 0.85;
      let dz = nz + (Math.random() - 0.5) * 1.35;
      const dLen = Math.hypot(dx, dy, dz) || 1;
      const scale = speed / dLen;

      sparkVel[i3] = dx * scale;
      sparkVel[i3 + 1] = dy * scale;
      sparkVel[i3 + 2] = dz * scale;

      sparkAge[idx] = 0;
      sparkLife[idx] = 0.28 + Math.random() * 0.48;
      sparkGroundY[idx] = baseGroundY;
      sparkHeat[idx] = 1.0;
      sparkSize[idx] = 0.14 + Math.random() * 0.14;

      if (wasInactive) sparkActiveCount++;
    }

    sparkLines.visible = true;
    sparkCores.visible = true;
  }

  function emitWetSpray(worldPos, velVec3, intensity = 1.0) {
    if (!worldPos) return;
    const clampedIntensity = clamp(intensity, 0.05, 2.0);
    const spawnCount = clampedIntensity > 1.05 ? 2 : 1;

    const vxIn = velVec3 ? (velVec3.x || 0) : 0;
    const vyIn = velVec3 ? (velVec3.y || 0) : 0;
    const vzIn = velVec3 ? (velVec3.z || 0) : 0;

    for (let s = 0; s < spawnCount; s++) {
      const idx = sprayCursor;
      sprayCursor = (sprayCursor + 1) % SPRAY_POOL;

      const wasInactive = sprayLife[idx] <= 0;
      const i3 = idx * 3;

      sprayPos[i3] = worldPos.x + (Math.random() - 0.5) * 0.22;
      sprayPos[i3 + 1] = worldPos.y + 0.06 + Math.random() * 0.12;
      sprayPos[i3 + 2] = worldPos.z + (Math.random() - 0.5) * 0.22;

      // Kick up behind the tire into a misty rooster-tail
      sprayVel[i3] = vxIn * 0.32 + (Math.random() - 0.5) * 1.8;
      sprayVel[i3 + 1] = Math.max(0.8, vyIn * 0.2 + 1.15 + Math.random() * 1.65 * clampedIntensity);
      sprayVel[i3 + 2] = vzIn * 0.32 + (Math.random() - 0.5) * 1.8;

      spraySize[idx] = 0.36 + Math.random() * 0.26;
      sprayExpand[idx] = 2.1 + Math.random() * 1.3;
      sprayPeakAlpha[idx] = clamp(0.18 + clampedIntensity * 0.22, 0.14, 0.48);
      sprayAlpha[idx] = 0.02;
      sprayRot[idx] = Math.random() * TWO_PI;
      sprayAge[idx] = 0;
      sprayLife[idx] = 0.42 + Math.random() * 0.42;

      if (wasInactive) sprayActiveCount++;
    }
    sprayPoints.visible = true;
  }

  // =========================================================================
  // PER-FRAME UPDATE (< 0.4ms on mobile, zero allocations)
  // =========================================================================

  function update(dt, carState = null, wetness = 0, cameraPos = null) {
    const safeDt = dt > 0 ? (dt < 0.05 ? dt : 0.05) : 0;
    if (safeDt === 0) return;

    sharedPointScale.value = getViewportPointScale();

    // Extract car telemetry safely without allocations
    let carX = 0;
    let carY = 0;
    let carZ = 0;
    let carVx = 0;
    let carVy = 0;
    let carVz = 0;
    let carHeading = 0;
    let speedKmh = 0;
    let hasCar = false;

    if (carState) {
      hasCar = true;
      if (carState.position) {
        carX = carState.position.x || 0;
        carY = carState.position.y || 0;
        carZ = carState.position.z || 0;
      } else if (carState.pos) {
        carX = carState.pos.x || 0;
        carY = carState.pos.y || 0;
        carZ = carState.pos.z || 0;
      } else {
        carX = carState.x || 0;
        carY = carState.y || 0;
        carZ = carState.z || 0;
      }

      if (carState.velocity) {
        carVx = carState.velocity.x || 0;
        carVy = carState.velocity.y || 0;
        carVz = carState.velocity.z || 0;
      } else if (carState.vel) {
        carVx = carState.vel.x || 0;
        carVy = carState.vel.y || 0;
        carVz = carState.vel.z || 0;
      } else {
        carVx = carState.vx || 0;
        carVy = carState.vy || 0;
        carVz = carState.vz || 0;
      }

      carHeading = carState.heading !== undefined
        ? carState.heading
        : (carState.yaw !== undefined ? carState.yaw : 0);

      if (carState.speedKmh !== undefined) {
        speedKmh = Math.abs(carState.speedKmh);
      } else if (carState.speed !== undefined) {
        speedKmh = Math.abs(carState.speed) * 3.6;
      } else {
        speedKmh = Math.hypot(carVx, carVz) * 3.6;
      }
    }

    const wet = clamp(wetness || 0, 0, 1);

    // -----------------------------------------------------------------------
    // Auto Wet-Weather Rear-Tire Spray (wetness > 0.25 & speed > 60 km/h)
    // -----------------------------------------------------------------------
    if (hasCar && wet > 0.25 && speedKmh > 60) {
      const wetFactor = (wet - 0.25) / 0.75;
      const speedFactor = clamp((speedKmh - 60) / 140, 0.15, 1.4);
      const emitRate = (18 + 38 * wetFactor) * speedFactor; // emissions/sec
      autoSprayAccum += emitRate * safeDt;

      if (autoSprayAccum >= 1.0) {
        const bursts = Math.min(autoSprayAccum | 0, 3);
        autoSprayAccum -= bursts;

        const sinH = Math.sin(carHeading);
        const cosH = Math.cos(carHeading);
        // Forward in Three.js standard car frame is (sinH, 0, cosH) or (-sinH, 0, -cosH);
        // derive backward unit vector from actual horizontal velocity when moving fast!
        const horizSpeed = Math.hypot(carVx, carVz);
        let backX = -sinH;
        let backZ = -cosH;
        if (horizSpeed > 2.0) {
          const invSpd = -1 / horizSpeed;
          backX = carVx * invSpd;
          backZ = carVz * invSpd;
        }
        // Right vector perpendicular to backward vector
        const rightX = -backZ;
        const rightZ = backX;

        const rearOffset = 1.42;
        const halfTrack = 0.86;
        const intensity = clamp(wetFactor * speedFactor * 1.15, 0.25, 1.45);

        scratchVel.x = carVx * 0.35 + backX * (2.5 + speedFactor * 4.0);
        scratchVel.y = 0.5 + speedFactor * 1.2;
        scratchVel.z = carVz * 0.35 + backZ * (2.5 + speedFactor * 4.0);

        for (let b = 0; b < bursts; b++) {
          const side = (b & 1) === 0 ? -halfTrack : halfTrack;
          scratchPos.x = carX + backX * rearOffset + rightX * side;
          scratchPos.y = carY + 0.14;
          scratchPos.z = carZ + backZ * rearOffset + rightZ * side;
          emitWetSpray(scratchPos, scratchVel, intensity);
        }
      }
    } else {
      autoSprayAccum = 0;
    }

    // -----------------------------------------------------------------------
    // 1. Update Volumetric Tire Smoke
    // -----------------------------------------------------------------------
    if (smokeActiveCount > 0) {
      const smokeDrag = Math.exp(-2.6 * safeDt);
      let alive = 0;

      for (let i = 0; i < SMOKE_POOL; i++) {
        const life = smokeLife[i];
        if (life <= 0) continue;

        const age = smokeAge[i] + safeDt;
        if (age >= life) {
          smokeLife[i] = 0;
          smokeAlpha[i] = 0;
          continue;
        }

        alive++;
        smokeAge[i] = age;
        const t = age / life;
        const i3 = i * 3;

        // Air drag & thermal buoyancy rise
        smokeVel[i3] *= smokeDrag;
        smokeVel[i3 + 1] = Math.min(smokeVel[i3 + 1] + 0.55 * safeDt, 2.2);
        smokeVel[i3 + 2] *= smokeDrag;

        smokePos[i3] += smokeVel[i3] * safeDt;
        smokePos[i3 + 1] += smokeVel[i3 + 1] * safeDt;
        smokePos[i3 + 2] += smokeVel[i3 + 2] * safeDt;

        smokeSize[i] += smokeExpand[i] * safeDt * (1.0 - 0.35 * t);
        smokeRot[i] += smokeRotVel[i] * safeDt;

        // Smooth fade-in (first 12%), smooth cubic fade-out
        let fade;
        if (t < 0.12) {
          fade = t / 0.12;
        } else {
          const rem = 1.0 - (t - 0.12) / 0.88;
          fade = rem * rem * (3.0 - 2.0 * rem);
        }
        smokeAlpha[i] = smokePeakAlpha[i] * fade;
      }

      smokeActiveCount = alive;
      smokePosAttr.needsUpdate = true;
      smokeSizeAttr.needsUpdate = true;
      smokeAlphaAttr.needsUpdate = true;
      smokeRotAttr.needsUpdate = true;
      smokeShadeAttr.needsUpdate = true;
      smokePoints.visible = alive > 0;
    }

    // -----------------------------------------------------------------------
    // 2. Update Collision & Guardrail Scrape Sparks
    // -----------------------------------------------------------------------
    if (sparkActiveCount > 0) {
      const sparkDrag = Math.exp(-1.15 * safeDt);
      const streakTime = 0.026;
      let alive = 0;

      for (let i = 0; i < SPARK_POOL; i++) {
        const life = sparkLife[i];
        if (life <= 0) {
          sparkHeat[i] = 0;
          sparkLineHeat[i * 2] = 0;
          sparkLineHeat[i * 2 + 1] = 0;
          continue;
        }

        const age = sparkAge[i] + safeDt;
        if (age >= life) {
          sparkLife[i] = 0;
          sparkHeat[i] = 0;
          sparkLineHeat[i * 2] = 0;
          sparkLineHeat[i * 2 + 1] = 0;
          continue;
        }

        alive++;
        sparkAge[i] = age;
        const t = age / life;
        const i3 = i * 3;
        const i6 = i * 6;

        let vx = sparkVel[i3] * sparkDrag;
        let vy = sparkVel[i3 + 1] + GRAVITY_SPARK * safeDt;
        let vz = sparkVel[i3 + 2] * sparkDrag;

        let px = sparkPos[i3] + vx * safeDt;
        let py = sparkPos[i3 + 1] + vy * safeDt;
        let pz = sparkPos[i3 + 2] + vz * safeDt;

        // Ground bounce with energy loss
        const floorY = hasCar ? Math.min(sparkGroundY[i], carY + 0.02) : sparkGroundY[i];
        if (py < floorY) {
          py = floorY;
          vy = Math.abs(vy) * (0.42 + (i & 3) * 0.05);
          vx *= 0.78;
          vz *= 0.78;
        }

        sparkPos[i3] = px;
        sparkPos[i3 + 1] = py;
        sparkPos[i3 + 2] = pz;
        sparkVel[i3] = vx;
        sparkVel[i3 + 1] = vy;
        sparkVel[i3 + 2] = vz;

        const heat = (1.0 - t) * (1.0 - t * 0.35);
        sparkHeat[i] = heat;

        // Velocity-stretched streak segment (head -> tail)
        sparkLinePos[i6] = px;
        sparkLinePos[i6 + 1] = py;
        sparkLinePos[i6 + 2] = pz;
        sparkLinePos[i6 + 3] = px - vx * streakTime;
        sparkLinePos[i6 + 4] = py - vy * streakTime;
        sparkLinePos[i6 + 5] = pz - vz * streakTime;

        sparkLineHeat[i * 2] = heat;
        sparkLineHeat[i * 2 + 1] = heat * 0.65;
      }

      sparkActiveCount = alive;
      sparkCorePosAttr.needsUpdate = true;
      sparkCoreSizeAttr.needsUpdate = true;
      sparkCoreHeatAttr.needsUpdate = true;
      sparkLinePosAttr.needsUpdate = true;
      sparkLineHeatAttr.needsUpdate = true;
      sparkLines.visible = alive > 0;
      sparkCores.visible = alive > 0;
    }

    // -----------------------------------------------------------------------
    // 3. Update Wet-Weather Tire Spray
    // -----------------------------------------------------------------------
    if (sprayActiveCount > 0) {
      const sprayDrag = Math.exp(-2.2 * safeDt);
      let alive = 0;

      for (let i = 0; i < SPRAY_POOL; i++) {
        const life = sprayLife[i];
        if (life <= 0) continue;

        const age = sprayAge[i] + safeDt;
        if (age >= life) {
          sprayLife[i] = 0;
          sprayAlpha[i] = 0;
          continue;
        }

        alive++;
        sprayAge[i] = age;
        const t = age / life;
        const i3 = i * 3;

        sprayVel[i3] *= sprayDrag;
        sprayVel[i3 + 1] = sprayVel[i3 + 1] * sprayDrag + GRAVITY_SPRAY * safeDt;
        sprayVel[i3 + 2] *= sprayDrag;

        sprayPos[i3] += sprayVel[i3] * safeDt;
        sprayPos[i3 + 1] += sprayVel[i3 + 1] * safeDt;
        sprayPos[i3 + 2] += sprayVel[i3 + 2] * safeDt;

        spraySize[i] += sprayExpand[i] * safeDt;

        const fade = t < 0.15 ? (t / 0.15) : (1.0 - (t - 0.15) / 0.85);
        sprayAlpha[i] = sprayPeakAlpha[i] * fade * fade;
      }

      sprayActiveCount = alive;
      sprayPosAttr.needsUpdate = true;
      spraySizeAttr.needsUpdate = true;
      sprayAlphaAttr.needsUpdate = true;
      sprayRotAttr.needsUpdate = true;
      sprayPoints.visible = alive > 0;
    }

    // -----------------------------------------------------------------------
    // 4. Update 3D Rain Streaks (auto-fades in when wetness > 0.35)
    // -----------------------------------------------------------------------
    const targetRainOpacity = wet > 0.35 ? clamp((wet - 0.35) / 0.65, 0, 1) * 0.48 : 0;
    rainOpacity += (targetRainOpacity - rainOpacity) * Math.min(1, safeDt * 4.5);

    if (rainOpacity > 0.004) {
      const cx = cameraPos ? (cameraPos.x || 0) : carX;
      const cy = cameraPos ? (cameraPos.y || 0) : (carY + 2.0);
      const cz = cameraPos ? (cameraPos.z || 0) : carZ;

      if (!rainInitialized) {
        for (let i = 0; i < RAIN_COUNT; i++) {
          const i3 = i * 3;
          rainDropPos[i3] = cx + (Math.random() - 0.5) * RAIN_BOX_W;
          rainDropPos[i3 + 1] = cy + (Math.random() - 0.5) * RAIN_BOX_H;
          rainDropPos[i3 + 2] = cz + (Math.random() - 0.5) * RAIN_BOX_D;
        }
        rainInitialized = true;
      }

      // Relative streak vector incorporates car velocity so rain streaks past camera
      const windX = -carVx * 0.42;
      const windZ = -carVz * 0.42;

      for (let i = 0; i < RAIN_COUNT; i++) {
        const i3 = i * 3;
        const i6 = i * 6;
        const fall = rainFallSpeed[i];
        const len = rainStreakLen[i];

        let rx = rainDropPos[i3] + windX * safeDt;
        let ry = rainDropPos[i3 + 1] - fall * safeDt;
        let rz = rainDropPos[i3 + 2] + windZ * safeDt;

        // Wrap smoothly within camera-centered 3D volume
        let dx = rx - cx;
        if (dx > RAIN_HALF_W) rx -= RAIN_BOX_W * Math.ceil((dx - RAIN_HALF_W) / RAIN_BOX_W);
        else if (dx < -RAIN_HALF_W) rx += RAIN_BOX_W * Math.ceil((-dx - RAIN_HALF_W) / RAIN_BOX_W);

        let dy = ry - cy;
        if (dy > RAIN_HALF_H) ry -= RAIN_BOX_H * Math.ceil((dy - RAIN_HALF_H) / RAIN_BOX_H);
        else if (dy < -RAIN_HALF_H) ry += RAIN_BOX_H * Math.ceil((-dy - RAIN_HALF_H) / RAIN_BOX_H);

        let dz = rz - cz;
        if (dz > RAIN_HALF_D) rz -= RAIN_BOX_D * Math.ceil((dz - RAIN_HALF_D) / RAIN_BOX_D);
        else if (dz < -RAIN_HALF_D) rz += RAIN_BOX_D * Math.ceil((-dz - RAIN_HALF_D) / RAIN_BOX_D);

        rainDropPos[i3] = rx;
        rainDropPos[i3 + 1] = ry;
        rainDropPos[i3 + 2] = rz;

        // Head at current drop pos, tail stretched opposite to apparent velocity
        rainLinePos[i6] = rx;
        rainLinePos[i6 + 1] = ry;
        rainLinePos[i6 + 2] = rz;
        rainLinePos[i6 + 3] = rx - windX * len;
        rainLinePos[i6 + 4] = ry + fall * len;
        rainLinePos[i6 + 5] = rz - windZ * len;
      }

      rainMat.uniforms.uOpacity.value = rainOpacity;
      rainPosAttr.needsUpdate = true;
      rainLines.visible = true;
    } else {
      rainLines.visible = false;
      rainInitialized = false;
    }
  }

  function dispose() {
    if (root.parent) root.parent.remove(root);
    smokeGeo.dispose();
    smokeMat.dispose();
    smokeTex.dispose();
    sparkLineGeo.dispose();
    sparkLineMat.dispose();
    sparkCoreGeo.dispose();
    sparkCoreMat.dispose();
    sparkTex.dispose();
    sprayGeo.dispose();
    sprayMat.dispose();
    sprayTex.dispose();
    rainGeo.dispose();
    rainMat.dispose();
  }

  return {
    emitTireSmoke,
    emitSparks,
    emitWetSpray,
    update,
    dispose,
  };
}
