import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

/**
 * Per-time-of-day cinematic color-grading and bloom profiles.
 * Index 0: Sunset | Index 1: Daylight | Index 2: Midnight
 */
const GRADING_PRESETS = [
  {
    // 0: Sunset — rich slate shadows, warm golden highlights
    bloomStrength: 0.34,
    bloomRadius: 0.50,
    bloomThreshold: 0.88,
    shadowTint: new THREE.Vector3(0.95, 0.96, 1.03),
    midtoneTint: new THREE.Vector3(1.02, 1.00, 0.97),
    highlightTint: new THREE.Vector3(1.09, 1.01, 0.90),
    saturation: 1.10,
    contrast: 1.08,
    toeStrength: 0.055,
    vignette: 0.34,
    grain: 0.017,
    sunTint: new THREE.Vector3(1.0, 0.74, 0.44),
    sunGlare: 0.75,
    tunnelExposureTarget: 1.32,
  },
  {
    // 1: Daylight — crisp cool highlights, balanced vibrant midtones
    bloomStrength: 0.24,
    bloomRadius: 0.42,
    bloomThreshold: 0.94,
    shadowTint: new THREE.Vector3(0.97, 0.99, 1.02),
    midtoneTint: new THREE.Vector3(1.00, 1.00, 1.01),
    highlightTint: new THREE.Vector3(0.96, 1.01, 1.07),
    saturation: 1.06,
    contrast: 1.07,
    toeStrength: 0.045,
    vignette: 0.28,
    grain: 0.014,
    sunTint: new THREE.Vector3(0.96, 0.98, 1.0),
    sunGlare: 0.55,
    tunnelExposureTarget: 1.38,
  },
  {
    // 2: Midnight — clean deep darks, punchy headlight/taillight bloom
    bloomStrength: 0.46,
    bloomRadius: 0.56,
    bloomThreshold: 0.76,
    shadowTint: new THREE.Vector3(0.92, 0.96, 1.05),
    midtoneTint: new THREE.Vector3(0.96, 0.99, 1.04),
    highlightTint: new THREE.Vector3(1.02, 1.03, 1.06),
    saturation: 1.08,
    contrast: 1.12,
    toeStrength: 0.075,
    vignette: 0.40,
    grain: 0.021,
    sunTint: new THREE.Vector3(0.60, 0.72, 0.95),
    sunGlare: 0.0,
    tunnelExposureTarget: 1.12,
  },
];

