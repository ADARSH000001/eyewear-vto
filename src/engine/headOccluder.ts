import * as THREE from 'three';

const CRANIUM_RADIUS_X = 0.075;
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

    const absX = Math.abs(x);

    // Taper lower cheeks/jaw inward while keeping upper cheekbones forward enough to hide far temples.
    if (y < 0) {
      const lowerRatio = -y;
      x *= 1 - 0.22 * Math.pow(lowerRatio, 1.25);
      if (z > 0) {
        z *= 1 - 0.14 * lowerRatio;
      }
    }

    // Indent central nose-bridge pocket deeper along -Z so front rim and nose pads never clip.
    if (z > 0.3 && absX < 0.35 && Math.abs(y) < 0.55) {
      const centerWeight = (1 - absX / 0.35) * (1 - Math.abs(y) / 0.55);
      z -= 0.16 * centerWeight;
    } else if (z > 0.1 && absX >= 0.32 && absX <= 0.85 && Math.abs(y) < 0.55) {
      // Push outer cheek/temple plane forward (~-0.018m) behind lenses to block far temple arms on turns.
      const sideWeight = Math.sin(((absX - 0.32) / 0.53) * Math.PI);
      z += 0.14 * sideWeight;
    }

    // Slight outer hinge notch so near-side front hinges stay clear.
    if (Math.abs(y) < 0.28 && z > 0.18 && absX > 0.78) {
      x *= 0.93;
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
 * Depth-only invisible head proxy positioned so its cheek/temple surface sits
 * around z = -0.028 m (safely behind deep front rims) with a deeper
 * nose-bridge pocket, hiding far temple arms behind the face on head turns.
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
    // Center at z = -0.114 m with rz = 0.088 m places temple/cheek front around z = -0.028 m.
    this.mesh.position.set(0, -0.016, -0.114);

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
