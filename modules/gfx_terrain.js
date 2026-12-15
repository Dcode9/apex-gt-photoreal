import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Deterministic Seeded PRNG & Procedural 3D Noise Helpers
// ---------------------------------------------------------------------------

function createSeededRandom(seed) {
  let state = seed >>> 0;
  return function rand() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash3(ix, iy, iz) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(iz, 2147483647);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function valueNoise3D(x, y, z) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;

  const ux = fx * fx * (3.0 - 2.0 * fx);
  const uy = fy * fy * (3.0 - 2.0 * fy);
  const uz = fz * fz * (3.0 - 2.0 * fz);

  const n000 = hash3(ix, iy, iz);
  const n100 = hash3(ix + 1, iy, iz);
  const n010 = hash3(ix, iy + 1, iz);
  const n110 = hash3(ix + 1, iy + 1, iz);
  const n001 = hash3(ix, iy, iz + 1);
  const n101 = hash3(ix + 1, iy, iz + 1);
  const n011 = hash3(ix, iy + 1, iz + 1);
  const n111 = hash3(ix + 1, iy + 1, iz + 1);

  const nx00 = n000 + (n100 - n000) * ux;
  const nx10 = n010 + (n110 - n010) * ux;
  const nx01 = n001 + (n101 - n001) * ux;
  const nx11 = n011 + (n111 - n011) * ux;

  const nxy0 = nx00 + (nx10 - nx00) * uy;
  const nxy1 = nx01 + (nx11 - nx01) * uy;

  return nxy0 + (nxy1 - nxy0) * uz;
}

function fbm3D(x, y, z, octaves = 4) {
  let value = 0.0;
  let amp = 0.5;
  let freq = 1.0;
  for (let i = 0; i < octaves; i++) {
    value += amp * (valueNoise3D(x * freq, y * freq, z * freq) * 2.0 - 1.0);
    freq *= 2.07;
    amp *= 0.5;
  }
  return value;
}

function ridgedFbm3D(x, y, z, octaves = 4) {
  let value = 0.0;
  let amp = 0.55;
  let freq = 1.0;
  let weight = 1.0;
  for (let i = 0; i < octaves; i++) {
    let n = 1.0 - Math.abs(valueNoise3D(x * freq, y * freq, z * freq) * 2.0 - 1.0);
    n = n * n * weight;
    weight = Math.min(1.0, Math.max(0.15, n * 1.6));
    value += n * amp;
    freq *= 2.13;
    amp *= 0.48;
  }
  return value;
}

function ensureRepeatTexture(tex, fallbackColorHex, isColor) {
  if (tex) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }
  const data = new Uint8Array(4);
  if (isColor) {
    const c = new THREE.Color(fallbackColorHex);
    data[0] = Math.round(c.r * 255);
    data[1] = Math.round(c.g * 255);
    data[2] = Math.round(c.b * 255);
    data[3] = 255;
  } else {
    // Neutral flat tangent-space normal (0.5, 0.5, 1.0)
    data[0] = 128;
    data[1] = 128;
    data[2] = 255;
    data[3] = 255;
  }
  const fallback = new THREE.DataTexture(data, 1, 1);
  fallback.wrapS = THREE.RepeatWrapping;
  fallback.wrapT = THREE.RepeatWrapping;
  if (isColor) fallback.colorSpace = THREE.SRGBColorSpace;
  fallback.needsUpdate = true;
  return fallback;
}

// ---------------------------------------------------------------------------
// 1. Hyper-Realistic Triplanar Mediterranean Terrain Material
// ---------------------------------------------------------------------------

/**
 * Creates a Three.js r170 MeshStandardMaterial enhanced via onBeforeCompile
 * with world-space triplanar limestone rock projection, dual-scale non-tiling
 * Mediterranean dry-summer grass & wild herb micro-variation, wet coastal
 * pebble/sand transition near sea level, and sun-bleached karst ridges.
 *
 * Compatible with Three.js r170 MeshStandardMaterial and iOS Safari WebGL2.
 *
 * @param {{ grassAlbedo?: THREE.Texture, grassNormal?: THREE.Texture, rockAlbedo?: THREE.Texture, rockNormal?: THREE.Texture }} textures
 * @returns {THREE.MeshStandardMaterial}
 */
