import * as THREE from 'three';

const SOLID_ENV_INTENSITY = 0.55;
const LENS_ENV_INTENSITY = 0.7;

const TEMPLE_FADE_START = 0.58;
const TEMPLE_FADE_END = 0.78;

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
        const radial = Math.hypot(nx, ny);
        if (radial >= 0.92) continue;

        const edgeFade = Math.pow(
          THREE.MathUtils.clamp((0.92 - radial) / 0.42, 0, 1),
          1.6,
        );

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
  leftLens.renderOrder = 3;

  const rightLens = new THREE.Mesh(geometry, material);
  rightLens.name = 'ProceduralLensRight';
  rightLens.position.set(lensOffsetX, lensOffsetY, lensOffsetZ);
  rightLens.renderOrder = 3;

  return [leftLens, rightLens];
}

function supportsStandardFadeChunks(material: THREE.Material): boolean {
  return (
    material instanceof THREE.MeshStandardMaterial ||
    material instanceof THREE.MeshBasicMaterial ||
    material instanceof THREE.MeshLambertMaterial ||
    material instanceof THREE.MeshPhongMaterial
  );
}

function applyTempleTailFadeShader(
  material: THREE.Material,
  pivotFromLocal: THREE.Matrix4,
  totalDepth: number,
): void {
  if (!supportsStandardFadeChunks(material)) {
    return;
  }

  // Enable alpha blending while keeping depthWrite:true so 0..58% stays solid and 58..78% fades cleanly.
  material.transparent = true;
  material.depthWrite = true;
  material.userData.templeFadeApplied = true;
  material.userData.totalDepth = totalDepth;
  material.customProgramCacheKey = () => 'secondeye-temple-fade-v1';

  material.onBeforeCompile = (shader) => {
    if (
      !shader.vertexShader.includes('#include <project_vertex>') ||
      !shader.fragmentShader.includes('#include <clipping_planes_fragment>') ||
      !shader.fragmentShader.includes('#include <opaque_fragment>')
    ) {
      return;
    }

    shader.uniforms.uPivotFromLocalMatrix = { value: pivotFromLocal };
    shader.uniforms.uTotalDepth = { value: totalDepth };

    shader.vertexShader =
      'uniform mat4 uPivotFromLocalMatrix;\nvarying float vNormalizedPivotZ;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        'vec4 sePivotPos = uPivotFromLocalMatrix * vec4( transformed, 1.0 );\n' +
          'vNormalizedPivotZ = sePivotPos.z;\n' +
          '#include <project_vertex>',
      );

    shader.fragmentShader =
      'uniform float uTotalDepth;\nvarying float vNormalizedPivotZ;\n' +
      shader.fragmentShader
        .replace(
          '#include <clipping_planes_fragment>',
          '#include <clipping_planes_fragment>\n' +
            'float seDepthRatio = clamp( -vNormalizedPivotZ / max( uTotalDepth, 0.0001 ), 0.0, 1.0 );\n' +
            `if ( seDepthRatio > ${TEMPLE_FADE_END.toFixed(2)} ) discard;`,
        )
        .replace(
          '#include <opaque_fragment>',
          `float seTempleFade = 1.0 - smoothstep( ${TEMPLE_FADE_START.toFixed(2)}, ${TEMPLE_FADE_END.toFixed(2)}, seDepthRatio );\n` +
            'diffuseColor.a *= seTempleFade;\n' +
            '#include <opaque_fragment>',
        );
  };
}

function configurePbrMaterial(
  nodeName: string,
  material: THREE.Material,
  pivotFromLocal: THREE.Matrix4,
  totalDepth: number,
): boolean {
  const isLens = isLensMesh(nodeName, material);

  if (isLens) {
    if ('envMapIntensity' in material) {
      (material as THREE.MeshStandardMaterial).envMapIntensity = LENS_ENV_INTENSITY;
    }
    material.userData.baseEnvMapIntensity = LENS_ENV_INTENSITY;
    material.userData.isLens = true;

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
    material.userData.isLens = false;

    // Prevent KHR_materials_volume / transmission wash-out from turning opaque frames milky.
    if (material instanceof THREE.MeshPhysicalMaterial) {
      material.transmission = 0;
      material.thickness = 0;
      material.sheen = 0;
      material.iridescence = 0;
    }
    const hasAlphaMap = 'alphaMap' in material && material.alphaMap !== null;
    if (!hasAlphaMap && material.opacity >= 0.95) {
      material.opacity = 1;
    }

    applyTempleTailFadeShader(material, pivotFromLocal, totalDepth);
  }

  material.needsUpdate = true;
  return isLens;
}