const CinematicColorShader = {
  name: 'CinematicColorShader',
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uTime: { value: 0.0 },
    uSpeedBlur: { value: 0.0 },
    uChroma: { value: 0.0 },
    uImpactFlash: { value: 0.0 },
    uExposure: { value: 1.12 },
    uSunScreenPos: { value: new THREE.Vector2(0.5, 0.5) },
    uSunStrength: { value: 0.0 },
    uSunTint: { value: new THREE.Vector3(1.0, 0.74, 0.44) },
    uShadowTint: { value: new THREE.Vector3(0.95, 0.96, 1.03) },
    uMidtoneTint: { value: new THREE.Vector3(1.02, 1.00, 0.97) },
    uHighlightTint: { value: new THREE.Vector3(1.09, 1.01, 0.90) },
    uSaturation: { value: 1.10 },
    uContrast: { value: 1.08 },
    uToeStrength: { value: 0.055 },
    uVignetteStrength: { value: 0.34 },
    uGrainStrength: { value: 0.017 },
  },

  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,

  fragmentShader: /* glsl */ `
    precision highp float;

    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uTime;
    uniform float uSpeedBlur;
    uniform float uChroma;
    uniform float uImpactFlash;
    uniform float uExposure;
    uniform vec2 uSunScreenPos;
    uniform float uSunStrength;
    uniform vec3 uSunTint;
    uniform vec3 uShadowTint;
    uniform vec3 uMidtoneTint;
    uniform vec3 uHighlightTint;
    uniform float uSaturation;
    uniform float uContrast;
    uniform float uToeStrength;
    uniform float uVignetteStrength;
    uniform float uGrainStrength;

    varying vec2 vUv;

    // Fitted ACES Filmic tone mapping (crisp highlight roll-off, rich darks)
    vec3 acesFilmic(vec3 x) {
      const float a = 2.51;
      const float b = 0.03;
      const float c = 2.43;
      const float d = 0.59;
      const float e = 0.14;
      return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
    }

    // Exact IEC 61966-2-1 linear-to-sRGB transfer function
    vec3 linearToSRGB(vec3 c) {
      vec3 lo = c * 12.92;
      vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
      return mix(lo, hi, step(vec3(0.0031308), c));
    }

    // High-frequency animated film grain hash
    float grainHash(vec2 p, float t) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031 + fract(t * 0.371));
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z) - 0.5;
    }

    void main() {
      vec2 uv = vUv;
      float aspect = uResolution.x / max(uResolution.y, 1.0);

      // Anchor radial effects near road vanishing point so car & center road stay razor-sharp
      vec2 focusCenter = vec2(0.5, 0.47);
      vec2 fromCenter = uv - focusCenter;
      vec2 aspectVec = vec2(fromCenter.x * aspect, fromCenter.y);
      float edgeDist = length(aspectVec);

      // Peripheral masks: strictly 0.0 inside central car/road zone
      float blurMask = smoothstep(0.30, 0.92, edgeDist);
      blurMask = blurMask * blurMask;

      float chromaMask = smoothstep(0.28, 0.95, edgeDist);
      chromaMask = chromaMask * chromaMask;

      // 1. Speed-reactive 6-tap radial peripheral blur
      vec3 color;
      float blurAmount = uSpeedBlur * blurMask * 0.038;
      if (blurAmount > 0.00035) {
        vec2 stepVec = fromCenter * blurAmount;
        color  = texture2D(tDiffuse, clamp(uv, 0.001, 0.999)).rgb * 0.26;
        color += texture2D(tDiffuse, clamp(uv - stepVec * 0.22, 0.001, 0.999)).rgb * 0.22;
        color += texture2D(tDiffuse, clamp(uv - stepVec * 0.46, 0.001, 0.999)).rgb * 0.18;
        color += texture2D(tDiffuse, clamp(uv - stepVec * 0.72, 0.001, 0.999)).rgb * 0.15;
        color += texture2D(tDiffuse, clamp(uv - stepVec * 1.00, 0.001, 0.999)).rgb * 0.11;
        color += texture2D(tDiffuse, clamp(uv - stepVec * 1.30, 0.001, 0.999)).rgb * 0.08;
      } else {
        color = texture2D(tDiffuse, uv).rgb;
      }

      // 2. Subtle chromatic aberration at screen edges (high speed > 180 km/h or impact)
      float caShift = uChroma * chromaMask * 0.0095;
      if (caShift > 0.00015) {
        vec2 caOffset = fromCenter * caShift;
        float rSample = texture2D(tDiffuse, clamp(uv + caOffset, 0.001, 0.999)).r;
        float bSample = texture2D(tDiffuse, clamp(uv - caOffset, 0.001, 0.999)).b;
        color.r = mix(color.r, rSample, 0.85);
        color.b = mix(color.b, bSample, 0.85);
      }

      // 3. Subtle optical sun veil when sun is on-screen and outside tunnel
      if (uSunStrength > 0.001) {
        vec2 toSun = uv - uSunScreenPos;
        toSun.x *= aspect;
        float sunDist = length(toSun);
        float veil = exp(-sunDist * 4.2) * 0.065 + exp(-sunDist * 13.0) * 0.095;
        color += uSunTint * (veil * uSunStrength);
      }

      // 4. Dynamic tunnel eye-adaptation exposure + impact flash punch
      float exposure = uExposure * (1.0 + uImpactFlash * 0.16);
      color *= exposure;

      // 5. ACES Filmic tone mapping
      color = acesFilmic(max(color, vec3(0.0)));

      // 6. Cinematic Filmic S-Curve (deep clean shadows, never milky)
      float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));

      // Gentle shadow toe keeps blacks crisp and grounded
      float toe = mix(1.0 - uToeStrength, 1.0, smoothstep(0.0, 0.24, luma));
      color *= toe;

      // Smooth S-curve contrast around mid-pivot
      vec3 sCurve = color * color * (3.0 - 2.0 * color);
      color = mix(color, sCurve, clamp((uContrast - 1.0) * 2.2, 0.0, 0.42));

      // 3-way preset color grading (shadows / midtones / highlights)
      float shadowW = 1.0 - smoothstep(0.05, 0.45, luma);
      float highW = smoothstep(0.45, 0.92, luma);
      float midW = max(0.0, 1.0 - shadowW - highW);
      vec3 grade = uShadowTint * shadowW + uMidtoneTint * midW + uHighlightTint * highW;
      color *= grade;

      // Controlled filmic saturation
      float gradedLuma = dot(color, vec3(0.2126, 0.7152, 0.0722));
      color = mix(vec3(gradedLuma), color, uSaturation);
      color = clamp(color, 0.0, 1.0);

      // Convert linear graded image to display sRGB
      color = linearToSRGB(color);

      // 7. Subtle cinematic vignette + impact edge pulse
      float vig = smoothstep(0.46, 1.24, edgeDist);
      float dynamicVig = uVignetteStrength + uSpeedBlur * 0.10;
      color *= 1.0 - vig * dynamicVig;

      if (uImpactFlash > 0.005) {
        float edgePulse = smoothstep(0.35, 1.10, edgeDist) * uImpactFlash;
        color = mix(color, color * vec3(1.18, 0.88, 0.82) + vec3(0.14, 0.02, 0.01), edgePulse * 0.55);
      }

      // 8. Micro film grain (breaks up sky gradients cleanly without visible noise)
      float grain = grainHash(gl_FragCoord.xy, uTime);
      float grainWeight = 1.0 - smoothstep(0.75, 1.0, gradedLuma) * 0.5;
      color += vec3(grain * uGrainStrength * grainWeight);

      gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
    }
  `,
};

