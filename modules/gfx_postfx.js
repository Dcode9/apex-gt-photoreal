import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const GRADING_PRESETS = [
  {
    // 0: Golden Amalfi Sunset
    shadowTint: new THREE.Vector3(0.95, 0.96, 1.04),
    midtoneTint: new THREE.Vector3(1.03, 1.00, 0.97),
    highlightTint: new THREE.Vector3(1.08, 1.00, 0.90),
    contrast: 1.06,
    saturation: 1.07,
    vignetteStrength: 0.24,
    bloomStrength: 0.24,
    bloomRadius: 0.42,
    bloomThreshold: 0.94,
    tunnelExposureTarget: 1.38
  },
  {
    // 1: Crisp Mediterranean Daylight
    shadowTint: new THREE.Vector3(0.96, 0.98, 1.04),
    midtoneTint: new THREE.Vector3(1.00, 1.00, 1.00),
    highlightTint: new THREE.Vector3(1.03, 1.01, 0.98),
    contrast: 1.07,
    saturation: 1.04,
    vignetteStrength: 0.20,
    bloomStrength: 0.18,
    bloomRadius: 0.36,
    bloomThreshold: 0.96,
    tunnelExposureTarget: 1.48
  },
  {
    // 2: Moonlit Midnight
    shadowTint: new THREE.Vector3(0.90, 0.95, 1.08),
    midtoneTint: new THREE.Vector3(0.96, 0.99, 1.04),
    highlightTint: new THREE.Vector3(1.02, 1.02, 1.06),
    contrast: 1.10,
    saturation: 0.98,
    vignetteStrength: 0.30,
    bloomStrength: 0.36,
    bloomRadius: 0.48,
    bloomThreshold: 0.86,
    tunnelExposureTarget: 1.12
  }
];