export function createHyperTerrainMaterial(textures = {}) {
  const grassAlbedo = ensureRepeatTexture(textures.grassAlbedo, 0x5d6e43, true);
  const grassNormal = ensureRepeatTexture(textures.grassNormal, 0x8080ff, false);
  const rockAlbedo = ensureRepeatTexture(textures.rockAlbedo, 0x9e9280, true);
  const rockNormal = ensureRepeatTexture(textures.rockNormal, 0x8080ff, false);

  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.0,
    vertexColors: false
  });

  material.customProgramCacheKey = () => 'apex_hyper_terrain_triplanar_r170_v1';

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGrassAlbedo = { value: grassAlbedo };
    shader.uniforms.uGrassNormal = { value: grassNormal };
    shader.uniforms.uRockAlbedo = { value: rockAlbedo };
    shader.uniforms.uRockNormal = { value: rockNormal };

    // --- Vertex Shader Injection ---
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
varying vec3 vTerrainWorldPos;
varying vec3 vTerrainWorldNormal;`
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
vec4 terrainWp = modelMatrix * vec4( transformed, 1.0 );
vTerrainWorldPos = terrainWp.xyz;
vTerrainWorldNormal = normalize( mat3( modelMatrix ) * objectNormal );`
    );

    // --- Fragment Shader Injection ---
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
uniform sampler2D uGrassAlbedo;
uniform sampler2D uGrassNormal;
uniform sampler2D uRockAlbedo;
uniform sampler2D uRockNormal;

varying vec3 vTerrainWorldPos;
varying vec3 vTerrainWorldNormal;

// Precision-safe hash without sin() for iOS Safari WebGL2
float terrainHash21( vec2 p ) {
  vec3 p3 = fract( vec3( p.xyx ) * 0.1031 );
  p3 += dot( p3, p3.yzx + 33.33 );
  return fract( ( p3.x + p3.y ) * p3.z );
}

float terrainNoise2D( vec2 p ) {
  vec2 i = floor( p );
  vec2 f = fract( p );
  vec2 u = f * f * ( 3.0 - 2.0 * f );
  float a = terrainHash21( i );
  float b = terrainHash21( i + vec2( 1.0, 0.0 ) );
  float c = terrainHash21( i + vec2( 0.0, 1.0 ) );
  float d = terrainHash21( i + vec2( 1.0, 1.0 ) );
  return mix( mix( a, b, u.x ), mix( c, d, u.x ), u.y );
}

float terrainFbm( vec2 p ) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2( 0.80, -0.60, 0.60, 0.80 );
  for ( int i = 0; i < 3; i++ ) {
    v += a * terrainNoise2D( p );
    p = rot * p * 2.04 + vec2( 17.3, 9.7 );
    a *= 0.5;
  }
  return v;
}

vec3 sampleTriplanarAlbedo( sampler2D tex, vec3 wp, vec3 triW, float scale ) {
  vec3 cx = texture2D( tex, wp.zy * scale ).rgb;
  vec3 cy = texture2D( tex, wp.xz * scale ).rgb;
  vec3 cz = texture2D( tex, wp.xy * scale ).rgb;
  return cx * triW.x + cy * triW.y + cz * triW.z;
}

