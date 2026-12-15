import * as THREE from 'three';

const SOLID_ENV_INTENSITY = 0.55;
const LENS_ENV_INTENSITY = 0.7;

function isLensMesh(nodeName: string, material: THREE.Material): boolean {
  const combined = `${nodeName} ${material.name}`.toLowerCase();
  if (/lens|glass|optic/.test(combined)) return true;
  if (/frame|rim|temple|bridge|arm|hinge|nose/.test(combined)) return false;

  if (material.transparent && material.opacity < 0.85) return true;
  if (material instanceof THREE.MeshPhysicalMaterial && material.transmission > 0.35) {
    return true;
  }
  return false;
}

function createLensSheenTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const imgData = ctx.createImageData(size, size);
    const data = imgData.data;

    for (let y = 0; y < size; y++) {
      const ny = (y / (size - 1)) * 2 - 1;
      for (let x = 0; x < size; x++) {
        const nx = (x / (size - 1)) * 2 - 1;
        // Elliptical mask fading smoothly to 0 well before plane borders (no hard rectangle).
        const radial = Math.hypot(nx, ny);
        if (radial >= 0.92) continue;

        const edgeFade = Math.pow(
          THREE.MathUtils.clamp((0.92 - radial) / 0.42, 0, 1),
          1.6,
        );

        // Soft diagonal anti-reflective sky-white highlight streak across upper-left to lower-right.
        const diagCoord = nx * 0.65 + ny * 0.76 + 0.12;
        const primaryStreak = Math.exp(-(diagCoord * diagCoord) / 0.09);
        const secondaryCoord = nx * 0.65 + ny * 0.76 - 0.42;
        const secondaryStreak = Math.exp(-(secondaryCoord * secondaryCoord) / 0.05) * 0.45;
        const ambientSheen = 0.14;

        const intensity = THREE.MathUtils.clamp(
          (ambientSheen + primaryStreak * 0.86 + secondaryStreak) * edgeFade,
          0,
          1,
        );

        const idx = (y * size + x) * 4;
        data[idx] = 242;
        data[idx + 1] = 248;
        data[idx + 2] = 255;
        data[idx + 3] = Math.round(intensity * 255);
      }
    }

    ctx.putImageData(imgData, 0, 0);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createCurvedLensGeometry(width: number, height: number): THREE.PlaneGeometry {
  const geometry = new THREE.PlaneGeometry(width, height, 8, 6);
  const pos = geometry.attributes.position;
  if (!pos) return geometry;

  const halfW = Math.max(width * 0.5, 1e-4);
  const halfH = Math.max(height * 0.5, 1e-4);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const nx = x / halfW;
    const ny = y / halfH;
    // Gentle wrap curvature matching eyewear front base curve.
    const zOffset = -0.0025 * (nx * nx + 0.45 * ny * ny);
    pos.setZ(i, zOffset);
  }

  pos.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

function createProceduralLenses(scaledSize: THREE.Vector3): THREE.Mesh[] {
  const lensWidth = scaledSize.x * 0.38;
  const lensHeight = scaledSize.y * 0.72;
  const lensOffsetX = scaledSize.x * 0.245;
  const lensOffsetY = -scaledSize.y * 0.02;
  const lensOffsetZ = -0.004;

  const texture = createLensSheenTexture();
  const geometry = createCurvedLensGeometry(lensWidth, lensHeight);
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    opacity: 0.09,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
  });
  material.userData.isProceduralLens = true;

  const leftLens = new THREE.Mesh(geometry, material);
  leftLens.name = 'ProceduralLensLeft';
  leftLens.position.set(-lensOffsetX, lensOffsetY, lensOffsetZ);
  leftLens.renderOrder = 2;

  const rightLens = new THREE.Mesh(geometry, material);
  rightLens.name = 'ProceduralLensRight';
  rightLens.position.set(lensOffsetX, lensOffsetY, lensOffsetZ);
  rightLens.renderOrder = 2;

  return [leftLens, rightLens];
}

