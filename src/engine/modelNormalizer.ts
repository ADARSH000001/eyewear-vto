import * as THREE from 'three';

function configurePbrMaterial(material: THREE.Material): void {
  if ('envMapIntensity' in material) {
    (material as THREE.MeshStandardMaterial).envMapIntensity = 1.2;
  }

  if (material instanceof THREE.MeshPhysicalMaterial) {
    // On an alpha:true WebGL canvas over HTML <video>, transmission samples an empty opaque buffer.
    // Convert high-transmission glass into tinted translucent physical glass so eyes remain visible.
    if (material.transmission > 0.05) {
      material.opacity = THREE.MathUtils.clamp(
        1 - material.transmission * 0.72,
        0.18,
        0.9,
      );
      material.transmission = 0;
      material.transparent = true;
      material.depthWrite = false;
      material.roughness = Math.min(material.roughness, 0.15);
    } else if (material.transparent && material.opacity < 0.95) {
      material.depthWrite = false;
    }
  } else if (material.transparent && material.opacity < 0.95) {
    material.depthWrite = false;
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
      node.material.forEach(configurePbrMaterial);
    } else if (node.material) {
      configurePbrMaterial(node.material);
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