vec3 sampleTriplanarWorldNormal( sampler2D tex, vec3 wp, vec3 wn, vec3 triW, float scale, float strength ) {
  vec3 tx = ( texture2D( tex, wp.zy * scale ).xyz * 2.0 - 1.0 ) * vec3( strength, strength, 1.0 );
  vec3 ty = ( texture2D( tex, wp.xz * scale ).xyz * 2.0 - 1.0 ) * vec3( strength, strength, 1.0 );
  vec3 tz = ( texture2D( tex, wp.xy * scale ).xyz * 2.0 - 1.0 ) * vec3( strength, strength, 1.0 );

  // Whiteout world-space normal blending (hemisphere-safe on all cliff orientations)
  vec3 nx = vec3( wn.x, wn.y + tx.y, wn.z + tx.x );
  vec3 ny = vec3( wn.x + ty.x, wn.y, wn.z + ty.y );
  vec3 nz = vec3( wn.x + tz.x, wn.y + tz.y, wn.z );

  return normalize( nx * triW.x + ny * triW.y + nz * triW.z );
}`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
vec3 tWp = vTerrainWorldPos;
vec3 tWn = normalize( vTerrainWorldNormal );

// Triplanar projection weights (sharp enough to prevent vertical cliff stretching)
vec3 tTriW = pow( max( abs( tWn ), vec3( 0.0001 ) ), vec3( 4.5 ) );
tTriW /= ( tTriW.x + tTriW.y + tTriW.z );

// Procedural macro & micro noise for organic variation
float tMacroNoise = terrainFbm( tWp.xz * 0.011 );
float tMicroNoise = terrainNoise2D( tWp.xz * 0.16 );
float tHerbPatch = terrainFbm( tWp.xz * 0.048 + vec2( 11.4, 23.8 ) );

// 1) Flat/gentle slopes (normal.y > 0.72): dual-scale non-tiling Mediterranean dry-summer grass & wild herbs
mat2 tGrassRot = mat2( 0.80, -0.60, 0.60, 0.80 );
vec2 tGrassUvNear = tWp.xz * 0.075;
vec2 tGrassUvFar = ( tGrassRot * tWp.xz ) * 0.019 + vec2( 3.7, 8.2 );
vec3 tGrassNear = texture2D( uGrassAlbedo, tGrassUvNear ).rgb;
vec3 tGrassFar = texture2D( uGrassAlbedo, tGrassUvFar ).rgb;
vec3 tGrassCol = mix( tGrassNear, tGrassFar, 0.42 + 0.16 * tMacroNoise );

// Warm dry-summer Mediterranean olive/sage/ochre herb variation
vec3 tDryStraw = vec3( 0.34, 0.29, 0.15 );
vec3 tWildHerb = vec3( 0.14, 0.21, 0.10 );
vec3 tWarmSoil = vec3( 0.26, 0.21, 0.14 );
tGrassCol = mix( tGrassCol * vec3( 0.96, 0.94, 0.78 ), tDryStraw, smoothstep( 0.48, 0.82, tMacroNoise ) * 0.42 );
tGrassCol = mix( tGrassCol, tWildHerb, smoothstep( 0.56, 0.84, tHerbPatch ) * 0.36 );
tGrassCol = mix( tGrassCol, tWarmSoil, smoothstep( 0.68, 0.92, tMicroNoise ) * 0.18 );

// 2) Steep slopes (normal.y <= 0.72): world-space triplanar stratified Amalfi limestone/travertine cliff rock
vec3 tRockNear = sampleTriplanarAlbedo( uRockAlbedo, tWp, tTriW, 0.055 );
vec3 tRockFar = sampleTriplanarAlbedo( uRockAlbedo, tWp, tTriW, 0.014 );
vec3 tRockCol = mix( tRockNear, tRockFar, 0.38 );

// Stratified horizontal/gently dipping limestone beds
float tStrataWarp = terrainFbm( vec2( tWp.x * 0.018 + tWp.z * 0.014, tWp.y * 0.03 ) ) * 4.2;
float tStrataCoord = tWp.y * 0.42 + tStrataWarp;
float tStrataBand = sin( tStrataCoord * 3.14159 ) * 0.5 + 0.5;
float tFineLedge = terrainNoise2D( vec2( tWp.y * 1.35 + tStrataWarp * 0.6, ( tWp.x + tWp.z ) * 0.05 ) );
float tCrevice = smoothstep( 0.18, 0.02, abs( fract( tStrataCoord * 0.5 ) - 0.5 ) );

vec3 tTravertineLight = vec3( 0.58, 0.52, 0.43 );
vec3 tLimestoneWarm = vec3( 0.42, 0.36, 0.29 );
vec3 tFissureDark = vec3( 0.16, 0.14, 0.12 );
vec3 tStrataTint = mix( tLimestoneWarm, tTravertineLight, smoothstep( 0.25, 0.80, tStrataBand * 0.7 + tFineLedge * 0.3 ) );
tRockCol = mix( tRockCol * 1.08, tRockCol * tStrataTint * 2.15, 0.68 );
tRockCol = mix( tRockCol, tFissureDark, tCrevice * 0.38 );

// Slope blend centered around normal.y = 0.72 with natural scree/erosion break-up
float tSlopeThreshold = 0.72 + ( tMacroNoise - 0.5 ) * 0.07;
float tGrassMask = smoothstep( tSlopeThreshold - 0.08, tSlopeThreshold + 0.07, tWn.y );
vec3 tSurfaceCol = mix( tRockCol, tGrassCol, tGrassMask );

// 3) Near sea level (worldPos.y < 3.5): warm wet coastal pebble/sand transition
float tCoastHeightMask = 1.0 - smoothstep( 0.9, 3.5, tWp.y + ( tMacroNoise - 0.5 ) * 0.55 );
float tBeachFlatMask = smoothstep( 0.32, 0.74, tWn.y );
float tPebbleGrain = terrainNoise2D( tWp.xz * 1.45 ) * 0.6 + terrainNoise2D( tWp.xz * 3.8 ) * 0.4;
vec3 tDrySandPebble = mix( vec3( 0.46, 0.39, 0.29 ), vec3( 0.62, 0.54, 0.41 ), tPebbleGrain );
float tWetLine = 1.0 - smoothstep( -0.3, 1.55, tWp.y + ( tMicroNoise - 0.5 ) * 0.25 );

// Blend sand/pebbles strongly on coastal slopes/beaches, and darken wet rock along waterline
tSurfaceCol = mix( tSurfaceCol, tDrySandPebble, tCoastHeightMask * ( 0.35 + 0.65 * tBeachFlatMask ) );
tSurfaceCol *= mix( 1.0, 0.54, tWetLine );

// 4) High ridges (worldPos.y > 38.0): pale sun-bleached limestone crest
float tHighRidgeMask = smoothstep( 38.0, 56.0, tWp.y + ( tMacroNoise - 0.5 ) * 4.5 );
vec3 tBleachedLimestone = mix( vec3( 0.66, 0.63, 0.57 ), vec3( 0.78, 0.75, 0.69 ), tFineLedge );
float tRidgeRockBias = mix( 0.85, 0.48, tGrassMask );
tSurfaceCol = mix( tSurfaceCol, tBleachedLimestone, tHighRidgeMask * tRidgeRockBias );

diffuseColor.rgb *= tSurfaceCol;`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
float tBaseRough = mix( 0.89, 0.94, tGrassMask );
tBaseRough = mix( tBaseRough, 0.84, tCoastHeightMask * tBeachFlatMask );
tBaseRough = mix( tBaseRough, 0.28, tWetLine );
tBaseRough = mix( tBaseRough, 0.93, tHighRidgeMask * 0.75 );
roughnessFactor = clamp( tBaseRough, 0.20, 0.98 );`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
// Dual-scale world-space grass normal (XZ plane)
vec3 tGn1 = texture2D( uGrassNormal, tGrassUvNear ).xyz * 2.0 - 1.0;
vec3 tGn2 = texture2D( uGrassNormal, tGrassUvFar ).xyz * 2.0 - 1.0;
vec2 tGnBlend = ( tGn1.xy * 0.65 + tGn2.xy * 0.35 ) * 0.75;
vec3 tWorldGrassN = normalize( vec3( tWn.x + tGnBlend.x, tWn.y, tWn.z + tGnBlend.y ) );

// Triplanar world-space cliff rock normal (XZ / XY / ZY)
vec3 tWorldRockN = sampleTriplanarWorldNormal( uRockNormal, tWp, tWn, tTriW, 0.055, 0.95 );

vec3 tBlendedWorldN = normalize( mix( tWorldRockN, tWorldGrassN, tGrassMask ) );
// Soften normal bump slightly under wet coastal sand/waterline
tBlendedWorldN = normalize( mix( tBlendedWorldN, tWn, tWetLine * 0.35 ) );

normal = normalize( ( viewMatrix * vec4( tBlendedWorldN, 0.0 ) ).xyz ) * faceDirection;`
    );
  };

  return material;
}

