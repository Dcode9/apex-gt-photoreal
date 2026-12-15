import * as THREE from 'three';

/**
 * Creates a fallback tiled normal DataTexture in case no external normal map is supplied.
 */
function createFallbackWaterNormals() {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  const twoPi = Math.PI * 2.0;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * twoPi;
      const v = (y / size) * twoPi;
      const dx =
        Math.cos(u * 2.0 + v) * 0.35 +
        Math.cos(u * 5.0 - v * 3.0) * 0.2;
      const dy =
        Math.sin(v * 2.0 - u) * 0.35 +
        Math.sin(v * 5.0 + u * 2.0) * 0.2;
      const dz = 1.0;
      const invLen = 1.0 / Math.hypot(dx, dy, dz);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

const OCEAN_VERTEX_SHADER = /* glsl */ `
uniform float uTime;
uniform vec3 uCameraPos;

varying vec3 vWorldPos;
varying vec3 vSwellNormal;
varying float vWaveHeight;
varying float vCrestFactor;

void main() {
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vec2 wp = worldPosition.xz;

  // Attenuate vertex swell smoothly toward the far horizon to keep the edge flat
  float distToCam = length(wp - uCameraPos.xz);
  float swellFade = 1.0 - smoothstep(380.0, 2200.0, distToCam);

  // Layered Mediterranean swell components (world-space)
  float p1 = dot(wp, vec2(0.032, 0.019)) + uTime * 0.85;
  float p2 = dot(wp, vec2(-0.021, 0.041)) + uTime * 1.12;
  float p3 = dot(wp, vec2(0.055, -0.048)) + uTime * 1.48;

  float a1 = 0.24 * swellFade;
  float a2 = 0.16 * swellFade;
  float a3 = 0.08 * swellFade;

  float h1 = sin(p1) * a1;
  float h2 = sin(p2) * a2;
  float h3 = sin(p3) * a3;
  float totalHeight = h1 + h2 + h3;

  // Analytical partial derivatives for smooth swell normal
  float dhdx = cos(p1) * (0.032 * a1) + cos(p2) * (-0.021 * a2) + cos(p3) * (0.055 * a3);
  float dhdz = cos(p1) * (0.019 * a1) + cos(p2) * (0.041 * a2) + cos(p3) * (-0.048 * a3);

  worldPosition.y += totalHeight;

  vWorldPos = worldPosition.xyz;
  vSwellNormal = normalize(vec3(-dhdx, 1.0, -dhdz));
  vWaveHeight = totalHeight;
  vCrestFactor = clamp((totalHeight + 0.12) * 1.85, 0.0, 1.0) * swellFade;

  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
`;

const OCEAN_FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D uWaterNormals;
uniform float uTime;
uniform vec3 uSunDir;
uniform float uPreset;
uniform vec3 uCameraPos;

varying vec3 vWorldPos;
varying vec3 vSwellNormal;
varying float vWaveHeight;
varying float vCrestFactor;

const float PI = 3.14159265359;

// Unpack tangent-space normal map (XY in plane, Z up) to world XZ + Y-up
vec3 unpackOceanNormal(vec3 mapSample, float strength) {
  vec3 n = mapSample * 2.0 - 1.0;
  return normalize(vec3(n.x * strength, max(n.z, 0.15), n.y * strength));
}

// Trowbridge-Reitz GGX normal distribution function
float distributionGGX(float nDotH, float roughness) {
  float a = roughness * roughness;
  float a2 = a * a;
  float denom = (nDotH * nDotH) * (a2 - 1.0) + 1.0;
  return a2 / max(PI * denom * denom, 1e-4);
}

// Preset palette lookup with smooth interpolation between Sunset (0), Daylight (1), Midnight (2)
void getPresetPalette(
  float presetVal,
  out vec3 deepCol,
  out vec3 shallowCol,
  out vec3 skyZenith,
  out vec3 skyHorizon,
  out vec3 sunSpecCol,
  out vec3 sheenCol,
  out vec3 foamCol,
  out float specScale,
  out float sheenScale,
  out float fogDist
) {
  float p = clamp(presetVal, 0.0, 2.0);
  float wDay = smoothstep(0.0, 1.0, p) * (1.0 - smoothstep(1.0, 2.0, p));
  float wNight = smoothstep(1.0, 2.0, p);
  float wSunset = max(0.0, 1.0 - wDay - wNight);

  // Preset 0: Tyrrhenian Sunset (warm golden path, cobalt depths, emerald-teal grazing)
  vec3 deep0 = vec3(0.008, 0.038, 0.095);
  vec3 shallow0 = vec3(0.025, 0.195, 0.215);
  vec3 zenith0 = vec3(0.11, 0.19, 0.34);
  vec3 horizon0 = vec3(0.68, 0.41, 0.26);
  vec3 sun0 = vec3(1.0, 0.72, 0.38);
  vec3 sheen0 = vec3(1.0, 0.56, 0.24);
  vec3 foam0 = vec3(0.95, 0.84, 0.74);

  // Preset 1: Bright Mediterranean Daylight (rich cobalt, luminous turquoise-emerald)
  vec3 deep1 = vec3(0.006, 0.055, 0.165);
  vec3 shallow1 = vec3(0.018, 0.310, 0.340);
  vec3 zenith1 = vec3(0.16, 0.44, 0.78);
  vec3 horizon1 = vec3(0.54, 0.71, 0.85);
  vec3 sun1 = vec3(1.0, 0.97, 0.90);
  vec3 sheen1 = vec3(0.88, 0.96, 1.0);
  vec3 foam1 = vec3(0.96, 0.98, 1.0);

  // Preset 2: Silver Moonlit Midnight (ink-navy depths, cool teal sheen, silver path)
  vec3 deep2 = vec3(0.003, 0.010, 0.028);
  vec3 shallow2 = vec3(0.010, 0.042, 0.072);
  vec3 zenith2 = vec3(0.012, 0.024, 0.062);
  vec3 horizon2 = vec3(0.022, 0.042, 0.095);
  vec3 sun2 = vec3(0.66, 0.80, 1.0);
  vec3 sheen2 = vec3(0.42, 0.58, 0.88);
  vec3 foam2 = vec3(0.42, 0.52, 0.68);

  deepCol = deep0 * wSunset + deep1 * wDay + deep2 * wNight;
  shallowCol = shallow0 * wSunset + shallow1 * wDay + shallow2 * wNight;
  skyZenith = zenith0 * wSunset + zenith1 * wDay + zenith2 * wNight;
  skyHorizon = horizon0 * wSunset + horizon1 * wDay + horizon2 * wNight;
  sunSpecCol = sun0 * wSunset + sun1 * wDay + sun2 * wNight;
  sheenCol = sheen0 * wSunset + sheen1 * wDay + sheen2 * wNight;
  foamCol = foam0 * wSunset + foam1 * wDay + foam2 * wNight;

  specScale = 3.2 * wSunset + 2.8 * wDay + 1.9 * wNight;
  sheenScale = 0.85 * wSunset + 0.32 * wDay + 0.48 * wNight;
  fogDist = 2350.0 * wSunset + 2600.0 * wDay + 1850.0 * wNight;
}

void main() {
  vec3 viewVec = uCameraPos - vWorldPos;
  float dist = length(viewVec);
  vec3 V = viewVec / max(dist, 1e-4);
  vec3 L = normalize(uSunDir);

  // Distance attenuation for normal ripples to keep distant water silky and alias-free
  float detailFade = 1.0 - smoothstep(140.0, 1800.0, dist);
  float microFade = 1.0 - smoothstep(45.0, 520.0, dist);

  // Dual-scrolling normal-map wave ripples at two orthogonal scales and speeds
  vec2 uvA = vWorldPos.xz * 0.0185 + vec2(uTime * 0.034, uTime * 0.016);
  vec2 uvB = vec2(vWorldPos.z, -vWorldPos.x) * 0.043 + vec2(-uTime * 0.028, uTime * 0.041);
  // Fine micro-glitter ripple layer at close-to-mid range
  vec2 uvC = vWorldPos.xz * 0.115 + vec2(uTime * 0.052, -uTime * 0.046);

  vec3 mapA = texture2D(uWaterNormals, uvA).rgb;
  vec3 mapB = texture2D(uWaterNormals, uvB).rgb;
  vec3 mapC = texture2D(uWaterNormals, uvC).rgb;

  float rippleStrengthA = mix(0.16, 0.58, detailFade);
  float rippleStrengthB = mix(0.10, 0.46, detailFade);
  float rippleStrengthC = 0.26 * microFade;

  vec3 nA = unpackOceanNormal(mapA, rippleStrengthA);
  vec3 nB = unpackOceanNormal(mapB, rippleStrengthB);
  vec3 nC = unpackOceanNormal(mapC, rippleStrengthC);

  // Combine vertex swell with dual-scrolling ripples (Reoriented-style XZ blend)
  vec3 N = normalize(vec3(
    vSwellNormal.x + nA.x + nB.x + nC.x,
    max(vSwellNormal.y * (nA.y + nB.y) * 0.5, 0.25),
    vSwellNormal.z + nA.z + nB.z + nC.z
  ));

  // Slightly crisper normal strictly for sparkle breakup along the sun path
  vec3 sparkleN = normalize(vec3(
    N.x + (nB.x - nA.x) * 0.35 + nC.x * 0.45,
    max(N.y, 0.2),
    N.z + (nB.z - nA.z) * 0.35 + nC.z * 0.45
  ));

  vec3 deepCol;
  vec3 shallowCol;
  vec3 skyZenith;
  vec3 skyHorizon;
  vec3 sunSpecCol;
  vec3 sheenCol;
  vec3 foamCol;
  float specScale;
  float sheenScale;
  float fogDist;

  getPresetPalette(
    uPreset,
    deepCol,
    shallowCol,
    skyZenith,
    skyHorizon,
    sunSpecCol,
    sheenCol,
    foamCol,
    specScale,
    sheenScale,
    fogDist
  );

  float nDotV = clamp(dot(N, V), 0.001, 1.0);
  float nDotL = clamp(dot(N, L), 0.0, 1.0);

  // Tyrrhenian water body: deep cobalt at steep angles, turquoise-emerald at grazing angles
  float angleMix = pow(clamp(1.0 - nDotV, 0.0, 1.0), 1.65);
  vec3 waterBody = mix(deepCol, shallowCol, angleMix * 0.78);

  // Subtle subsurface turquoise-emerald glow through sunlit wave crests
  float sunBackscatter = pow(clamp(dot(V, -L), 0.0, 1.0), 3.5);
  float sssMask = (0.35 + 0.65 * vCrestFactor) * (0.3 + 0.7 * sunBackscatter) * max(L.y + 0.15, 0.0);
  waterBody += shallowCol * sssMask * 0.42;

  // Diffuse sun bounce modulated by wave orientation
  waterBody *= (0.72 + 0.38 * nDotL);

  // Crisp Schlick Fresnel sky reflection (F0 = 0.02 for seawater)
  float fresnel = 0.02 + 0.98 * pow(clamp(1.0 - nDotV, 0.0, 1.0), 5.0);
  fresnel = clamp(fresnel, 0.02, 0.96);

  vec3 R = reflect(-V, N);
  float skyElev = clamp(R.y, 0.0, 1.0);
  vec3 skyRefl = mix(skyHorizon, skyZenith, pow(skyElev, 0.55));

  // Warm atmospheric sun glow reflected near the horizon
  float reflSunAlign = clamp(dot(normalize(R), L), 0.0, 1.0);
  skyRefl += sheenCol * pow(reflSunAlign, 6.0) * (0.45 + 0.55 * (1.0 - skyElev)) * sheenScale;

  vec3 col = mix(waterBody, skyRefl, fresnel);

  // Photorealistic GGX specular sun glitter path + wide golden/silver sheen
  float sunVisible = smoothstep(-0.04, 0.12, L.y);
  vec3 H = normalize(L + V);
  float nDotH = clamp(dot(sparkleN, H), 0.0, 1.0);
  float smoothNDotH = clamp(dot(N, H), 0.0, 1.0);

  // Crisp GGX sparkle lobe
  float roughSharp = mix(0.032, 0.068, 1.0 - detailFade);
  float ggxSharp = distributionGGX(nDotH, roughSharp);
  // High-frequency wave facet shimmer mask
  float facetShimmer = smoothstep(0.46, 0.88, (mapA.r + mapB.g) * 0.5 + 0.12 * mapC.b);
  float glitter = ggxSharp * (0.28 + 1.15 * facetShimmer) * (0.25 + 0.75 * fresnel);
  glitter = min(glitter, 18.0);

  // Wide sunset/daylight/moonlight path sheen across wave slopes
  float ggxBroad = distributionGGX(smoothNDotH, 0.24);
  float pathSheen = ggxBroad * sheenScale * (0.35 + 0.65 * fresnel);

  // Distance attenuation on specular to prevent horizon banding
  float specHorizonFade = 1.0 - smoothstep(1400.0, 3200.0, dist);
  col += sunSpecCol * glitter * specScale * 0.085 * sunVisible * specHorizonFade;
  col += sheenCol * pathSheen * 0.55 * sunVisible * specHorizonFade;

  // Subtle animated whitecap/foam hints on wave crests and steep ripple ridges
  float slopeSteepness = clamp(1.0 - N.y, 0.0, 1.0);
  float foamNoise = mapA.b * 0.5 + mapB.r * 0.35 + mapC.g * 0.15;
  float crestMask = smoothstep(0.56, 0.92, vCrestFactor + slopeSteepness * 1.45);
  float foamPattern = smoothstep(0.62, 0.84, foamNoise * 0.72 + crestMask * 0.55);
  float foamFade = 1.0 - smoothstep(110.0, 620.0, dist);
  float foamAmount = foamPattern * crestMask * foamFade * 0.32;
  col = mix(col, foamCol * (0.65 + 0.35 * nDotL), foamAmount);

  // Smooth distance horizon blending into the sky color (zero harsh plane edge)
  vec3 viewDir = normalize(vWorldPos - uCameraPos);
  float sunHorizAlign = clamp(dot(viewDir, L), 0.0, 1.0);
  vec3 horizonTarget = skyHorizon + sheenCol * pow(sunHorizAlign, 5.0) * 0.32 * sheenScale;

  float expFog = 1.0 - exp(-pow(dist / fogDist, 1.85));
  float edgeFade = smoothstep(2100.0, 3350.0, dist);
  float horizonBlend = clamp(max(expFog, edgeFade), 0.0, 1.0);

  col = mix(col, horizonTarget, horizonBlend);

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/**
 * Builds the hyper-realistic Mediterranean ocean mesh and update controller.
 *
 * @param {THREE.Scene | null | undefined} scene - Target Three.js scene.
 * @param {THREE.Texture | null | undefined} waterNormalsTex - Tiling normal map for wave ripples.
 * @returns {{ mesh: THREE.Mesh, update: (dt: number, sunDir?: THREE.Vector3, presetIndex?: number, cameraPos?: THREE.Vector3) => void }}
 */
export function createHyperOcean(scene, waterNormalsTex) {
  let normalMap = waterNormalsTex;
  if (normalMap) {
    normalMap.wrapS = THREE.RepeatWrapping;
    normalMap.wrapT = THREE.RepeatWrapping;
  } else {
    normalMap = createFallbackWaterNormals();
  }

  const geometry = new THREE.PlaneGeometry(7000, 7000, 64, 64);

  const uniforms = {
    uWaterNormals: { value: normalMap },
    uTime: { value: 0.0 },
    uSunDir: { value: new THREE.Vector3(-120, 32, -110).normalize() },
    uPreset: { value: 0.0 },
    uCameraPos: { value: new THREE.Vector3(0, 6, 0) }
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: OCEAN_VERTEX_SHADER,
    fragmentShader: OCEAN_FRAGMENT_SHADER,
    side: THREE.FrontSide,
    depthWrite: true,
    transparent: false
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'HyperMediterraneanOcean';
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, -1.2, 0);
  mesh.frustumCulled = false;

  if (scene) {
    scene.add(mesh);
  }

  const tempSun = new THREE.Vector3();

  function update(dt, sunDir, presetIndex, cameraPos) {
    const safeDt = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.1) : 0.016;
    uniforms.uTime.value += safeDt;

    if (sunDir) {
      tempSun.copy(sunDir);
      if (tempSun.lengthSq() > 1e-6) {
        uniforms.uSunDir.value.copy(tempSun.normalize());
      }
    }

    if (typeof presetIndex === 'number' && Number.isFinite(presetIndex)) {
      uniforms.uPreset.value = THREE.MathUtils.clamp(presetIndex, 0, 2);
    }

    if (cameraPos) {
      uniforms.uCameraPos.value.copy(cameraPos);
    }
  }

  return { mesh, update };
}