/**
 * Normalizes inconsistent GLB eyewear scales, centers the pivot at the nose bridge
 * (X = 0, Y ≈ 52% height, front rim at Z = 0, temple arms extending toward -totalDepth),
 * and injects a smooth shader fade across 58%–78% of totalDepth to hide ear-hooks cleanly.
 */
export function normalizeEyewearModel(
  rawScene: THREE.Group,
  targetWidthUnits: number,
): THREE.Group {
  rawScene.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(rawScene);
  const rawSize = new THREE.Vector3();
  if (!rawBox.isEmpty()) {
    rawBox.getSize(rawSize);
  }

  const scaleFactor =
    Number.isFinite(rawSize.x) && rawSize.x > 1e-6
      ? targetWidthUnits / rawSize.x
      : 1;
  rawScene.scale.multiplyScalar(scaleFactor);
  rawScene.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(rawScene);
  const scaledSize = new THREE.Vector3(targetWidthUnits, targetWidthUnits * 0.35, targetWidthUnits);
  const scaledCenter = new THREE.Vector3();

  if (!scaledBox.isEmpty()) {
    scaledBox.getSize(scaledSize);
    scaledBox.getCenter(scaledCenter);
    rawScene.position.x -= Number.isFinite(scaledCenter.x) ? scaledCenter.x : 0;
    rawScene.position.y -= Number.isFinite(scaledBox.min.y)
      ? scaledBox.min.y + scaledSize.y * 0.52
      : 0;
    rawScene.position.z -= Number.isFinite(scaledBox.max.z) ? scaledBox.max.z : 0;
  }

  const totalDepth = Math.max(
    Number.isFinite(scaledSize.z) ? scaledSize.z : targetWidthUnits,
    1e-4,
  );

  const pivot = new THREE.Group();
  pivot.name = 'EyewearNormalizedRoot';
  pivot.renderOrder = 2;
  pivot.userData.totalDepth = totalDepth;
  pivot.add(rawScene);
  pivot.updateMatrixWorld(true);

  const pivotWorldInverse = pivot.matrixWorld.clone().invert();
  let hasTransparentLens = false;
  const seenMaterials = new Set<THREE.Material>();

  pivot.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    node.castShadow = false;
    node.receiveShadow = false;

    if (
      node.geometry instanceof THREE.BufferGeometry &&
      node.geometry.attributes.position &&
      !node.geometry.attributes.normal
    ) {
      node.geometry.computeVertexNormals();
    }

    const pivotFromLocal = new THREE.Matrix4().multiplyMatrices(
      pivotWorldInverse,
      node.matrixWorld,
    );

    if (Array.isArray(node.material)) {
      node.material = node.material.map((mat) => {
        if (!mat) return mat;
        const target = seenMaterials.has(mat) ? mat.clone() : mat;
        seenMaterials.add(target);
        if (configurePbrMaterial(node.name, target, pivotFromLocal, totalDepth)) {
          hasTransparentLens = true;
        }
        return target;
      });
    } else if (node.material) {
      const target = seenMaterials.has(node.material)
        ? node.material.clone()
        : node.material;
      seenMaterials.add(target);
      node.material = target;
      if (configurePbrMaterial(node.name, target, pivotFromLocal, totalDepth)) {
        hasTransparentLens = true;
      }
    }

    const isLens = Array.isArray(node.material)
      ? node.material.some((m) => Boolean(m?.userData?.isLens))
      : Boolean(node.material?.userData?.isLens);
    node.renderOrder = isLens ? 3 : 2;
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
    if (node.geometry) geometries.add(node.geometry);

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