// ---------------------------------------------------------------------------
// 2. Procedural Sculpted Limestone Cliff & Sea-Stack Geometries
// ---------------------------------------------------------------------------

/**
 * Lightweight self-contained BufferGeometry merger (no external addon imports).
 */
function mergeGeometries(geos) {
  let totalVerts = 0;
  let totalIndices = 0;
  let hasUv = true;
  let hasColor = true;

  for (const g of geos) {
    totalVerts += g.attributes.position.count;
    totalIndices += g.index ? g.index.count : g.attributes.position.count;
    if (!g.attributes.uv) hasUv = false;
    if (!g.attributes.color) hasColor = false;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = hasUv ? new Float32Array(totalVerts * 2) : null;
  const colors = hasColor ? new Float32Array(totalVerts * 3) : null;
  const indices = new Uint32Array(totalIndices);

  let vertOffset = 0;
  let idxOffset = 0;

  for (const g of geos) {
    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    const uv = g.attributes.uv;
    const col = g.attributes.color;
    const count = pos.count;

    positions.set(pos.array, vertOffset * 3);
    if (norm) normals.set(norm.array, vertOffset * 3);
    if (hasUv && uv) uvs.set(uv.array, vertOffset * 2);
    if (hasColor && col) colors.set(col.array, vertOffset * 3);

    if (g.index) {
      const idxArr = g.index.array;
      for (let i = 0; i < idxArr.length; i++) {
        indices[idxOffset + i] = idxArr[i] + vertOffset;
      }
      idxOffset += idxArr.length;
    } else {
      for (let i = 0; i < count; i++) {
        indices[idxOffset + i] = vertOffset + i;
      }
      idxOffset += count;
    }
    vertOffset += count;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  if (hasUv) merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  if (hasColor) merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

/**
 * Generates an angular, terraced, stratified Amalfi limestone cliff buttress
 * using multi-octave ridged displacement + sedimentary ledge stepping.
 */
function createStratifiedCliffGeometry(seedOffset = 0.0) {
  const geo = new THREE.IcosahedronGeometry(1.0, 3);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();

  // Cleavage fracture planes for sharp angular karst silhouettes
  const planes = [
    { n: new THREE.Vector3(0.84, 0.36, 0.40).normalize(), d: 0.78 },
    { n: new THREE.Vector3(-0.76, 0.44, 0.48).normalize(), d: 0.76 },
    { n: new THREE.Vector3(0.22, 0.30, -0.92).normalize(), d: 0.74 },
    { n: new THREE.Vector3(-0.34, 0.88, -0.32).normalize(), d: 0.80 }
  ];

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const nx = v.x;
    const ny = v.y;
    const nz = v.z;

    // Multi-octave ridged rock displacement + jagged vertical fractures
    const ridged = ridgedFbm3D(nx * 1.9 + seedOffset, ny * 2.4 + 3.1, nz * 1.9 - seedOffset, 4);
    const crag = fbm3D(nx * 3.8 - 2.2, ny * 1.4, nz * 3.8 + 4.7, 3);

    // Sedimentary limestone horizontal strata ledges
    const strataPhase = ny * 5.2 + crag * 0.45;
    const strataStep = (Math.floor(strataPhase) + Math.pow(strataPhase - Math.floor(strataPhase), 3.0)) / 5.2;
    const ledgeOut = 0.08 * Math.sin(strataStep * 16.0);

    // Taper top slightly into asymmetric craggy peak, flare base for grounded seating
    const baseFlare = ny < 0.0 ? 1.0 + Math.abs(ny) * 0.34 : 1.0 - ny * 0.22;
    const radialScale = (0.76 + ridged * 0.44 + crag * 0.14 + ledgeOut) * baseFlare;

    v.x = nx * radialScale * 1.18;
    v.z = nz * radialScale * 1.05;
    v.y = (ny * 0.65 + strataStep * 0.35) * (0.95 + ridged * 0.28);

    // Flatten underside so outcrop embeds cleanly into terrain
    if (v.y < -0.58) {
      v.y = -0.58 + (v.y + 0.58) * 0.25;
    }

    // Apply subtle angular cleavage planes (eliminates round/blobby look)
    for (let p = 0; p < planes.length; p++) {
      const proj = v.dot(planes[p].n);
      if (proj > planes[p].d) {
        v.addScaledVector(planes[p].n, -(proj - planes[p].d) * 0.72);
      }
    }

    pos.setXYZ(i, v.x, v.y, v.z);
  }

  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a multi-layered limestone strata slab formation (stacked angular ledges).
 */
function createStrataSlabGeometry() {
  const layers = [
    { sy: 0.34, sx: 1.35, sz: 1.12, y: -0.26, ox: 0.0, oz: 0.0, rot: 0.0, seed: 11.2 },
    { sy: 0.30, sx: 1.12, sz: 0.96, y: 0.06, ox: 0.14, oz: -0.08, rot: 0.42, seed: 23.7 },
    { sy: 0.26, sx: 0.88, sz: 0.82, y: 0.34, ox: -0.10, oz: 0.12, rot: 1.05, seed: 37.4 },
    { sy: 0.22, sx: 0.64, sz: 0.60, y: 0.56, ox: 0.06, oz: -0.05, rot: 1.82, seed: 51.9 }
  ];

  const parts = [];
  const v = new THREE.Vector3();

  for (const L of layers) {
    const slab = new THREE.IcosahedronGeometry(1.0, 2);
    const pos = slab.attributes.position;

    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const n1 = ridgedFbm3D(v.x * 2.2 + L.seed, v.y * 1.8, v.z * 2.2 - L.seed, 3);
      const n2 = fbm3D(v.x * 4.1, v.y * 3.0 + L.seed, v.z * 4.1, 2);

      // Quantize radial angles slightly to give blocky fractured limestone slab edges
      const ang = Math.atan2(v.z, v.x);
      const facet = 0.90 + 0.16 * Math.cos(ang * 5.0 + L.rot) + 0.08 * Math.sin(ang * 7.0 - L.rot);
      const rScale = (0.78 + n1 * 0.34 + n2 * 0.10) * facet;

      // Crisp flat-ish top and bottom faces for sedimentary slab silhouette
      const flatY = Math.sign(v.y) * Math.pow(Math.abs(v.y), 0.58);

      v.x = v.x * L.sx * rScale;
      v.z = v.z * L.sz * rScale;
      v.y = flatY * L.sy * (0.88 + n1 * 0.24);

      pos.setXYZ(i, v.x, v.y, v.z);
    }

    slab.rotateY(L.rot);
    slab.rotateZ((L.seed % 0.14) - 0.07);
    slab.translate(L.ox, L.y, L.oz);
    slab.computeVertexNormals();
    parts.push(slab);
  }

  const merged = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  merged.computeVertexNormals();
  return merged;
}

/**
 * Generates a tall, jagged Capri/Amalfi-style coastal sea-stack (Faraglioni spire)
 * with wave-undercut base, terraced limestone ribs, and fractured summit.
 */
function createSeaStackGeometry() {
  const geo = new THREE.IcosahedronGeometry(1.0, 3);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const nx = v.x;
    const ny = v.y;
    const nz = v.z;

    // Height normalized 0 (base) -> 1 (pinnacle)
    const h = (ny + 1.0) * 0.5;
    const ridged = ridgedFbm3D(nx * 2.1 + 7.3, ny * 3.0, nz * 2.1 - 4.1, 4);
    const crag = fbm3D(nx * 4.5, ny * 2.2, nz * 4.5, 3);

    // Wide submerged base, subtle wave-erosion notch around h ~ 0.22, steep spire above
    const waveNotch = 1.0 - 0.18 * Math.exp(-Math.pow((h - 0.24) / 0.10, 2.0));
    const spireTaper = (1.18 - h * 0.68) * waveNotch;

    // Horizontal limestone ledges carved by salt spray
    const strataRib = 0.07 * Math.sin(h * 26.0 + crag * 1.4);

    // Asymmetric jagged twin-tooth ridge at top
    const ridgeSkew = h > 0.55 ? (nx > 0.0 ? 0.22 * (h - 0.55) : -0.14 * (h - 0.55)) : 0.0;

    const rScale = (0.74 + ridged * 0.42 + crag * 0.12 + strataRib) * spireTaper;
    v.x = nx * rScale * 1.15 + ridgeSkew;
    v.z = nz * rScale * 0.88;
    v.y = ny * 1.95 + ridged * 0.32;

    // Cleave steep vertical cliff faces on two sides
    if (v.x > 0.68) v.x = 0.68 + (v.x - 0.68) * 0.35;
    if (v.z < -0.56) v.z = -0.56 + (v.z + 0.56) * 0.35;

    pos.setXYZ(i, v.x, v.y, v.z);
  }

  geo.computeVertexNormals();
  return geo;
}

// ---------------------------------------------------------------------------
// 3. Coastal Cliffs & Sea-Stacks Builder (Strict 24m Track Safety Clearance)
// ---------------------------------------------------------------------------

/**
 * Places sculpted, jagged stratified limestone cliff outcrops, layered strata
 * slabs, and coastal sea-stacks around the circuit using THREE.InstancedMesh.
 *
 * CRITICAL SAFETY RULE: Calls sampleTrackClosest(x, z, hintT) before placing
 * any outcrop and NEVER places any mesh where closest.dist < 24.0 (also checks
 * perimeter clearance against the outcrop radius so zero rock edges overhang
 * the 12m roadway).
 *
 * @param {THREE.Scene} scene
 * @param {THREE.Curve} trackCurve
 * @param {(x: number, z: number, hintT?: number) => { dist: number, t?: number, y?: number }} sampleTrackClosest
 * @param {(x: number, z: number) => number} computeTerrainHeight
 * @param {THREE.Material} rockMat
 * @returns {{ group: THREE.Group, meshes: THREE.InstancedMesh[], counts: { buttresses: number, slabs: number, seaStacks: number } }}
 */
export function buildCoastalCliffs(scene, trackCurve, sampleTrackClosest, computeTerrainHeight, rockMat) {
  const MIN_TRACK_DIST = 24.0;
  const rand = createSeededRandom(20261215);

  const material = rockMat || new THREE.MeshStandardMaterial({
    color: 0xb7aa96,
    roughness: 0.90,
    metalness: 0.02
  });

  // Safety verifier: strictly enforces closest.dist >= 24.0 at center AND
  // verifies that the rock's horizontal footprint never encroaches near the road.
  function isSafePlacement(x, z, horizontalRadius, hintT) {
    const closest = sampleTrackClosest(x, z, hintT);
    if (!closest || !Number.isFinite(closest.dist)) return false;
    if (closest.dist < MIN_TRACK_DIST) return false;
    if (closest.dist - horizontalRadius < 16.0) return false;

    // Also verify 4 cardinal perimeter points so no wide outcrop overhangs the road
    const rCheck = Math.min(horizontalRadius * 0.85, 18.0);
    const offsets = [
      [rCheck, 0],
      [-rCheck, 0],
      [0, rCheck],
      [0, -rCheck]
    ];
    for (let i = 0; i < offsets.length; i++) {
      const pInfo = sampleTrackClosest(x + offsets[i][0], z + offsets[i][1], hintT);
      if (!pInfo || pInfo.dist < MIN_TRACK_DIST) return false;
    }
    return true;
  }

  const buttressInstances = [];
  const slabInstances = [];
  const seaStackInstances = [];

  const up = new THREE.Vector3(0, 1, 0);
  const rightVec = new THREE.Vector3();

  // Sample the circuit at 120 stations to frame inland cliffs, coastal ledges, and sea-stacks
  const numStations = 120;
  for (let i = 0; i < numStations; i++) {
    const t = i / numStations;
    const pt = trackCurve.getPointAt(t);
    const tan = trackCurve.getTangentAt(t).normalize();
    rightVec.crossVectors(tan, up).normalize();

    // --- A. Inland & Canyon Stratified Cliff Buttresses ---
    for (const side of [-1, 1]) {
      if (rand() > 0.62) continue;

      const lateralDist = 42.0 + rand() * 88.0;
      const jitterAlong = (rand() - 0.5) * 24.0;
      const x = pt.x + rightVec.x * side * lateralDist + tan.x * jitterAlong;
      const z = pt.z + rightVec.z * side * lateralDist + tan.z * jitterAlong;

      const scaleXZ = 9.0 + rand() * 14.0;
      const scaleY = 10.0 + rand() * 18.0;
      const footprintRadius = scaleXZ * 1.15;

      if (!isSafePlacement(x, z, footprintRadius, t)) continue;

      const ty = computeTerrainHeight(x, z);
      // Place buttresses on land / coastal slopes (above water)
      if (ty < 1.8) continue;

      // Estimate local terrain slope to favor dramatic hillsides & cliff faces
      const slopeX = Math.abs(computeTerrainHeight(x + 6.0, z) - ty) / 6.0;
      const slopeZ = Math.abs(computeTerrainHeight(x, z + 6.0) - ty) / 6.0;
      const approxSlope = Math.hypot(slopeX, slopeZ);
      if (approxSlope < 0.10 && ty < 14.0 && rand() > 0.35) continue;

      buttressInstances.push({
        x,
        y: ty + scaleY * 0.26,
        z,
        sx: scaleXZ * (0.85 + rand() * 0.45),
        sy: scaleY,
        sz: scaleXZ * (0.85 + rand() * 0.45),
        rx: (rand() - 0.5) * 0.16,
        ry: rand() * Math.PI * 2.0,
        rz: (rand() - 0.5) * 0.16,
        tint: 0.88 + rand() * 0.20
      });
    }

    // --- B. Layered Limestone Strata Slabs (Terraced Cut-Slope Outcrops) ---
    for (const side of [-1, 1]) {
      if (rand() > 0.58) continue;

      const lateralDist = 30.0 + rand() * 52.0;
      const jitterAlong = (rand() - 0.5) * 18.0;
      const x = pt.x + rightVec.x * side * lateralDist + tan.x * jitterAlong;
      const z = pt.z + rightVec.z * side * lateralDist + tan.z * jitterAlong;

      const scaleXZ = 5.0 + rand() * 7.5;
      const scaleY = 4.2 + rand() * 6.8;
      const footprintRadius = scaleXZ * 1.3;

      if (!isSafePlacement(x, z, footprintRadius, t)) continue;

      const ty = computeTerrainHeight(x, z);
      if (ty < 0.8) continue;

      slabInstances.push({
        x,
        y: ty + scaleY * 0.14,
        z,
        sx: scaleXZ * (0.9 + rand() * 0.4),
        sy: scaleY,
        sz: scaleXZ * (0.85 + rand() * 0.4),
        rx: (rand() - 0.5) * 0.12,
        ry: rand() * Math.PI * 2.0,
        rz: (rand() - 0.5) * 0.12,
        tint: 0.90 + rand() * 0.18
      });
    }

    // --- C. Offshore Coastal Sea-Stacks (Faraglioni) ---
    // Probe seaward directions whenever track runs near the coast
    for (const side of [-1, 1]) {
      if (rand() > 0.36) continue;

      const lateralDist = 64.0 + rand() * 145.0;
      const jitterAlong = (rand() - 0.5) * 32.0;
      const x = pt.x + rightVec.x * side * lateralDist + tan.x * jitterAlong;
      const z = pt.z + rightVec.z * side * lateralDist + tan.z * jitterAlong;

      const scaleXZ = 7.0 + rand() * 11.5;
      const scaleY = 9.0 + rand() * 16.0;
      const footprintRadius = scaleXZ * 1.15;

      if (!isSafePlacement(x, z, footprintRadius, t)) continue;

      const ty = computeTerrainHeight(x, z);
      // Only place sea-stacks in ocean water / submerged coastal shelf
      if (ty > -0.6) continue;

      seaStackInstances.push({
        x,
        // Anchor deep below the -0.5m waterline so the stack rises out of the sea
        y: -2.2 + scaleY * 0.62,
        z,
        sx: scaleXZ * (0.85 + rand() * 0.45),
        sy: scaleY,
        sz: scaleXZ * (0.80 + rand() * 0.40),
        rx: (rand() - 0.5) * 0.10,
        ry: rand() * Math.PI * 2.0,
        rz: (rand() - 0.5) * 0.10,
        tint: 0.84 + rand() * 0.18
      });
    }
  }

  const group = new THREE.Group();
  group.name = 'CoastalCliffsAndSeaStacks';

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const meshes = [];

  function populateInstancedMesh(geometry, instances, name) {
    if (instances.length === 0) {
      geometry.dispose();
      return null;
    }
    const inst = new THREE.InstancedMesh(geometry, material, instances.length);
    inst.name = name;
    inst.castShadow = false;
    inst.receiveShadow = true;

    for (let i = 0; i < instances.length; i++) {
      const item = instances[i];
      dummy.position.set(item.x, item.y, item.z);
      dummy.rotation.set(item.rx, item.ry, item.rz);
      dummy.scale.set(item.sx, item.sy, item.sz);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);

      // Subtle warm limestone / chalky karst tint variation per outcrop
      color.setRGB(
        item.tint * 1.02,
        item.tint * 0.99,
        item.tint * 0.94
      );
      inst.setColorAt(i, color);
    }

    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();

    group.add(inst);
    meshes.push(inst);
    return inst;
  }

  populateInstancedMesh(createStratifiedCliffGeometry(0.0), buttressInstances, 'LimestoneCliffButtresses');
  populateInstancedMesh(createStrataSlabGeometry(), slabInstances, 'LimestoneStrataSlabs');
  populateInstancedMesh(createSeaStackGeometry(), seaStackInstances, 'CoastalSeaStacks');

  scene.add(group);

  return {
    group,
    meshes,
    counts: {
      buttresses: buttressInstances.length,
      slabs: slabInstances.length,
      seaStacks: seaStackInstances.length
    }
  };
}