const CinematicColorShader = {
  uniforms: {
    tDiffuse: { value: null },
    uSpeedBlur: { value: 0.0 },
    uChroma: { value: 0.0 },
    uImpactFlash: { value: 0.0 },
    uExposure: { value: 1.0 },
    uContrast: { value: 1.06 },
    uSaturation: { value: 1.06 },
    uVignette: { value: 0.24 },
    uShadowTint: { value: new THREE.Vector3(0.95, 0.96, 1.04) },
    uMidtoneTint: { value: new THREE.Vector3(1.03, 1.00, 0.97) },
    uHighlightTint: { value: new THREE.Vector3(1.08, 1.00, 0.90) },
    uTime: { value: 0.0 },
    uResolution: { value: new THREE.Vector2(1280, 720) }
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uSpeedBlur;
    uniform float uChroma;
    uniform float uImpactFlash;
    uniform float uExposure;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uVignette;
    uniform vec3 uShadowTint;
    uniform vec3 uMidtoneTint;
    uniform vec3 uHighlightTint;
    uniform float uTime;

    varying vec2 vUv;

    float fastHash(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec2 centered = vUv - 0.5;
      float dist = length(centered);
      vec2 dir = dist > 0.0001 ? centered / dist : vec2(0.0);

      // Edge-only mask keeps center road & Ferrari razor-sharp
      float edgeMask = smoothstep(0.26, 0.72, dist);
      float blurAmt = uSpeedBlur * edgeMask * 0.015;
      float chromaAmt = uChroma * edgeMask * 0.0045;

      vec3 col;
      if (blurAmt > 0.0004) {
        // Fast 4-tap radial speed blur only when driving > 110 km/h
        col = texture2D(tDiffuse, vUv).rgb * 0.34;
        col += texture2D(tDiffuse, vUv - dir * blurAmt * 0.45).rgb * 0.28;
        col += texture2D(tDiffuse, vUv - dir * blurAmt * 0.90).rgb * 0.22;
        col += texture2D(tDiffuse, vUv - dir * blurAmt * 1.40).rgb * 0.16;
      } else {
        col = texture2D(tDiffuse, vUv).rgb;
      }

      if (chromaAmt > 0.0002) {
        col.r = texture2D(tDiffuse, vUv + dir * chromaAmt).r;
        col.b = texture2D(tDiffuse, vUv - dir * chromaAmt).b;
      }

      // Subtle tunnel eye-adaptation gain
      col *= uExposure;

      // Impact flash
      if (uImpactFlash > 0.01) {
        col = mix(col, vec3(1.0, 0.88, 0.78), uImpactFlash * 0.18 * edgeMask);
      }

      // Clean shadow/midtone/highlight color balance
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float sW = 1.0 - smoothstep(0.0, 0.38, luma);
      float hW = smoothstep(0.55, 1.0, luma);
      float mW = max(0.0, 1.0 - sW - hW);
      col *= (uShadowTint * sW + uMidtoneTint * mW + uHighlightTint * hW);

      // Contrast & saturation
      col = (col - 0.5) * uContrast + 0.5;
      float newLuma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(newLuma), col, uSaturation);

      // Subtle vignette & micro film grain
      col *= 1.0 - dot(centered, centered) * uVignette * 1.5;
      float grain = (fastHash(vUv * 512.0 + uTime * 37.0) - 0.5) * 0.012;
      col += grain;

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `
};

export function createCinematicPostFX(renderer, scene, camera) {
  const size = new THREE.Vector2();
  renderer.getSize(size);
  const w = Math.max(1, Math.floor(size.x || window.innerWidth || 1280));
  const h = Math.max(1, Math.floor(size.y || window.innerHeight || 720));

  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(w, h);

  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  // Half-resolution bloom = 4x faster on mobile & laptop GPUs with identical soft glow!
  const initialPreset = GRADING_PRESETS[0];
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5))),
    initialPreset.bloomStrength,
    initialPreset.bloomRadius,
    initialPreset.bloomThreshold
  );
  composer.addPass(bloomPass);

  const colorPass = new ShaderPass(CinematicColorShader);
  colorPass.uniforms.uResolution.value.set(w, h);
  composer.addPass(colorPass);

  const fxState = {
    time: 0,
    speedBlur: 0,
    chroma: 0,
    impactFlash: 0,
    eyeAdapt: 1.0,
    exitGlare: 0.0,
    wasInTunnel: false,
    initialized: false
  };

  const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
  const damp = (a, b, l, dt) => a + (b - a) * (1 - Math.exp(-l * dt));

  function update(dt, opts = {}) {
    const safeDt = Math.min(Math.max(dt || 0.016, 0.0001), 0.1);
    fxState.time = (fxState.time + safeDt) % 1000.0;

    const speedKmh = Math.max(0, Number(opts.speedKmh) || 0);
    const inTunnel = Boolean(opts.inTunnel);
    const impactIn = clamp01(Number(opts.impactFlash) || 0);
    const idx = Math.max(0, Math.min(GRADING_PRESETS.length - 1, opts.presetIndex || 0));
    const preset = GRADING_PRESETS[idx];

    if (opts.bloomEnabled !== undefined) {
      bloomPass.enabled = Boolean(opts.bloomEnabled);
    }

    const blurTarget = clamp01((speedKmh - 115.0) / 185.0);
    fxState.speedBlur = damp(fxState.speedBlur, blurTarget * blurTarget, 6.5, safeDt);

    if (impactIn > fxState.impactFlash) fxState.impactFlash = impactIn;
    else fxState.impactFlash = damp(fxState.impactFlash, 0, 7.5, safeDt);

    const chromaTarget = clamp01(clamp01((speedKmh - 180) / 140) * 0.55 + fxState.impactFlash * 0.9);
    fxState.chroma = damp(fxState.chroma, chromaTarget, 9.0, safeDt);

    if (fxState.wasInTunnel && !inTunnel && idx !== 2) fxState.exitGlare = 0.22;
    fxState.wasInTunnel = inTunnel;
    fxState.exitGlare = damp(fxState.exitGlare, 0.0, 2.8, safeDt);

    const targetAdapt = inTunnel ? preset.tunnelExposureTarget : 1.0;
    fxState.eyeAdapt = damp(fxState.eyeAdapt, targetAdapt, inTunnel ? 1.8 : 3.2, safeDt);

    const u = colorPass.uniforms;
    const r = fxState.initialized ? 1 - Math.exp(-4.0 * safeDt) : 1.0;
    fxState.initialized = true;

    u.uShadowTint.value.lerp(preset.shadowTint, r);
    u.uMidtoneTint.value.lerp(preset.midtoneTint, r);
    u.uHighlightTint.value.lerp(preset.highlightTint, r);
    u.uContrast.value += (preset.contrast - u.uContrast.value) * r;
    u.uSaturation.value += (preset.saturation - u.uSaturation.value) * r;
    u.uVignette.value += (preset.vignetteStrength - u.uVignette.value) * r;
    u.uSpeedBlur.value = fxState.speedBlur;
    u.uChroma.value = fxState.chroma;
    u.uImpactFlash.value = fxState.impactFlash;
    u.uExposure.value = fxState.eyeAdapt + fxState.exitGlare;
    u.uTime.value = fxState.time;

    bloomPass.strength += (preset.bloomStrength - bloomPass.strength) * r;
    bloomPass.radius += (preset.bloomRadius - bloomPass.radius) * r;
    bloomPass.threshold += (preset.bloomThreshold - bloomPass.threshold) * r;
  }

  function resize(width, height) {
    const rw = Math.max(1, Math.floor(width));
    const rh = Math.max(1, Math.floor(height));
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(rw, rh);
    bloomPass.resolution.set(Math.max(1, Math.floor(rw * 0.5)), Math.max(1, Math.floor(rh * 0.5)));
    colorPass.uniforms.uResolution.value.set(rw, rh);
  }

  return { composer, bloomPass, colorPass, update, resize };
}
