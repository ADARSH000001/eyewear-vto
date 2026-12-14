import * as THREE from 'three';

const SOLID_ENV_INTENSITY = 0.72;
const LENS_ENV_INTENSITY = 0.95;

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

function configurePbrMaterial(
  nodeName: string,
  material: THREE.Material,
): void {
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
  pivot.renderOrder = 1;
  pivot.add(rawScene);

  pivot.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    node.castShadow = false;
    node.receiveShadow = false;
    node.renderOrder = 1;

    if (Array.isArray(node.material)) {
      node.material.forEach((mat) => configurePbrMaterial(node.name, mat));
    } else if (node.material) {
      configurePbrMaterial(node.name, node.material);
    }
  });

  pivot.updateMatrixWorld(true);
  return pivot;
}

export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    node.geometry.dispose();

    const materials = Array.isArray(node.material)
      ? node.material
      : [node.material];

    for (const material of materials) {
      if (!material) continue;
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) {
          value.dispose();
        }
      }
      material.dispose();
    }
  });
}
