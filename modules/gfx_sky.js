import * as THREE from 'three';

const DEFAULT_SUN_DIRS = [
  new THREE.Vector3(-0.62, 0.14, -0.77).normalize(), // 0: Golden Venice Sunset
  new THREE.Vector3(0.45, 0.68, -0.58).normalize(),  // 1: Crisp Mediterranean Daylight
  new THREE.Vector3(-0.38, 0.52, -0.76).normalize(), // 2: Clear Moonlit Night (moon direction)
];

const VERTEX_SHADER = /* glsl */ `
precision highp float;

varying vec3 vWorldDir;

void main() {
  vWorldDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform float uTime;
uniform vec3 uSunDir;
uniform float uPreset;

varying vec3 vWorldDir;

const float PI = 3.14159265;
const float EARTH_RADIUS = 6371.0;

// -----------------------------------------------------------------------------
// Hash & Procedural Noise (WebGL2 / iOS Safari safe)
// -----------------------------------------------------------------------------
float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float hash31(vec3 p) {
  vec3 p3 = fract(p * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 hash33(vec3 p) {
  vec3 p3 = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yxx) * p3.zyx);
}

float valueNoise2D(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);

  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));

  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

const mat2 FBM_ROT = mat2(0.80, 0.60, -0.60, 0.80);

float fbm4(vec2 p) {
  float acc = 0.0;
  float amp = 0.5;
  vec2 q = p;
  for (int i = 0; i < 4; i++) {
    acc += amp * valueNoise2D(q);
    q = FBM_ROT * q * 2.04 + vec2(17.13, 9.27);
    amp *= 0.5;
  }
  return acc;
}

float fbm5(vec2 p) {
  float acc = 0.0;
  float amp = 0.5;
  vec2 q = p;
  for (int i = 0; i < 5; i++) {
    acc += amp * valueNoise2D(q);
    q = FBM_ROT * q * 2.03 + vec2(11.41, 23.19);
    amp *= 0.5;
  }
  return acc;
}

// -----------------------------------------------------------------------------
// Scattering Phase Functions & Curved Atmospheric Shell Projection
// -----------------------------------------------------------------------------
float hgPhase(float cosTheta, float g) {
  float g2 = g * g;
  float denom = max(1.0 + g2 - 2.0 * g * cosTheta, 0.0001);
  return (1.0 - g2) / (4.0 * PI * pow(denom, 1.5));
}

float rayleighPhase(float cosTheta) {
  return 0.75 * (1.0 + cosTheta * cosTheta);
}

float shellDistance(float dirY, float altitudeKm) {
  float rH = EARTH_RADIUS + altitudeKm;
  float b = EARTH_RADIUS * dirY;
  float disc = max(b * b + rH * rH - EARTH_RADIUS * EARTH_RADIUS, 0.0);
  return -b + sqrt(disc);
}

// -----------------------------------------------------------------------------
// Procedural Cloud Density Functions
// -----------------------------------------------------------------------------
float sampleCumulus(vec2 uv, float timeSec) {
  vec2 wind = vec2(timeSec * 0.011, timeSec * 0.0045);
  vec2 p = uv * 0.085 + wind;

  // Gentle domain warp for natural Mediterranean cumulus billows
  vec2 warp = vec2(
    fbm4(p * 0.65 + vec2(3.1, 1.7)),
    fbm4(p * 0.65 + vec2(8.4, 5.2))
  );
  vec2 q = p + (warp - 0.5) * 0.72;

  float base = fbm5(q);
  float detail = valueNoise2D(q * 3.8 - wind * 1.4);
  float shape = base * 0.82 + detail * 0.18;

  // Regional modulation so clouds form graceful bands with open clear sky
  float bandMask = smoothstep(0.32, 0.72, valueNoise2D(uv * 0.022 + wind * 0.35 + vec2(4.2, 9.8)));
  float density = smoothstep(0.47, 0.76, shape * (0.76 + 0.38 * bandMask));
  return density;
}

float sampleCirrus(vec2 uv, float timeSec) {
  vec2 wind = vec2(timeSec * 0.0065, -timeSec * 0.0022);
  // Stretched along upper-level jet stream
  vec2 p = vec2(uv.x * 0.032, uv.y * 0.095) + wind;

  float streakWarp = fbm4(p * 0.8 + vec2(5.4, 2.1));
  vec2 q = p + vec2(streakWarp * 0.95, streakWarp * 0.25);

  float wisps = fbm4(q * 1.35);
  float fine = valueNoise2D(q * 4.5 + wind * 0.6);
  float combined = wisps * 0.75 + fine * 0.25;

  float macroMask = smoothstep(0.36, 0.72, valueNoise2D(uv * 0.012 + vec2(12.3, 6.7)));
  return smoothstep(0.56, 0.84, combined) * macroMask;
}

// -----------------------------------------------------------------------------
// Procedural Twinkling Starfield (3D spherical grid, pole-artifact free)
// -----------------------------------------------------------------------------
vec3 computeStarfield(vec3 dir, float timeSec, float moonCos) {
  vec3 stars = vec3(0.0);

  // Layer 1: Primary crisp stars
  float scale1 = 165.0;
  vec3 grid1 = dir * scale1;
  vec3 cell1 = floor(grid1);
  vec3 local1 = fract(grid1) - 0.5;
  vec3 rnd1 = hash33(cell1);

  float starProb1 = step(0.955, rnd1.x);
  vec3 offset1 = (rnd1 - 0.5) * 0.55;
  float dist1 = length(local1 - offset1);
  float core1 = smoothstep(0.14, 0.015, dist1) * starProb1;
  float twinkle1 = 0.74 + 0.26 * sin(timeSec * (1.8 + rnd1.y * 4.2) + rnd1.z * 62.8318);
  vec3 tint1 = mix(vec3(0.76, 0.86, 1.0), vec3(1.0, 0.92, 0.78), rnd1.y);
  stars += tint1 * core1 * twinkle1 * (0.65 + 0.85 * rnd1.z);

  // Layer 2: Fainter dense star dust
  float scale2 = 310.0;
  vec3 grid2 = dir * scale2;
  vec3 cell2 = floor(grid2);
  vec3 local2 = fract(grid2) - 0.5;
  vec3 rnd2 = hash33(cell2 + 41.7);

  float starProb2 = step(0.968, rnd2.x);
  vec3 offset2 = (rnd2 - 0.5) * 0.5;
  float dist2 = length(local2 - offset2);
  float core2 = smoothstep(0.13, 0.02, dist2) * starProb2;
  float twinkle2 = 0.78 + 0.22 * sin(timeSec * (1.2 + rnd2.z * 3.1) + rnd2.x * 50.0);
  vec3 tint2 = mix(vec3(0.72, 0.84, 1.0), vec3(0.98, 0.95, 0.88), rnd2.y);
  stars += tint2 * core2 * twinkle2 * 0.45;

  // Atmospheric extinction near horizon & washout near moon glare
  float horizonFade = smoothstep(0.03, 0.26, dir.y);
  float moonGlareMask = 1.0 - smoothstep(0.965, 0.998, moonCos);
  return stars * horizonFade * moonGlareMask;
}

void main() {
  vec3 dir = normalize(vWorldDir);
  vec3 sunDir = normalize(uSunDir);

  // Preset blending weights (0 = Golden Venice Sunset, 1 = Crisp Mediterranean Daylight, 2 = Clear Moonlit Night)
  float p = clamp(uPreset, 0.0, 2.0);
  float wSunset = clamp(1.0 - p, 0.0, 1.0);
  float wDay = clamp(1.0 - abs(p - 1.0), 0.0, 1.0);
  float wNight = clamp(p - 1.0, 0.0, 1.0);

  float elev = dir.y;
  float upElev = max(elev, 0.0);
  float cosTheta = dot(dir, sunDir);
  float sunPosCos = max(cosTheta, 0.0);

  // ---------------------------------------------------------------------------
  // 1. Physically-Inspired Rayleigh + Mie Atmospheric Scattering
  // ---------------------------------------------------------------------------
  float rPhase = rayleighPhase(cosTheta);
  float mieTight = hgPhase(cosTheta, 0.82);
  float mieBroad = hgPhase(cosTheta, 0.52);

  // Smooth airmass curve from zenith (1.0) toward horizon
  float horizonFactor = pow(max(1.0 - upElev, 0.0001), 3.2);
  float midBandFactor = pow(max(1.0 - upElev, 0.0001), 1.45);
  float zenithFactor = pow(max(upElev, 0.0001), 0.75);

  // Azimuthal alignment with sun/moon for directional horizon warmth
  vec2 dirXZ = normalize(dir.xz + vec2(0.00001, 0.0));
  vec2 sunXZ = normalize(sunDir.xz + vec2(0.00001, 0.0));
  float sunAzimuth = clamp(dot(dirXZ, sunXZ) * 0.5 + 0.5, 0.0, 1.0);

  // Preset 0: Golden Venice Sunset
  vec3 sunsetZenith = vec3(0.055, 0.135, 0.34);
  vec3 sunsetMid = mix(vec3(0.20, 0.21, 0.40), vec3(0.56, 0.31, 0.34), pow(max(sunAzimuth, 0.0001), 1.4));
  vec3 sunsetHorizon = mix(vec3(0.44, 0.30, 0.42), vec3(0.98, 0.47, 0.16), pow(max(sunAzimuth, 0.0001), 1.25));
  vec3 sunsetSky = mix(sunsetZenith, sunsetMid, midBandFactor);
  sunsetSky = mix(sunsetSky, sunsetHorizon, horizonFactor);
  sunsetSky *= (0.86 + 0.14 * rPhase);
  sunsetSky += vec3(1.0, 0.56, 0.20) * mieBroad * 0.42 * (0.45 + 0.55 * horizonFactor);
  sunsetSky += vec3(1.0, 0.74, 0.38) * mieTight * 0.22;

  // Preset 1: Crisp Mediterranean Daylight
  vec3 dayZenith = vec3(0.055, 0.24, 0.62);
  vec3 dayMid = vec3(0.16, 0.45, 0.84);
  vec3 dayHorizon = mix(vec3(0.45, 0.69, 0.90), vec3(0.56, 0.77, 0.93), sunAzimuth);
  vec3 daySky = mix(dayZenith, dayMid, midBandFactor);
  daySky = mix(daySky, dayHorizon, pow(max(1.0 - upElev, 0.0001), 3.6));
  daySky *= (0.88 + 0.12 * rPhase);
  daySky += vec3(1.0, 0.96, 0.88) * mieBroad * 0.20 * (0.5 + 0.5 * horizonFactor);
  daySky += vec3(1.0, 0.95, 0.85) * mieTight * 0.12;

  // Preset 2: Clear Moonlit Night
  vec3 nightZenith = vec3(0.007, 0.014, 0.038);
  vec3 nightMid = vec3(0.016, 0.034, 0.082);
  vec3 nightHorizon = mix(vec3(0.035, 0.062, 0.125), vec3(0.058, 0.095, 0.175), sunAzimuth);
  vec3 nightSky = mix(nightZenith, nightMid, midBandFactor);
  nightSky = mix(nightSky, nightHorizon, horizonFactor);
  nightSky += vec3(0.32, 0.46, 0.72) * mieBroad * 0.16;
  nightSky += vec3(0.55, 0.68, 0.90) * mieTight * 0.08;

  vec3 skyColor = sunsetSky * wSunset + daySky * wDay + nightSky * wNight;

  // Subtle horizon atmospheric glow (seamless coastal/ocean transition without milky band)
  float horizonGlowBand = exp(-abs(elev) * 16.0) * smoothstep(-0.08, 0.02, elev);
  vec3 sunsetGlow = mix(vec3(0.14, 0.08, 0.14), vec3(0.45, 0.21, 0.06), pow(max(sunAzimuth, 0.0001), 1.6));
  vec3 dayGlow = vec3(0.06, 0.13, 0.19) * (0.8 + 0.2 * sunAzimuth);
  vec3 nightGlow = vec3(0.014, 0.026, 0.052) * (0.75 + 0.25 * sunAzimuth);
  skyColor += (sunsetGlow * wSunset + dayGlow * wDay + nightGlow * wNight) * horizonGlowBand * 0.55;

  // ---------------------------------------------------------------------------
  // 2. Solar Disc & Mie Corona (Day/Sunset) OR Moon Disc & Starfield (Night)
  // ---------------------------------------------------------------------------
  float aboveHorizonMask = smoothstep(-0.025, 0.015, elev);
  vec3 celestialContrib = vec3(0.0);

  // Sun (Preset 0 & 1)
  float sunWeight = 1.0 - wNight;
  if (sunWeight > 0.001) {
    float sunDisc = smoothstep(0.99942, 0.99976, cosTheta);
    float sunLimb = smoothstep(0.99925, 0.99968, cosTheta);
    float coronaInner = pow(max(sunPosCos, 0.0001), 220.0);
    float coronaMid = pow(max(sunPosCos, 0.0001), 36.0);
    float coronaOuter = pow(max(sunPosCos, 0.0001), 8.0);

    vec3 sunCoreCol = mix(vec3(1.0, 0.96, 0.88), vec3(1.0, 0.82, 0.46), wSunset);
    vec3 sunCoronaCol = mix(vec3(1.0, 0.92, 0.76), vec3(1.0, 0.56, 0.18), wSunset);

    vec3 sunLight = sunCoreCol * sunDisc * 4.2;
    sunLight += sunCoreCol * (sunLimb - sunDisc) * 1.4;
    sunLight += sunCoronaCol * (coronaInner * 0.95 + coronaMid * 0.34 + coronaOuter * 0.11);

    celestialContrib += sunLight * sunWeight * aboveHorizonMask;
  }

  // Moon & Twinkling Starfield (Preset 2)
  if (wNight > 0.001) {
    // Twinkling stars
    vec3 stars = computeStarfield(dir, uTime, cosTheta);
    celestialContrib += stars * wNight;

    // Crisp silver moon disc with subtle lunar surface mottling
    float moonDisc = smoothstep(0.99922, 0.99956, cosTheta);
    vec3 moonRight = normalize(cross(vec3(0.0, 1.0, 0.0), sunDir + vec3(0.0001, 0.0, 0.0)));
    vec3 moonUp = cross(sunDir, moonRight);
    vec2 moonUV = vec2(dot(dir - sunDir, moonRight), dot(dir - sunDir, moonUp)) * 42.0;
    float mare = fbm4(moonUV * 1.6 + vec2(2.4, 1.1));
    float moonShade = 0.82 + 0.18 * smoothstep(0.32, 0.72, mare);

    float moonHaloInner = pow(max(sunPosCos, 0.0001), 160.0);
    float moonHaloOuter = pow(max(sunPosCos, 0.0001), 18.0);

    vec3 moonCol = vec3(0.92, 0.95, 1.0) * moonShade * moonDisc * 2.1;
    moonCol += vec3(0.55, 0.68, 0.92) * (moonHaloInner * 0.45 + moonHaloOuter * 0.12);

    celestialContrib += moonCol * wNight * aboveHorizonMask;
  }

  // ---------------------------------------------------------------------------
  // 3. Multi-Octave FBM Drifting Mediterranean Cloud Layers
  // ---------------------------------------------------------------------------
  float cloudOcclusion = 0.0;
  vec3 cloudLayerColor = vec3(0.0);
  float cloudLayerAlpha = 0.0;

  if (elev > 0.004) {
    float horizonCloudFade = smoothstep(0.008, 0.135, elev);
    float zenithCloudFade = 1.0 - smoothstep(0.88, 1.0, elev) * 0.15;
    float cloudMask = horizonCloudFade * zenithCloudFade;

    // -- Upper Cirrus Wisps (altitude ~9.5 km) --
    float cirrusDist = shellDistance(elev, 9.5);
    vec2 cirrusUV = dir.xz * cirrusDist;
    float cirrusDensity = sampleCirrus(cirrusUV, uTime) * cloudMask;

    if (cirrusDensity > 0.002) {
      float cirrusForward = hgPhase(cosTheta, 0.65);
      vec3 cirrusSunset = mix(vec3(0.76, 0.42, 0.36), vec3(1.0, 0.72, 0.34), clamp(cirrusForward * 0.9 + sunAzimuth * 0.55, 0.0, 1.0));
      vec3 cirrusDay = mix(vec3(0.86, 0.91, 0.97), vec3(1.0, 0.99, 0.96), clamp(cirrusForward * 0.7 + 0.3, 0.0, 1.0));
      vec3 cirrusNight = mix(vec3(0.055, 0.085, 0.155), vec3(0.24, 0.31, 0.46), clamp(cirrusForward * 0.9 + sunPosCos * 0.35, 0.0, 1.0));

      vec3 cirrusCol = cirrusSunset * wSunset + cirrusDay * wDay + cirrusNight * wNight;
      float cirrusAlpha = clamp(cirrusDensity * 0.52, 0.0, 0.62);

      cloudLayerColor = cirrusCol;
      cloudLayerAlpha = cirrusAlpha;
      cloudOcclusion = max(cloudOcclusion, cirrusAlpha * 0.65);
    }

    // -- Lower Sunlit Cumulus Bands (altitude ~2.8 km) --
    float cumDist = shellDistance(elev, 2.8);
    vec2 cumUV = dir.xz * cumDist;
    float cumDensity = sampleCumulus(cumUV, uTime) * cloudMask;

    if (cumDensity > 0.002) {
      // Directional self-shadowing offset toward sun/moon
      vec2 sunStep = sunDir.xz * 2.4;
      float cumTowardSun = sampleCumulus(cumUV + sunStep, uTime);
      float lightDelta = max(cumTowardSun - cumDensity, 0.0);
      float transmittance = exp(-lightDelta * 3.6);
      float powder = 1.0 - exp(-cumDensity * 2.8);
      float litFactor = clamp(transmittance * (0.45 + 0.55 * powder), 0.0, 1.0);

      // Rim / silver-lining scatter near sun or moon
      float silverLining = hgPhase(cosTheta, 0.72) * (1.0 - cumDensity * 0.55);

      // Preset 0: Golden-orange sunset rim-lighting with warm violet-slate undersides
      vec3 cumSunsetShadow = vec3(0.22, 0.16, 0.27);
      vec3 cumSunsetLit = vec3(0.98, 0.56, 0.24);
      vec3 cumSunsetRim = vec3(1.0, 0.80, 0.38);
      vec3 cumSunset = mix(cumSunsetShadow, cumSunsetLit, litFactor);
      cumSunset += cumSunsetRim * clamp(silverLining * 0.65, 0.0, 0.95) * (0.35 + 0.65 * litFactor);

      // Preset 1: Crisp bright warm-white sunlit Mediterranean cumulus
      vec3 cumDayShadow = vec3(0.54, 0.64, 0.78);
      vec3 cumDayLit = vec3(1.0, 0.98, 0.94);
      vec3 cumDayRim = vec3(1.0, 0.99, 0.95);
      vec3 cumDay = mix(cumDayShadow, cumDayLit, litFactor);
      cumDay += cumDayRim * clamp(silverLining * 0.32, 0.0, 0.55);

      // Preset 2: Deep indigo-silver moonlit clouds
      vec3 cumNightShadow = vec3(0.022, 0.036, 0.075);
      vec3 cumNightLit = vec3(0.11, 0.16, 0.27);
      vec3 cumNightRim = vec3(0.44, 0.56, 0.78);
      vec3 cumNight = mix(cumNightShadow, cumNightLit, litFactor);
      cumNight += cumNightRim * clamp(silverLining * 0.52, 0.0, 0.70);

      vec3 cumCol = cumSunset * wSunset + cumDay * wDay + cumNight * wNight;

      // Subtle aerial perspective blending distant horizon clouds into atmospheric haze
      float distHaze = smoothstep(0.015, 0.18, elev);
      cumCol = mix(skyColor, cumCol, 0.45 + 0.55 * distHaze);

      float cumAlpha = clamp(cumDensity * 0.92, 0.0, 0.94);

      // Composite lower cumulus in front of upper cirrus
      cloudLayerColor = mix(cloudLayerColor, cumCol, cumAlpha);
      cloudLayerAlpha = cumAlpha + cloudLayerAlpha * (1.0 - cumAlpha);
      cloudOcclusion = clamp(max(cloudOcclusion, cumAlpha), 0.0, 1.0);
    }
  }

  // Composite sky + occluded celestial bodies + volumetric clouds
  vec3 finalColor = skyColor + celestialContrib * (1.0 - cloudOcclusion * 0.92);
  finalColor = mix(finalColor, cloudLayerColor, cloudLayerAlpha);

  // ---------------------------------------------------------------------------
  // 4. Below-Horizon Seamless Ocean & Distant-Hills Blend
  // ---------------------------------------------------------------------------
  if (elev < 0.0) {
    float belowBlend = smoothstep(0.0, -0.22, elev);
    vec3 sunsetOcean = vec3(0.08, 0.07, 0.11);
    vec3 dayOcean = vec3(0.07, 0.19, 0.34);
    vec3 nightOcean = vec3(0.008, 0.015, 0.035);
    vec3 oceanTone = sunsetOcean * wSunset + dayOcean * wDay + nightOcean * wNight;
    finalColor = mix(finalColor, oceanTone, belowBlend);
  }

  gl_FragColor = vec4(max(finalColor, vec3(0.0)), 1.0);
}
`;