/**
 * Creates the AAA cinematic post-processing pipeline for Three.js r170.
 *
 * @param {THREE.WebGLRenderer} renderer
 * @param {THREE.Scene} scene
 * @param {THREE.Camera} camera
 * @returns {{
 *   composer: EffectComposer,
 *   bloomPass: UnrealBloomPass,
 *   colorPass: ShaderPass,
 *   update: (dt: number, opts?: {
 *     speedKmh?: number,
 *     inTunnel?: boolean,
 *     impactFlash?: number,
 *     sunScreenPos?: { x: number, y: number } | number[] | null,
 *     bloomEnabled?: boolean,
 *     presetIndex?: number
 *   }) => void,
 *   resize: (width: number, height: number) => void
 * }}
 */
export function createCinematicPostFX(renderer, scene, camera) {
  const size = new THREE.Vector2();
  renderer.getSize(size);
  const initWidth = Math.max(1, Math.floor(size.x || window.innerWidth || 1280));
  const initHeight = Math.max(1, Math.floor(size.y || window.innerHeight || 720));

  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(initWidth, initHeight);

  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const initialPreset = GRADING_PRESETS[0];
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(initWidth, initHeight),
    initialPreset.bloomStrength,
    initialPreset.bloomRadius,
    initialPreset.bloomThreshold
  );
  composer.addPass(bloomPass);

  const colorPass = new ShaderPass(CinematicColorShader);
  colorPass.uniforms.uResolution.value.set(initWidth, initHeight);
  colorPass.uniforms.uExposure.value = renderer.toneMappingExposure || 1.12;
  composer.addPass(colorPass);

  // Persistent smoothed state (zero per-frame allocations)
  const fxState = {
    time: 0,
    speedBlur: 0,
    chroma: 0,
    impactFlash: 0,
    eyeAdaptMultiplier: 1.0,
    exitGlare: 0.0,
    wasInTunnel: false,
    sunStrength: 0.0,
    initializedPreset: false,
  };

  function clamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  function damp(current, target, lambda, dt) {
    return current + (target - current) * (1 - Math.exp(-lambda * dt));
  }

  function update(dt, opts = {}) {
    const safeDt = Math.min(Math.max(Number.isFinite(dt) ? dt : 0.016, 0.0001), 0.1);
    fxState.time = (fxState.time + safeDt) % 1000.0;

    const speedKmh = Math.max(0, Number(opts.speedKmh) || 0);
    const inTunnel = Boolean(opts.inTunnel);
    const impactInput = clamp01(Number(opts.impactFlash) || 0);
    const rawPresetIndex = Number.isInteger(opts.presetIndex) ? opts.presetIndex : 0;
    const presetIdx = Math.max(0, Math.min(GRADING_PRESETS.length - 1, rawPresetIndex));
    const preset = GRADING_PRESETS[presetIdx];

    // Toggle UnrealBloomPass cleanly without bypassing color grading
    if (opts.bloomEnabled !== undefined) {
      bloomPass.enabled = Boolean(opts.bloomEnabled);
    }

    // 1. Speed-reactive radial peripheral blur (> 110 km/h)
    const speedBlurTarget = clamp01((speedKmh - 110.0) / 195.0);
    const shapedBlurTarget = speedBlurTarget * speedBlurTarget * (3.0 - 2.0 * speedBlurTarget);
    fxState.speedBlur = damp(fxState.speedBlur, shapedBlurTarget, 6.5, safeDt);

    // 2. Impact flash decay & high-speed chromatic aberration (> 180 km/h or collision)
    if (impactInput > fxState.impactFlash) {
      fxState.impactFlash = impactInput;
    } else {
      fxState.impactFlash = damp(fxState.impactFlash, impactInput, 7.5, safeDt);
    }
    const speedChroma = clamp01((speedKmh - 180.0) / 140.0);
    const chromaTarget = clamp01(speedChroma * 0.55 + fxState.impactFlash * 0.95);
    fxState.chroma = damp(fxState.chroma, chromaTarget, 9.0, safeDt);

    // 3. Dynamic Tunnel Eye-Adaptation
    // Slower dark-adaptation entering tunnel; brief bright daylight glare on exit
    if (fxState.wasInTunnel && !inTunnel && presetIdx !== 2) {
      fxState.exitGlare = 0.24;
    }
    fxState.wasInTunnel = inTunnel;
    fxState.exitGlare = damp(fxState.exitGlare, 0.0, 2.8, safeDt);

    const targetAdapt = inTunnel ? preset.tunnelExposureTarget : 1.0;
    const adaptSpeed = inTunnel ? 1.85 : 3.2;
    fxState.eyeAdaptMultiplier = damp(fxState.eyeAdaptMultiplier, targetAdapt, adaptSpeed, safeDt);

    const baseExposure = renderer.toneMappingExposure || 1.0;
    const finalExposure = baseExposure * (fxState.eyeAdaptMultiplier + fxState.exitGlare);

    // 4. Smoothly interpolate preset grading & bloom parameters
    const u = colorPass.uniforms;
    const gradeRate = fxState.initializedPreset ? 1 - Math.exp(-4.0 * safeDt) : 1.0;
    fxState.initializedPreset = true;

    u.uShadowTint.value.lerp(preset.shadowTint, gradeRate);
    u.uMidtoneTint.value.lerp(preset.midtoneTint, gradeRate);
    u.uHighlightTint.value.lerp(preset.highlightTint, gradeRate);
    u.uSunTint.value.lerp(preset.sunTint, gradeRate);

    u.uSaturation.value += (preset.saturation - u.uSaturation.value) * gradeRate;
    u.uContrast.value += (preset.contrast - u.uContrast.value) * gradeRate;
    u.uToeStrength.value += (preset.toeStrength - u.uToeStrength.value) * gradeRate;
    u.uVignetteStrength.value += (preset.vignette - u.uVignetteStrength.value) * gradeRate;
    u.uGrainStrength.value += (preset.grain - u.uGrainStrength.value) * gradeRate;

    // Modulate bloom subtly in tunnels and during exit glare
    const targetBloomStrength = preset.bloomStrength + (inTunnel ? 0.08 : 0.0) + fxState.exitGlare * 0.35;
    const targetBloomThreshold = Math.max(0.65, preset.bloomThreshold - (inTunnel ? 0.06 : 0.0));
    bloomPass.strength = damp(bloomPass.strength, targetBloomStrength, 4.0, safeDt);
    bloomPass.radius = damp(bloomPass.radius, preset.bloomRadius, 4.0, safeDt);
    bloomPass.threshold = damp(bloomPass.threshold, targetBloomThreshold, 4.0, safeDt);

    // 5. Optional screen-space sun optical veil
    let targetSunStrength = 0.0;
    const sunPos = opts.sunScreenPos;
    if (sunPos && !inTunnel && preset.sunGlare > 0.001) {
      const sx = Array.isArray(sunPos) ? sunPos[0] : sunPos.x;
      const sy = Array.isArray(sunPos) ? sunPos[1] : sunPos.y;
      if (Number.isFinite(sx) && Number.isFinite(sy)) {
        u.uSunScreenPos.value.set(sx, sy);
        // Fade glare smoothly if sun is outside [-0.25, 1.25] viewport margin
        const onScreenX = 1.0 - clamp01((Math.abs(sx - 0.5) - 0.5) / 0.35);
        const onScreenY = 1.0 - clamp01((Math.abs(sy - 0.5) - 0.5) / 0.35);
        targetSunStrength = preset.sunGlare * onScreenX * onScreenY;
      }
    }
    fxState.sunStrength = damp(fxState.sunStrength, targetSunStrength, 5.0, safeDt);

    // Push per-frame uniforms
    u.uTime.value = fxState.time;
    u.uSpeedBlur.value = fxState.speedBlur;
    u.uChroma.value = fxState.chroma;
    u.uImpactFlash.value = fxState.impactFlash;
    u.uExposure.value = finalExposure;
    u.uSunStrength.value = fxState.sunStrength;
  }

  function resize(width, height) {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
    bloomPass.resolution.set(w, h);
    colorPass.uniforms.uResolution.value.set(w, h);
  }

  return {
    composer,
    bloomPass,
    colorPass,
    update,
    resize,
  };
}
