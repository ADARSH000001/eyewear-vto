import * as THREE from 'three';

const CRANIUM_RADIUS_X = 0.075; // Matches real temple-to-temple head width
const CRANIUM_RADIUS_Y = 0.098;
const CRANIUM_RADIUS_Z = 0.088;

function createSculptedHeadGeometry(): THREE.SphereGeometry {
  const geometry = new THREE.SphereGeometry(1, 32, 24);
  const pos = geometry.attributes.position;
  if (!pos) return geometry;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i);

    // Taper lower cheeks/jaw inward so frames and cheek curves stay clear.
    if (y < 0) {
      const lowerRatio = -y;
      x *= 1 - 0.24 * Math.pow(lowerRatio, 1.25);
      if (z > 0) {
        z *= 1 - 0.16 * lowerRatio;
      }
    }

    // Gently narrow eye-line temple notch so front hinges never clip.
    if (Math.abs(y) < 0.28 && z > 0.15) {
      x *= 0.92;
    }

    pos.setXYZ(
      i,
      x * CRANIUM_RADIUS_X,
      y * CRANIUM_RADIUS_Y,
      z * CRANIUM_RADIUS_Z,
    );
  }

  pos.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Depth-only invisible head proxy positioned deeper along -Z behind the nose bridge.
 * Rendered at renderOrder = 0 so far temple arms hide behind the cranium on side turns,
 * while remaining narrow enough to never clip the near temple arm.
 */
export class HeadOccluder {
  private readonly mesh: THREE.Mesh;
  private readonly wireframeMesh: THREE.Mesh;
  private readonly geometry: THREE.SphereGeometry;
  private readonly depthMaterial: THREE.MeshBasicMaterial;
  private readonly wireframeMaterial: THREE.MeshBasicMaterial;

  constructor() {
    this.geometry = createSculptedHeadGeometry();
    this.depthMaterial = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: true,
    });
    this.wireframeMaterial = new THREE.MeshBasicMaterial({
      color: 0x6b1d2f,
      wireframe: true,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });

    this.mesh = new THREE.Mesh(this.geometry, this.depthMaterial);
    this.mesh.name = 'HeadOccluder';
    this.mesh.renderOrder = 0;
    // Front face sits around z = -0.027 m (cleanly behind the -0.015 m front rim).
    this.mesh.position.set(0, -0.016, -0.115);

    this.wireframeMesh = new THREE.Mesh(this.geometry, this.wireframeMaterial);
    this.wireframeMesh.name = 'HeadOccluderWireframe';
    this.wireframeMesh.renderOrder = 3;
    this.wireframeMesh.visible = false;
    this.mesh.add(this.wireframeMesh);
  }

  getMesh(): THREE.Mesh {
    return this.mesh;
  }

  setDebugVisible(visible: boolean): void {
    this.wireframeMesh.visible = visible;
  }

  dispose(): void {
    this.geometry.dispose();
    this.depthMaterial.dispose();
    this.wireframeMaterial.dispose();
  }
}