function resolvePresetIndex(presetIndex) {
  if (typeof presetIndex !== 'number' || !Number.isFinite(presetIndex)) {
    return 0;
  }
  return Math.max(0, Math.min(2, presetIndex));
}

function applySunDirection(targetVec, sunDir, presetIndex) {
  if (sunDir && typeof sunDir.x === 'number' && typeof sunDir.y === 'number' && typeof sunDir.z === 'number') {
    targetVec.set(sunDir.x, sunDir.y, sunDir.z);
    if (targetVec.lengthSq() > 1e-6) {
      targetVec.normalize();
      return;
    }
  }
  const idx = Math.round(resolvePresetIndex(presetIndex));
  targetVec.copy(DEFAULT_SUN_DIRS[idx] || DEFAULT_SUN_DIRS[0]);
}

/**
 * Creates a hyper-realistic atmospheric sky dome with Rayleigh + Mie scattering,
 * solar/lunar disc & corona, twinkling starfield, and drifting Mediterranean clouds.
 *
 * @param {THREE.Scene} [scene] - Optional Three.js scene to attach the sky dome to.
 * @returns {{
 *   mesh: THREE.Mesh,
 *   update: (dt: number, presetIndex?: number, sunDir?: THREE.Vector3, cameraPos?: THREE.Vector3) => void,
 *   setPreset: (presetIndex: number, sunDir?: THREE.Vector3) => void
 * }}
 */