// ---------------------------------------------------------------------------
// 3. High-Resolution Trackside Coastal Embankment & Cliff Ribbon (2.5m grid)
// ---------------------------------------------------------------------------
export function buildTracksideSkirt(scene, trackSamples, computeTerrainHeight, terrainMat, trackWidth = 11.4, shoulderWidth = 2.2) {
  const N = trackSamples.length;
  const halfW = trackWidth * 0.5;
  const startLat = halfW + shoulderWidth + 0.5;
  const ringOffsets = [startLat, startLat + 3.5, startLat + 9.5, startLat + 20.0, startLat + 36.0, startLat + 56.0];
  const R = ringOffsets.length;

  const positions = [];
  const indices = [];

  for (let side = -1; side <= 1; side += 2) {
    const baseVertex = positions.length / 3;
    for (let i = 0; i <= N; i++) {
      const s = trackSamples[i % N];
      for (let r = 0; r < R; r++) {
        const lat = ringOffsets[r] * side;
        const wx = s.pos.x + s.right.x * lat;
        const wz = s.pos.z + s.right.z * lat;
        const roadY = s.pos.y - 0.08;
        const terrY = computeTerrainHeight(wx, wz);

        // Smooth Hermite blend from exact road shoulder height to natural mountain/coast terrain
        const u = r / (R - 1);
        const blend = u * u * (3 - 2 * u);
        // Add subtle rocky micro-undulation on outer rings
        const micro = r >= 2 ? fbm3D(wx * 0.08, 0.5, wz * 0.08, 2) * (1.2 + r * 0.45) : 0;
        let wy = roadY * (1 - blend) + (terrY + micro) * blend;
        if (r === 0) wy = roadY - 0.12;
        if (r === R - 1) wy = terrY - 0.8; // Tuck outer edge cleanly under base terrain

        positions.push(wx, wy, wz);
      }
    }

    for (let i = 0; i < N; i++) {
      for (let r = 0; r < R - 1; r++) {
        const a = baseVertex + i * R + r;
        const b = baseVertex + i * R + (r + 1);
        const c = baseVertex + (i + 1) * R + r;
        const d = baseVertex + (i + 1) * R + (r + 1);
        if (side > 0) {
          indices.push(a, c, b, b, c, d);
        } else {
          indices.push(a, b, c, b, d, c);
        }
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, terrainMat);
  mesh.receiveShadow = true;
  mesh.name = 'HighResTracksideSkirt';
  scene.add(mesh);
  return mesh;
}
