import * as THREE from 'three';

/**
 * Generates a subtle 256x256 tileable metallic paint micro-flake normal map
 * for realistic automotive clearcoat sparkle under HDRI & sunlight.
 */
export function createMetallicFlakeNormalMap(repeat = 22) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;

  let seed = 133791;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < size * size; i++) {
    const idx = i * 4;
    if (rand() < 0.38) {
      const angle = rand() * Math.PI * 2;
      const strength = 0.08 + rand() * 0.14;
      d[idx] = Math.round((0.5 + Math.cos(angle) * strength) * 255);
      d[idx + 1] = Math.round((0.5 + Math.sin(angle) * strength) * 255);
      d[idx + 2] = 250;
    } else {
      d[idx] = 128;
      d[idx + 1] = 128;
      d[idx + 2] = 255;
    }
    d[idx + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  return tex;
}

/**
 * Enhances Ferrari 458 materials with physically-accurate automotive clearcoat,
 * metallic micro-flake normals, dark tinted glass, carbon fiber, and glowing
 * carbon-ceramic brake rotors — WITHOUT expensive 6-face CubeCamera re-renders
 * (uses the 32-bit HDRI scene.environment directly at zero extra GPU cost).
 */
export function enhanceFerrariMaterials(root, renderer, scene, baseMaterials = {}) {
  const { bodyPaintMat, glassMat, taillightMat, headlightLensMat } = baseMaterials;
  const flakeNormal = createMetallicFlakeNormalMap(24);

  if (bodyPaintMat) {
    bodyPaintMat.metalness = 0.42;
    bodyPaintMat.roughness = 0.16;
    bodyPaintMat.clearcoat = 1.0;
    bodyPaintMat.clearcoatRoughness = 0.035;
    bodyPaintMat.ior = 1.52;
    bodyPaintMat.reflectivity = 0.95;
    bodyPaintMat.envMapIntensity = 1.65;
    bodyPaintMat.normalMap = flakeNormal;
    bodyPaintMat.normalScale = new THREE.Vector2(0.032, 0.032);
    bodyPaintMat.needsUpdate = true;
  }

  if (glassMat) {
    glassMat.color.setHex(0x0c1118);
    glassMat.metalness = 0.12;
    glassMat.roughness = 0.04;
    glassMat.transmission = 0.0;
    glassMat.opacity = 0.48;
    glassMat.transparent = true;
    glassMat.envMapIntensity = 2.0;
    glassMat.needsUpdate = true;
  }

  if (taillightMat) {
    taillightMat.envMapIntensity = 1.2;
  }
  if (headlightLensMat) {
    headlightLensMat.envMapIntensity = 1.8;
  }

  // Shared glowing carbon-ceramic brake rotor material
  const brakeDiscMat = new THREE.MeshStandardMaterial({
    color: 0x3b3f47,
    metalness: 0.72,
    roughness: 0.36,
    emissive: new THREE.Color(0xff3800),
    emissiveIntensity: 0.0
  });

  const wheelNodes = [];
  if (root) {
    root.traverse((child) => {
      if (!child.isMesh) return;
      const n = (child.name || '').toLowerCase();
      if (n.includes('wheel_')) wheelNodes.push(child);

      const mat = child.material;
      if (!mat || mat === bodyPaintMat || mat === glassMat || mat === taillightMat || mat === headlightLensMat) {
        return;
      }

      const mName = (mat.name || '').toLowerCase();
      if (mName.includes('carbon') || n.includes('diffuser') || n.includes('splitter')) {
        mat.color?.setHex(0x181a1f);
        mat.roughness = 0.28;
        mat.metalness = 0.35;
        mat.envMapIntensity = 1.25;
      } else if (mName.includes('chrome') || mName.includes('exhaust') || mName.includes('metal') || mName.includes('rim')) {
        mat.metalness = 0.92;
        mat.roughness = 0.14;
        mat.envMapIntensity = 1.75;
      } else if (mName.includes('tire') || mName.includes('rubber')) {
        mat.color?.setHex(0x16181c);
        mat.roughness = 0.86;
        mat.metalness = 0.02;
      } else if (mName.includes('leather') || mName.includes('interior') || mName.includes('seat') || mName.includes('dash')) {
        mat.roughness = 0.72;
        mat.metalness = 0.04;
        mat.envMapIntensity = 0.55;
      } else {
        mat.envMapIntensity = Math.max(mat.envMapIntensity || 1.0, 1.15);
      }
      mat.needsUpdate = true;
    });
  }

  // Attach subtle glowing brake rotor discs inside wheels
  const rotorGeo = new THREE.RingGeometry(0.10, 0.20, 20);
  rotorGeo.rotateY(Math.PI / 2);
  const rotorMeshes = [];
  for (const w of wheelNodes) {
    const isLeft = w.name.toLowerCase().endsWith('l');
    const disc = new THREE.Mesh(rotorGeo, brakeDiscMat);
    disc.position.set(isLeft ? 0.05 : -0.05, 0, 0);
    w.add(disc);
    rotorMeshes.push(disc);
  }

  let brakeHeat = 0;
  const coolColor = new THREE.Color(0xc81d00);
  const hotColor = new THREE.Color(0xff7b1c);

  function update(dt, carWorldPos, brakeIntensity = 0, speedKmh = 0) {
    const safeDt = Math.min(Math.max(dt || 0.016, 0), 0.1);
    const braking = Math.max(0, Math.min(1, brakeIntensity));
    const speedFactor = Math.min(1, speedKmh / 140);
    const targetHeat = braking * speedFactor;

    if (targetHeat > brakeHeat) {
      brakeHeat += (targetHeat - brakeHeat) * Math.min(1, safeDt * 4.5);
    } else {
      brakeHeat += (0 - brakeHeat) * Math.min(1, safeDt * (0.9 + speedFactor * 0.9));
    }

    brakeDiscMat.emissive.copy(coolColor).lerp(hotColor, brakeHeat);
    brakeDiscMat.emissiveIntensity = Math.pow(brakeHeat, 1.35) * 4.2;
  }

  function setPaintColor(hex) {
    if (!bodyPaintMat || hex == null) return;
    bodyPaintMat.color.set(hex);
    bodyPaintMat.needsUpdate = true;
  }

  return { update, setPaintColor, brakeDiscMat };
}