export function createHyperSky(scene) {
  const geometry = new THREE.SphereGeometry(2600, 48, 32);

  const uniforms = {
    uTime: { value: 0.0 },
    uSunDir: { value: DEFAULT_SUN_DIRS[0].clone() },
    uPreset: { value: 0.0 },
  };

  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'HyperSkyDome';
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;

  if (scene && typeof scene.add === 'function') {
    scene.add(mesh);
  }

  function setPreset(presetIndex, sunDir) {
    const resolved = resolvePresetIndex(presetIndex);
    uniforms.uPreset.value = resolved;
    applySunDirection(uniforms.uSunDir.value, sunDir, resolved);
  }

  function update(dt, presetIndex, sunDir, cameraPos) {
    const safeDt = (typeof dt === 'number' && Number.isFinite(dt))
      ? Math.max(0.0, Math.min(dt, 0.25))
      : 0.0;
    uniforms.uTime.value += safeDt;

    if (presetIndex !== undefined && presetIndex !== null) {
      uniforms.uPreset.value = resolvePresetIndex(presetIndex);
    }

    if (sunDir) {
      applySunDirection(uniforms.uSunDir.value, sunDir, uniforms.uPreset.value);
    }

    if (cameraPos && typeof cameraPos.x === 'number' && typeof cameraPos.y === 'number' && typeof cameraPos.z === 'number') {
      mesh.position.set(cameraPos.x, cameraPos.y, cameraPos.z);
    }
  }

  return {
    mesh,
    update,
    setPreset,
  };
}