function configurePbrMaterial(
  nodeName: string,
  material: THREE.Material,
): boolean {
  const isLens = isLensMesh(nodeName, material);

  if (isLens) {
    if ('envMapIntensity' in material) {
      (material as THREE.MeshStandardMaterial).envMapIntensity = LENS_ENV_INTENSITY;
    }
    material.userData.baseEnvMapIntensity = LENS_ENV_INTENSITY;

    if (material instanceof THREE.MeshPhysicalMaterial && material.transmission > 0.05) {
      material.opacity = THREE.MathUtils.clamp(
        1 - material.transmission * 0.72,
        0.18,
        0.88,
      );
      material.transmission = 0;
      material.roughness = Math.min(material.roughness, 0.15);
    }
    material.transparent = true;
    material.depthWrite = false;
  } else {
    if ('envMapIntensity' in material) {
      (material as THREE.MeshStandardMaterial).envMapIntensity = SOLID_ENV_INTENSITY;
    }
    material.userData.baseEnvMapIntensity = SOLID_ENV_INTENSITY;

    // Prevent KHR_materials_volume / transmission wash-out from turning opaque frames milky.
    if (material instanceof THREE.MeshPhysicalMaterial) {
      material.transmission = 0;
      material.thickness = 0;
      material.sheen = 0;
      material.iridescence = 0;
    }
    const hasAlphaMap = 'alphaMap' in material && material.alphaMap !== null;
    if (!hasAlphaMap && material.opacity >= 0.95) {
      material.transparent = false;
      material.opacity = 1;
      material.depthWrite = true;
    }
  }

  material.needsUpdate = true;
  return isLens;
}

/**
 * Normalizes inconsistent GLB eyewear scales and centers the pivot at the nose bridge
 * (X = 0, Y ≈ 52% height, front rim at Z = 0, temple arms extending toward -Z).
 */
export function normalizeEyewearModel(
  rawScene: THREE.Group,
  targetWidthUnits: number,
): THREE.Group {
  rawScene.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(rawScene);
  const rawSize = new THREE.Vector3();
  rawBox.getSize(rawSize);

  const scaleFactor =
    rawSize.x > 1e-6 ? targetWidthUnits / rawSize.x : 1;
  rawScene.scale.multiplyScalar(scaleFactor);
  rawScene.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(rawScene);
  const scaledSize = new THREE.Vector3();
  const scaledCenter = new THREE.Vector3();
  scaledBox.getSize(scaledSize);
  scaledBox.getCenter(scaledCenter);

  rawScene.position.x -= scaledCenter.x;
  rawScene.position.y -= scaledBox.min.y + scaledSize.y * 0.52;
  rawScene.position.z -= scaledBox.max.z;

  const pivot = new THREE.Group();
  pivot.name = 'EyewearNormalizedRoot';
  pivot.renderOrder = 2;
  pivot.add(rawScene);

  let hasTransparentLens = false;

  pivot.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    node.castShadow = false;
    node.receiveShadow = false;
    node.renderOrder = 2;

    if (Array.isArray(node.material)) {
      node.material.forEach((mat) => {
        if (configurePbrMaterial(node.name, mat)) hasTransparentLens = true;
      });
    } else if (node.material) {
      if (configurePbrMaterial(node.name, node.material)) hasTransparentLens = true;
    }
  });

  if (!hasTransparentLens) {
    pivot.add(...createProceduralLenses(scaledSize));
  }

  pivot.updateMatrixWorld(true);
  return pivot;
}

export function disposeObject3D(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();

  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    geometries.add(node.geometry);

    const nodeMaterials = Array.isArray(node.material)
      ? node.material
      : [node.material];

    for (const material of nodeMaterials) {
      if (!material) continue;
      materials.add(material);
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) {
          textures.add(value);
        }
      }
    }
  });

  textures.forEach((t) => t.dispose());
  materials.forEach((m) => m.dispose());
  geometries.forEach((g) => g.dispose());
}
