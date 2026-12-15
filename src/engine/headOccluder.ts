import * as THREE from 'three';

const CRANIUM_RADIUS_X = 0.063;
const CRANIUM_RADIUS_Y = 0.098;
const CRANIUM_RADIUS_Z = 0.088;

function createFacePlaneGeometry(): THREE.BoxGeometry {
  const width = 0.125; // ±0.0625 m: just inside temple arms (0.064–0.071 m)
  const height = 0.142;
  const depth = 0.09;
  const geometry = new THREE.BoxGeometry(width, height, depth, 20, 14, 6);
  const pos = geometry.attributes.position;
  if (!pos) return geometry;

  const halfW = width * 0.5;
  const halfH = height * 0.5;
  const halfD = depth * 0.5;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i);

    const nx = x / halfW;
    const ny = y / halfH;

    // Taper lower cheeks/jaw inward cleanly.
    if (y < -0.01) {
      const cheekRatio = Math.min(1, (-y - 0.01) / (halfH - 0.01));
      x *= 1 - 0.22 * cheekRatio;
    }

    // Smoothly curve outer brow/cheek corners slightly back on the front face (z > 0).
    if (z > 0) {
      const radialEdge = Math.max(0, nx * nx * 0.75 + ny * ny * 0.85 - 0.55);
      z -= Math.min(0.018, radialEdge * 0.016) * (z / halfD);
    }

    // Indent central nose-bridge pocket deeper along -Z so front rims (e.g. M-1002) never clip.
    if (z > 0.01 && Math.abs(x) < 0.024 && Math.abs(y) < 0.045) {
      const centerWeight =
        (1 - Math.abs(x) / 0.024) * (1 - Math.abs(y) / 0.045);
      z -= 0.012 * centerWeight;
    }

    pos.setXYZ(i, x, y, z);
  }

  pos.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function createCraniumGeometry(): THREE.SphereGeometry {
  const geometry = new THREE.SphereGeometry(1, 32, 24);
  const pos = geometry.attributes.position;
  if (!pos) return geometry;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i);

    if (y < 0) {
      const lowerRatio = -y;
      x *= 1 - 0.2 * Math.pow(lowerRatio, 1.25);
      if (z > 0) {
        z *= 1 - 0.14 * lowerRatio;
      }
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
 * Two-part depth-only head occluder anchored to the face:
 * 1) FacePlaneOccluder: sits tightly behind the lenses/cheekbones (front ≈ -0.033 m,
 *    with an indented center nose-bridge pocket ≈ -0.045 m) to hide inner temple stubs
 *    in front view without clipping deep front rims.
 * 2) CraniumOccluder: side-head dome behind the temples (rx = 0.063 m, center z = -0.132 m)
 *    so side turns hide the far temple arm while keeping the near arm visible.
 */
export class HeadOccluder {
  private readonly group = new THREE.Group();
  private readonly facePlaneGeometry: THREE.BoxGeometry;
  private readonly craniumGeometry: THREE.SphereGeometry;
  private readonly depthMaterial: THREE.MeshBasicMaterial;
  private readonly wireframeMaterial: THREE.MeshBasicMaterial;
  private readonly wireframeMeshes: THREE.Mesh[] = [];

  constructor() {
    this.group.name = 'HeadOccluder';

    this.facePlaneGeometry = createFacePlaneGeometry();
    this.craniumGeometry = createCraniumGeometry();

    this.depthMaterial = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: true,
    });
    this.wireframeMaterial = new THREE.MeshBasicMaterial({
      color: 0x6b1d2f,
      wireframe: true,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
    });

    // Face plane spans z = [-0.123, -0.033] m behind the -0.024 m eyewear front seat.
    const facePlaneMesh = new THREE.Mesh(this.facePlaneGeometry, this.depthMaterial);
    facePlaneMesh.name = 'FacePlaneOccluder';
    facePlaneMesh.renderOrder = 0;
    facePlaneMesh.position.set(0, -0.012, -0.078);

    const facePlaneWireframe = new THREE.Mesh(
      this.facePlaneGeometry,
      this.wireframeMaterial,
    );
    facePlaneWireframe.renderOrder = 3;
    facePlaneWireframe.visible = false;
    facePlaneMesh.add(facePlaneWireframe);

    // Cranium dome spans z = [-0.220, -0.044] m with rx = 0.063 m inside the 0.064–0.071 m temples.
    const craniumMesh = new THREE.Mesh(this.craniumGeometry, this.depthMaterial);
    craniumMesh.name = 'CraniumOccluder';
    craniumMesh.renderOrder = 0;
    craniumMesh.position.set(0, -0.016, -0.132);

    const craniumWireframe = new THREE.Mesh(
      this.craniumGeometry,
      this.wireframeMaterial,
    );
    craniumWireframe.renderOrder = 3;
    craniumWireframe.visible = false;
    craniumMesh.add(craniumWireframe);

    this.wireframeMeshes.push(facePlaneWireframe, craniumWireframe);
    this.group.add(facePlaneMesh, craniumMesh);
  }

  getMesh(): THREE.Group {
    return this.group;
  }

  setDebugVisible(visible: boolean): void {
    for (const wireframe of this.wireframeMeshes) {
      wireframe.visible = visible;
    }
  }

  dispose(): void {
    this.facePlaneGeometry.dispose();
    this.craniumGeometry.dispose();
    this.depthMaterial.dispose();
    this.wireframeMaterial.dispose();
  }
}
