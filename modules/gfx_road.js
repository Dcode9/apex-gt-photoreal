import * as THREE from 'three';

const FALLBACK_WET_TEX = (() => {
  const data = new Uint8Array([90, 90, 90, 255]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
})();

const VERTEX_COMMON_PATCH = /* glsl */ `
#include <common>
varying vec3 vWorldPos;
varying vec2 vRoadUv;
`;

const VERTEX_WORLDPOS_PATCH = /* glsl */ `
#include <worldpos_vertex>
vec4 hrWorldPos = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  hrWorldPos = instanceMatrix * hrWorldPos;
#endif
hrWorldPos = modelMatrix * hrWorldPos;
vWorldPos = hrWorldPos.xyz;
vRoadUv = uv;
`;

const FRAGMENT_COMMON_PATCH = /* glsl */ `
#include <common>
uniform float uTime;
uniform float uWetness;
uniform float uSpeedKmh;
uniform float uCenterLineStyle;
uniform sampler2D uRoughnessWetMap;
uniform float uHasRoughnessWetMap;

varying vec3 vWorldPos;
varying vec2 vRoadUv;

// Precision-safe 2D hashes for Desktop & iOS Safari WebGL2
float hrHash21( vec2 p ) {
  p = fract( p * vec2( 123.34, 456.21 ) );
  p += dot( p, p + 45.32 );
  return fract( p.x * p.y );
}

vec2 hrHash22( vec2 p ) {
  vec3 p3 = fract( vec3( p.xyx ) * vec3( 0.1031, 0.1030, 0.0973 ) );
  p3 += dot( p3, p3.yzx + 33.33 );
  return fract( ( p3.xx + p3.yz ) * p3.zy );
}

float hrNoise( vec2 p ) {
  vec2 i = floor( p );
  vec2 f = fract( p );
  vec2 u = f * f * ( 3.0 - 2.0 * f );
  float a = hrHash21( i );
  float b = hrHash21( i + vec2( 1.0, 0.0 ) );
  float c = hrHash21( i + vec2( 0.0, 1.0 ) );
  float d = hrHash21( i + vec2( 1.0, 1.0 ) );
  return mix( mix( a, b, u.x ), mix( c, d, u.x ), u.y );
}

float hrFbm3( vec2 p ) {
  float v = 0.0;
  float amp = 0.5;
  mat2 rot = mat2( 0.80, 0.60, -0.60, 0.80 );
  for ( int i = 0; i < 3; i++ ) {
    v += amp * hrNoise( p );
    p = rot * p * 2.03 + vec2( 17.1, 31.7 );
    amp *= 0.5;
  }
  return v;
}

// Single tiled layer of animated concentric raindrop ripples; returns XZ normal gradient
vec2 hrRainRippleLayer( vec2 p, float time ) {
  vec2 cell = floor( p );
  vec2 local = fract( p );
  vec2 grad = vec2( 0.0 );

  for ( int y = -1; y <= 1; y++ ) {
    for ( int x = -1; x <= 1; x++ ) {
      vec2 nb = vec2( float( x ), float( y ) );
      vec2 rnd = hrHash22( cell + nb );
      vec2 center = nb + 0.18 + 0.64 * rnd;
      vec2 d = local - center;
      float dist = length( d );

      float phase = fract( time * ( 0.65 + 0.35 * rnd.x ) + rnd.y );
      float radius = phase * 0.72;
      float delta = dist - radius;
      float envelope = ( 1.0 - phase ) * ( 1.0 - phase ) * smoothstep( 0.0, 0.06, phase );
      float ringBand = exp( -delta * delta * 95.0 );
      float wave = cos( delta * 34.0 ) * ringBand * envelope;
      vec2 dir = d / max( dist, 0.001 );
      grad += dir * wave;
    }
  }
  return grad;
}
`;

const FRAGMENT_UV_PARS_PATCH = /* glsl */ `
#include <uv_pars_fragment>

// Anti-aliased stripe mask in road UV space
float hrStripeMask( float coord, float center, float halfWidth ) {
  float fw = clamp( fwidth( coord ), 0.0005, 0.02 );
  float dist = abs( coord - center );
  return 1.0 - smoothstep( halfWidth - fw, halfWidth + fw, dist );
}
`;

const FRAGMENT_MAP_PATCH = /* glsl */ `
#include <map_fragment>

// --- Hyper-Realistic Road Surface Evaluation ---
vec2 hrWorldXZ = vWorldPos.xz;
float hrCamDist = length( vWorldPos - cameraPosition );
float hrDetailFade = 1.0 - smoothstep( 18.0, 85.0, hrCamDist );
float hrMicroFade = 1.0 - smoothstep( 8.0, 42.0, hrCamDist );
float hrWet = clamp( uWetness, 0.0, 1.0 );

// 1. Multi-scale micro-aggregate asphalt grain (world-space)
float hrMacroVar = hrFbm3( hrWorldXZ * 0.14 );
float hrMedGrain = hrNoise( hrWorldXZ * 7.5 );
float hrFineGrain = hrNoise( hrWorldXZ * 34.0 );
float hrMicroGrit = hrHash21( floor( hrWorldXZ * 72.0 ) );
float hrAggregate = ( hrMedGrain - 0.5 ) * 0.14 * hrDetailFade
                  + ( hrFineGrain - 0.5 ) * 0.11 * hrMicroFade
                  + ( hrMicroGrit - 0.5 ) * 0.06 * hrMicroFade;

// Subtle mineral fleck sparkle in close-up aggregate
float hrFleck = smoothstep( 0.87, 0.99, hrFineGrain ) * hrMicroFade;
diffuseColor.rgb *= ( 0.90 + 0.20 * hrMacroVar + hrAggregate );
diffuseColor.rgb += vec3( 0.032, 0.033, 0.035 ) * hrFleck;

// 2. Dark rubber racing-line wear tracks along wheel paths (vRoadUv.x near 0.28 & 0.72)
float hrTrackJitter = ( hrNoise( vec2( vRoadUv.y * 0.35, 3.7 ) ) - 0.5 ) * 0.025;
float hrDxL = ( vRoadUv.x - ( 0.28 + hrTrackJitter ) ) / 0.105;
float hrDxR = ( vRoadUv.x - ( 0.72 + hrTrackJitter ) ) / 0.105;
float hrTrackL = exp( -( hrDxL * hrDxL ) );
float hrTrackR = exp( -( hrDxR * hrDxR ) );
float hrTrackNoise = 0.72 + 0.28 * hrNoise( vec2( vRoadUv.x * 16.0, vRoadUv.y * 0.6 ) );
float hrWearTrack = clamp( ( hrTrackL + hrTrackR ) * hrTrackNoise, 0.0, 1.0 );

// Subtle tar-seam cracks (longitudinal center seam + organic transverse/branched thermal cracks)
float hrSeamOffset = ( hrNoise( vec2( vRoadUv.y * 0.45, 11.3 ) ) - 0.5 ) * 0.008;
float hrCenterSeam = hrStripeMask( vRoadUv.x, 0.50 + hrSeamOffset, 0.0032 )
                   * smoothstep( 0.25, 0.75, hrNoise( vec2( vRoadUv.y * 0.9, 2.1 ) ) );
vec2 hrCrackWarp = vec2(
  hrNoise( hrWorldXZ * 0.55 + vec2( 4.2, 9.1 ) ),
  hrNoise( hrWorldXZ * 0.55 + vec2( 15.7, 2.8 ) )
) - 0.5;
float hrRidge = 1.0 - abs( hrNoise( hrWorldXZ * 0.48 + hrCrackWarp * 1.15 ) * 2.0 - 1.0 );
float hrBranchCrack = smoothstep( 0.968, 0.996, hrRidge ) * hrDetailFade;
float hrTarCrack = clamp( hrCenterSeam * 0.75 + hrBranchCrack * 0.85, 0.0, 1.0 );

// Apply rubber wear darkening and tar-seam bitumen color
diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 0.64, hrWearTrack * 0.62 );
diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.018, 0.019, 0.021 ), hrTarCrack * 0.82 );

// 3. Crisp, slightly weathered painted road markings in shader space
float hrShoulderL = hrStripeMask( vRoadUv.x, 0.052, 0.012 );
float hrShoulderR = hrStripeMask( vRoadUv.x, 0.948, 0.012 );
float hrShoulderMask = clamp( hrShoulderL + hrShoulderR, 0.0, 1.0 );

// Double amber/yellow center line (default) vs dashed white center line
float hrDoubleYellow = clamp(
  hrStripeMask( vRoadUv.x, 0.487, 0.0095 ) + hrStripeMask( vRoadUv.x, 0.513, 0.0095 ),
  0.0,
  1.0
);
float hrDashCycle = fract( vRoadUv.y * 0.5 );
float hrDashFw = clamp( fwidth( vRoadUv.y * 0.5 ), 0.001, 0.08 );
float hrDashSeg = smoothstep( 0.0, hrDashFw, hrDashCycle )
                * ( 1.0 - smoothstep( 0.44 - hrDashFw, 0.44 + hrDashFw, hrDashCycle ) );
float hrDashedWhite = hrStripeMask( vRoadUv.x, 0.50, 0.011 ) * hrDashSeg;

float hrUseDashed = step( 0.5, uCenterLineStyle );
float hrCenterYellowMask = hrDoubleYellow * ( 1.0 - hrUseDashed );
float hrCenterWhiteMask = hrDashedWhite * hrUseDashed;

// Weathering / micro-chipping so asphalt aggregate peeks through paint
float hrPaintChip = smoothstep( 0.18, 0.62, hrNoise( hrWorldXZ * 6.5 ) * 0.65 + hrFineGrain * 0.35 );
float hrPaintWear = ( 0.78 + 0.22 * hrPaintChip ) * ( 1.0 - hrWearTrack * 0.22 );
float hrWhitePaint = clamp( hrShoulderMask + hrCenterWhiteMask, 0.0, 1.0 ) * hrPaintWear;
float hrYellowPaint = hrCenterYellowMask * hrPaintWear;
float hrPaintTotal = clamp( hrWhitePaint + hrYellowPaint, 0.0, 1.0 );

vec3 hrWhitePaintCol = vec3( 0.76, 0.77, 0.75 );
vec3 hrYellowPaintCol = vec3( 0.78, 0.50, 0.06 );
diffuseColor.rgb = mix( diffuseColor.rgb, hrWhitePaintCol, hrWhitePaint * 0.92 );
diffuseColor.rgb = mix( diffuseColor.rgb, hrYellowPaintCol, hrYellowPaint * 0.92 );

// 4. Dynamic wet-weather puddles & damp asphalt darkening
float hrPuddleNoise = hrFbm3( hrWorldXZ * 0.075 + vec2( 3.1, 7.4 ) ) * 0.70
                    + hrNoise( hrWorldXZ * 0.24 + vec2( 11.2, 5.6 ) ) * 0.30;
// Slight water pooling bias along worn wheel ruts
float hrPuddleHeight = hrPuddleNoise - hrWearTrack * 0.09;
float hrPuddleThreshold = mix( 0.14, 0.66, hrWet );
float hrPuddleMask = smoothstep( hrPuddleThreshold - 0.08, hrPuddleThreshold + 0.04, 1.0 - hrPuddleHeight )
                   * smoothstep( 0.04, 0.22, hrWet );
float hrDampMask = hrWet * ( 1.0 - hrPuddleMask );

// Wet porous asphalt darkens noticeably; puddles add subtle cool water tint & depth
float hrPorosity = 1.0 - hrPaintTotal * 0.55;
diffuseColor.rgb *= mix( 1.0, 1.0 - 0.44 * hrPorosity, hrWet );
diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( 0.78, 0.82, 0.86 ), hrPuddleMask * 0.65 );
`;

const FRAGMENT_ROUGHNESS_PATCH = /* glsl */ `
#include <roughnessmap_fragment>

// Blend optional wet roughness texture when provided
if ( uHasRoughnessWetMap > 0.5 && hrWet > 0.001 ) {
  float hrWetTexRough = texture2D( uRoughnessWetMap, vRoadUv ).g;
  roughnessFactor = mix( roughnessFactor, hrWetTexRough, hrWet * 0.85 );
}

// Micro-aggregate roughness variation
roughnessFactor = clamp( roughnessFactor + hrAggregate * 0.32, 0.04, 1.0 );

// Rubber wear tracks have slight tire-polish sheen; tar cracks are glossier bitumen
roughnessFactor = mix( roughnessFactor, max( 0.34, roughnessFactor * 0.76 ), hrWearTrack * 0.55 );
roughnessFactor = mix( roughnessFactor, 0.30, hrTarCrack * 0.75 );

// Painted markings have semi-matte retroreflective roughness
roughnessFactor = mix( roughnessFactor, mix( 0.46, 0.22, hrWet ), hrPaintTotal * 0.70 );

// Non-puddle damp asphalt stays realistically damp; puddles become mirror-like (0.04)
roughnessFactor = mix( roughnessFactor, clamp( roughnessFactor * 0.52, 0.18, 0.48 ), hrDampMask * 0.80 );
roughnessFactor = mix( roughnessFactor, 0.04, hrPuddleMask );
`;

const FRAGMENT_NORMAL_PATCH = /* glsl */ `
vec3 hrBaseNormal = normal;
#include <normal_fragment_maps>

// Procedural world-space micro-aggregate & tar-crack normal perturbation
float hrEps = 0.015;
float hrGx = hrNoise( ( hrWorldXZ + vec2( hrEps, 0.0 ) ) * 34.0 ) - hrFineGrain;
float hrGz = hrNoise( ( hrWorldXZ + vec2( 0.0, hrEps ) ) * 34.0 ) - hrFineGrain;
vec2 hrMicroGrad = vec2( hrGx, hrGz ) * ( 1.85 * hrMicroFade * ( 1.0 - hrPuddleMask * 0.92 ) );

float hrCrackGradX = ( hrNoise( ( hrWorldXZ + vec2( 0.04, 0.0 ) ) * 0.48 + hrCrackWarp * 1.15 ) - 0.5 ) * hrTarCrack * 0.35;
vec3 hrWorldPerturb = vec3( hrMicroGrad.x + hrCrackGradX, 0.0, hrMicroGrad.y );

// Smooth coarse normal slightly in rubber wear tracks and flatten inside mirror puddles
normal = normalize( mix( normal, hrBaseNormal, hrWearTrack * 0.22 ) );
normal = normalize( mix( normal, hrBaseNormal, hrPuddleMask * 0.94 ) );

// Animated concentric raindrop ripples inside wet puddles
float hrRippleFade = 1.0 - smoothstep( 12.0, 58.0, hrCamDist );
if ( hrPuddleMask > 0.01 && hrWet > 0.05 && hrRippleFade > 0.01 ) {
  vec2 hrRip1 = hrRainRippleLayer( hrWorldXZ * 1.45, uTime );
  vec2 hrRip2 = hrRainRippleLayer( hrWorldXZ * 2.15 + vec2( 19.3, 7.1 ), uTime * 1.17 + 13.7 );
  vec2 hrRipGrad = ( hrRip1 + hrRip2 * 0.72 ) * ( 0.22 * hrPuddleMask * hrWet * hrRippleFade );
  hrWorldPerturb.xz += hrRipGrad;
}

vec3 hrViewPerturb = mat3( viewMatrix ) * hrWorldPerturb;
normal = normalize( normal + hrViewPerturb );
`;

/**
 * Creates a hyper-realistic PBR road material with procedural GLSL enhancements
 * compatible with Three.js r170 MeshStandardMaterial on Desktop & iOS Safari WebGL2.
 *
 * @param {object} textures
 * @param {THREE.Texture} [textures.asphaltAlbedo]
 * @param {THREE.Texture} [textures.asphaltNormal]
 * @param {THREE.Texture} [textures.asphaltRoughDry]
 * @param {THREE.Texture} [textures.asphaltRoughWet]
 * @returns {{ material: THREE.MeshStandardMaterial, uniforms: Record<string, { value: any }> }}
 */
export function createHyperRoadMaterial(textures = {}) {
  const {
    asphaltAlbedo = null,
    asphaltNormal = null,
    asphaltRoughDry = null,
    asphaltRoughWet = null,
  } = textures;

  const uniforms = {
    uTime: { value: 0 },
    uWetness: { value: 0 },
    uSpeedKmh: { value: 0 },
    uCenterLineStyle: { value: 0 }, // 0 = double yellow/amber, 1 = dashed white
    uRoughnessWetMap: { value: asphaltRoughWet || FALLBACK_WET_TEX },
    uHasRoughnessWetMap: { value: asphaltRoughWet ? 1.0 : 0.0 },
  };

  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: asphaltAlbedo,
    normalMap: asphaltNormal,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: asphaltRoughDry,
    roughness: 1.0,
    metalness: 0.08,
    envMapIntensity: 1.4,
  });

  material.customProgramCacheKey = () => 'hyper-road-pbr-v1';

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uWetness = uniforms.uWetness;
    shader.uniforms.uSpeedKmh = uniforms.uSpeedKmh;
    shader.uniforms.uCenterLineStyle = uniforms.uCenterLineStyle;
    shader.uniforms.uRoughnessWetMap = uniforms.uRoughnessWetMap;
    shader.uniforms.uHasRoughnessWetMap = uniforms.uHasRoughnessWetMap;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', VERTEX_COMMON_PATCH)
      .replace('#include <worldpos_vertex>', VERTEX_WORLDPOS_PATCH);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', FRAGMENT_COMMON_PATCH)
      .replace('#include <uv_pars_fragment>', FRAGMENT_UV_PARS_PATCH)
      .replace('#include <map_fragment>', FRAGMENT_MAP_PATCH)
      .replace('#include <roughnessmap_fragment>', FRAGMENT_ROUGHNESS_PATCH)
      .replace('#include <normal_fragment_maps>', FRAGMENT_NORMAL_PATCH);
  };

  material.userData.roadUniforms = uniforms;
  return { material, uniforms };
}

/**
 * Updates animated road shader uniforms each frame.
 *
 * @param {Record<string, { value: any }>} uniforms
 * @param {number} dt Delta time in seconds
 * @param {number} wetness Wetness factor in [0, 1]
 * @param {number} [speedKmh=0] Current vehicle speed in km/h
 */
export function updateRoadUniforms(uniforms, dt, wetness, speedKmh = 0) {
  if (!uniforms) return;

  const safeDt = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.1) : 0;
  if (uniforms.uTime) {
    uniforms.uTime.value = (uniforms.uTime.value + safeDt) % 10000.0;
  }

  if (uniforms.uWetness && Number.isFinite(wetness)) {
    uniforms.uWetness.value = Math.min(Math.max(wetness, 0), 1);
  }

  if (uniforms.uSpeedKmh && Number.isFinite(speedKmh)) {
    uniforms.uSpeedKmh.value = Math.max(0, speedKmh);
  }
}
