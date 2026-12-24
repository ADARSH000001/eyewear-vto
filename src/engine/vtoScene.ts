import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type {
  FrameMeasurements,
  FrameVariant,
  ModelCalibration,
} from '../types/catalog';
import type { FacePose, FaceTrackingResult } from '../types/tracking';
import { HeadOccluder } from './headOccluder';
import { disposeObject3D, normalizeEyewearModel } from './modelNormalizer';
import { PoseSmoother } from './poseSmoother';

const DRACO_DECODER_PATH =
  'https://www.gstatic.com/draco/versioned/decoders/1.5.7/';

const MP_VERTICAL_FOV_DEG = 63;
const DEFAULT_EYEWEAR_WIDTH_M = 0.142;
const REFERENCE_FRAME_WIDTH_MM = 135;
const FACE_LOSS_GRACE_MS = 160;

// Baseline seating offsets with natural optical pantoscopic tilt so frames hug the nose bridge and temples angle toward the ears.
const BASE_SEAT_OFFSET_Y = 0;
const BASE_SEAT_OFFSET_Z = -0.024;
const BASE_SEAT_ROTATION_X = -0.065;

const MIN_EXPOSURE = 0.65;
const MAX_EXPOSURE = 1.0;
const MIN_ENV_INTENSITY = 0.35;
const MAX_ENV_INTENSITY = 0.65;

export interface VtoSceneOptions {
  container: HTMLElement;
}

export type ViewportFitMode = 'cover' | 'contain';

function getMediaDimensions(
  source: HTMLVideoElement | HTMLImageElement,
): { width: number; height: number; ready: boolean } {
  if (source instanceof HTMLVideoElement) {
    return {
      width: source.videoWidth,
      height: source.videoHeight,
      ready: source.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA,
    };
  }
  return {
    width: source.naturalWidth,
    height: source.naturalHeight,
    ready: source.complete,
  };
}

class AmbientLightSampler {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private lastSampleMs = -1;

  targetLuma = 0.55;
  targetMinLuma = 0.08;
  targetMaxLuma = 0.9;
  targetContrast = 0.82;
  readonly targetTint = new THREE.Color(1, 1, 1);

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 16;
    this.canvas.height = 16;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
  }

  sample(
    source: HTMLVideoElement | HTMLImageElement,
    nowMs: number,
    force = false,
  ): void {
    const { width: mw, height: mh, ready } = getMediaDimensions(source);
    if (
      !this.ctx ||
      (!force && nowMs - this.lastSampleMs < 250) ||
      !ready ||
      mw === 0 ||
      mh === 0
    ) {
      return;
    }

    this.lastSampleMs = nowMs;

    // Sample center 50% face region for accurate skin/room ambient lighting.
    this.ctx.drawImage(
      source,
      mw * 0.25,
      mh * 0.25,
      mw * 0.5,
      mh * 0.5,
      0,
      0,
      16,
      16,
    );

    const { data } = this.ctx.getImageData(0, 0, 16, 16);
    const pixelCount = data.length / 4;
    if (pixelCount === 0) return;

    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let minLuma = 1;
    let maxLuma = 0;
    for (let i = 0; i < data.length; i += 4) {
      const pr = (data[i] ?? 0) / 255;
      const pg = (data[i + 1] ?? 0) / 255;
      const pb = (data[i + 2] ?? 0) / 255;
      const pLuma = 0.2126 * pr + 0.7152 * pg + 0.0722 * pb;
      if (pLuma < minLuma) minLuma = pLuma;
      if (pLuma > maxLuma) maxLuma = pLuma;
      sumR += pr;
      sumG += pg;
      sumB += pb;
    }

    const r = sumR / pixelCount;
    const g = sumG / pixelCount;
    const b = sumB / pixelCount;

    this.targetLuma = THREE.MathUtils.clamp(
      0.2126 * r + 0.7152 * g + 0.0722 * b,
      0,
      1,
    );
    this.targetMinLuma = THREE.MathUtils.clamp(minLuma, 0, 1);
    this.targetMaxLuma = THREE.MathUtils.clamp(maxLuma, 0, 1);
    this.targetContrast = THREE.MathUtils.clamp(maxLuma - minLuma, 0, 1);

    // Subtle 40% tint blend toward room light so materials stay natural.
    const maxCh = Math.max(r, g, b, 0.05);
    this.targetTint
      .setRGB(r / maxCh, g / maxCh, b / maxCh)
      .lerp(new THREE.Color(1, 1, 1), 0.6);
  }
}

function computeFrameWidthRatio(measurements?: FrameMeasurements): number {
  if (!measurements) return 1;
  const opticalWidthMm =
    measurements.lensWidthMm * 2 + (measurements.bridgeWidthMm ?? 17) + 18;
  return THREE.MathUtils.clamp(
    opticalWidthMm / REFERENCE_FRAME_WIDTH_MM,
    0.97,
    1.06,
  );
}

export class VtoScene {
  private container: HTMLElement | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(MP_VERTICAL_FOV_DEG, 1, 0.05, 5);
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private resizeObserver: ResizeObserver | null = null;

  private hemiLight: THREE.HemisphereLight | null = null;
  private keyLight: THREE.DirectionalLight | null = null;
  private fillLight: THREE.DirectionalLight | null = null;
  private readonly ambientSampler = new AmbientLightSampler();
  private currentEnvIntensity = 0.5;
  private appliedEnvIntensity = -1;

  private readonly loader = new GLTFLoader();
  private dracoLoader: DRACOLoader | null = null;
  private readonly modelCache = new Map<string, THREE.Group>();
  private readonly poseSmoother = new PoseSmoother();
  private readonly headOccluder = new HeadOccluder();

  private readonly faceAnchorGroup = new THREE.Group();
  private readonly glassesSeatGroup = new THREE.Group();
  private readonly calibrationGroup = new THREE.Group();
  private activeGlassesGroup: THREE.Group | null = null;
  private activeLoadToken = 0;
  private activeFrameWidthRatio = 1;

  private fitMode: ViewportFitMode = 'cover';
  private mirrored = true;
  private lastMediaWidth = 0;
  private lastMediaHeight = 0;
  private lastFaceSeenMs = 0;
  private visibilityAlpha = 0;

  private readonly scratchMatrix = new THREE.Matrix4();
  private readonly scratchQuat = new THREE.Quaternion();
  private readonly scratchPos = new THREE.Vector3();
  private readonly scratchScale = new THREE.Vector3();
  private readonly scratchForward = new THREE.Vector3();
  private readonly scratchTint = new THREE.Color(1, 1, 1);

  constructor() {
    // Enable CORS loading for Cloudflare R2 and remote CDN .glb assets.
    this.loader.setCrossOrigin('anonymous');
    this.initDecoders();
  }

  private initDecoders(): void {
    if (!this.dracoLoader) {
      this.dracoLoader = new DRACOLoader();
      this.dracoLoader.setDecoderPath(DRACO_DECODER_PATH);
      this.loader.setDRACOLoader(this.dracoLoader);
    }
    this.loader.setMeshoptDecoder(MeshoptDecoder);
  }

  mount(options: VtoSceneOptions): void {
    this.dispose();
    this.initDecoders();

    const { container } = options;
    this.container = container;

    const canvas = document.createElement('canvas');
    canvas.className = 'block h-full w-full -scale-x-100';
    container.appendChild(canvas);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.85;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x000000, 0);

    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.envRenderTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    this.scene.environment = this.envRenderTarget.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    this.hemiLight = new THREE.HemisphereLight(0xffffff, 0x4b3b40, 0.68);
    this.keyLight = new THREE.DirectionalLight(0xffffff, 0.48);
    this.keyLight.position.set(0.35, 0.75, 1.0);
    this.fillLight = new THREE.DirectionalLight(0xfff5f7, 0.18);
    this.fillLight.position.set(-0.6, 0.2, 0.8);
    this.scene.add(this.hemiLight, this.keyLight, this.fillLight);

    this.glassesSeatGroup.position.set(
      0,
      BASE_SEAT_OFFSET_Y,
      BASE_SEAT_OFFSET_Z,
    );
    this.glassesSeatGroup.rotation.set(BASE_SEAT_ROTATION_X, 0, 0);
    this.glassesSeatGroup.add(this.calibrationGroup);

    this.faceAnchorGroup.visible = false;
    this.faceAnchorGroup.add(this.headOccluder.getMesh());
    this.faceAnchorGroup.add(this.glassesSeatGroup);
    this.scene.add(this.faceAnchorGroup);

    this.syncSizeAndProjection();
    this.resizeObserver = new ResizeObserver(() => {
      this.syncSizeAndProjection();
      this.render();
    });
    this.resizeObserver.observe(container);
  }

  setDisplayMode(mode: { fitMode: ViewportFitMode; mirrored: boolean }): void {
    const changed =
      this.fitMode !== mode.fitMode || this.mirrored !== mode.mirrored;
    this.fitMode = mode.fitMode;
    this.mirrored = mode.mirrored;

    if (this.renderer) {
      this.renderer.domElement.className = mode.mirrored
        ? 'block h-full w-full -scale-x-100'
        : 'block h-full w-full';
    }

    if (changed) {
      this.syncSizeAndProjection();
      this.render();
    }
  }

  setHeadOccluderDebugVisible(visible: boolean): void {
    this.headOccluder.setDebugVisible(visible);
    this.render();
  }

  private syncSizeAndProjection(): void {
    if (!this.container || !this.renderer) return;

    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);

    const containerAspect = width / height;
    this.camera.aspect = containerAspect;

    if (this.lastMediaWidth > 0 && this.lastMediaHeight > 0) {
      const mediaAspect = this.lastMediaWidth / this.lastMediaHeight;
      const adjustVerticalFov =
        this.fitMode === 'cover'
          ? mediaAspect < containerAspect
          : mediaAspect > containerAspect;

      if (adjustVerticalFov) {
        const halfVRad = THREE.MathUtils.degToRad(MP_VERTICAL_FOV_DEG) / 2;
        const effectiveHalfVRad = Math.atan(
          Math.tan(halfVRad) * (mediaAspect / containerAspect),
        );
        this.camera.fov = THREE.MathUtils.radToDeg(effectiveHalfVRad * 2);
      } else {
        this.camera.fov = MP_VERTICAL_FOV_DEG;
      }
    } else {
      this.camera.fov = MP_VERTICAL_FOV_DEG;
    }

    this.camera.updateProjectionMatrix();
  }

  async loadFrameModel(
    variant: FrameVariant,
    calibrationOverride?: ModelCalibration,
    measurements?: FrameMeasurements,
  ): Promise<void> {
    const token = ++this.activeLoadToken;
    const calibration = calibrationOverride ?? variant.calibration;
    this.activeFrameWidthRatio = computeFrameWidthRatio(measurements);

    let normalized = this.modelCache.get(variant.modelUrl);
    if (!normalized) {
      try {
        const gltf = await this.loader.loadAsync(variant.modelUrl);
        normalized = normalizeEyewearModel(gltf.scene, DEFAULT_EYEWEAR_WIDTH_M);
        normalized.renderOrder = 2;
        normalized.traverse((node) => {
          if (node instanceof THREE.Mesh) {
            const isLens =
              !Array.isArray(node.material) &&
              Boolean(
                node.material?.userData?.isProceduralLens ||
                  node.material?.userData?.isLens,
              );
            node.renderOrder = isLens ? 3 : 2;
          }
        });
        this.modelCache.set(variant.modelUrl, normalized);
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        console.error(
          `[VtoScene] Failed to load model ${variant.sku} (${variant.modelUrl}): ${detail}`,
          error,
        );
        throw error;
      }
    }

    if (token !== this.activeLoadToken) return;

    if (this.activeGlassesGroup && this.activeGlassesGroup !== normalized) {
      this.calibrationGroup.remove(this.activeGlassesGroup);
    }
    this.activeGlassesGroup = normalized;
    this.applyEnvIntensityToActiveModel(this.currentEnvIntensity);
    this.calibrationGroup.add(normalized);
    this.applyCalibration(calibration);
    this.render();
  }

  applyCalibration(calibration: ModelCalibration): void {
    this.calibrationGroup.position.set(
      calibration.offsetX,
      calibration.offsetY,
      calibration.offsetZ,
    );
    this.calibrationGroup.rotation.set(calibration.rotationX, 0, 0);
    this.calibrationGroup.scale.setScalar(calibration.scale);
    this.render();
  }

  updateFromTracking(
    tracking: FaceTrackingResult,
    videoElement: HTMLVideoElement,
    timestampMs: number,
  ): void {
    if (this.fitMode !== 'cover' || !this.mirrored) {
      this.setDisplayMode({ fitMode: 'cover', mirrored: true });
    }

    const videoWidth = videoElement.videoWidth;
    const videoHeight = videoElement.videoHeight;

    if (
      videoWidth > 0 &&
      videoHeight > 0 &&
      (videoWidth !== this.lastMediaWidth || videoHeight !== this.lastMediaHeight)
    ) {
      this.lastMediaWidth = videoWidth;
      this.lastMediaHeight = videoHeight;
      this.syncSizeAndProjection();
    }

    this.ambientSampler.sample(videoElement, timestampMs);
    this.updateAdaptiveLighting(false);

    if (!tracking.hasFace || !tracking.transformationMatrix || !tracking.landmarks) {
      if (this.faceAnchorGroup.visible) {
        this.visibilityAlpha = Math.max(0, this.visibilityAlpha - 0.16);
        const missingDuration = timestampMs - this.lastFaceSeenMs;
        if (this.visibilityAlpha <= 0.02 || missingDuration > FACE_LOSS_GRACE_MS) {
          this.faceAnchorGroup.visible = false;
          this.visibilityAlpha = 0;
          this.poseSmoother.reset();
        }
      }
      this.render();
      return;
    }

    if (!this.faceAnchorGroup.visible) {
      this.poseSmoother.reset();
      this.visibilityAlpha = 0.2;
    }
    this.lastFaceSeenMs = timestampMs;

    const rawPose = this.extractPoseFromTracking(
      tracking,
      videoWidth,
      videoHeight,
      timestampMs,
    );
    const smoothed = this.poseSmoother.smooth(rawPose);

    this.visibilityAlpha = Math.min(1, this.visibilityAlpha + 0.22);
    const easeScale = 0.9 + 0.1 * this.visibilityAlpha;

    this.faceAnchorGroup.visible = true;
    this.faceAnchorGroup.position.copy(smoothed.position);
    this.faceAnchorGroup.quaternion.copy(smoothed.quaternion);
    this.faceAnchorGroup.scale.setScalar(smoothed.scale * easeScale);

    this.render();
  }

  updateFromPhoto(
    tracking: FaceTrackingResult,
    imageElement: HTMLImageElement,
  ): void {
    this.setDisplayMode({ fitMode: 'contain', mirrored: false });

    const imgWidth = imageElement.naturalWidth;
    const imgHeight = imageElement.naturalHeight;
    if (imgWidth > 0 && imgHeight > 0) {
      this.lastMediaWidth = imgWidth;
      this.lastMediaHeight = imgHeight;
      this.syncSizeAndProjection();
    }

    this.ambientSampler.sample(imageElement, performance.now(), true);
    this.updateAdaptiveLighting(true);

    if (!tracking.hasFace || !tracking.transformationMatrix || !tracking.landmarks) {
      this.faceAnchorGroup.visible = false;
      this.visibilityAlpha = 0;
      this.poseSmoother.reset();
      this.render();
      return;
    }

    const rawPose = this.extractPoseFromTracking(
      tracking,
      imgWidth,
      imgHeight,
      performance.now(),
    );
    this.visibilityAlpha = 1;
    this.faceAnchorGroup.visible = true;
    this.faceAnchorGroup.position.copy(rawPose.position);
    this.faceAnchorGroup.quaternion.copy(rawPose.quaternion);
    this.faceAnchorGroup.scale.setScalar(rawPose.scale);
    this.render();
  }

  private updateAdaptiveLighting(immediate: boolean): void {
    if (!this.renderer || !this.hemiLight || !this.keyLight || !this.fillLight) {
      return;
    }

    const luma = this.ambientSampler.targetLuma;
    const blackFloor = this.ambientSampler.targetMinLuma;
    const haze = 1 - THREE.MathUtils.clamp(this.ambientSampler.targetContrast / 0.85, 0, 1);

    const targetExposure = THREE.MathUtils.clamp(
      MIN_EXPOSURE + luma * 0.35 + blackFloor * 0.08,
      MIN_EXPOSURE,
      MAX_EXPOSURE,
    );
    const targetEnv = THREE.MathUtils.clamp(
      MIN_ENV_INTENSITY + luma * 0.3,
      MIN_ENV_INTENSITY,
      MAX_ENV_INTENSITY,
    );
    const targetHemi = THREE.MathUtils.clamp(
      0.55 + luma * 0.22 + (haze + blackFloor) * 0.08,
      0.55,
      0.85,
    );
    const targetKey = THREE.MathUtils.clamp(0.35 + luma * 0.3, 0.35, 0.65);

    const lerpRate = immediate ? 1 : 0.08;
    this.renderer.toneMappingExposure = THREE.MathUtils.lerp(
      this.renderer.toneMappingExposure,
      targetExposure,
      lerpRate,
    );
    this.currentEnvIntensity = THREE.MathUtils.lerp(
      this.currentEnvIntensity,
      targetEnv,
      lerpRate,
    );
    this.hemiLight.intensity = THREE.MathUtils.lerp(
      this.hemiLight.intensity,
      targetHemi,
      lerpRate,
    );
    this.keyLight.intensity = THREE.MathUtils.lerp(
      this.keyLight.intensity,
      targetKey,
      lerpRate,
    );

    this.scratchTint.copy(this.ambientSampler.targetTint);
    this.hemiLight.color.lerp(this.scratchTint, lerpRate);
    this.keyLight.color.lerp(this.scratchTint, lerpRate);

    if (
      immediate ||
      Math.abs(this.currentEnvIntensity - this.appliedEnvIntensity) > 0.015
    ) {
      this.applyEnvIntensityToActiveModel(this.currentEnvIntensity);
    }
  }

  private applyEnvIntensityToActiveModel(envIntensity: number): void {
    if (!this.activeGlassesGroup) return;
    this.appliedEnvIntensity = envIntensity;

    this.activeGlassesGroup.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      const materials = Array.isArray(node.material)
        ? node.material
        : [node.material];

      for (const material of materials) {
        if (material && 'envMapIntensity' in material && !material.userData.isProceduralLens) {
          const isTransparentLens =
            Boolean(material.userData.isLens) ||
            (material.transparent && material.opacity < 0.9);
          (material as THREE.MeshStandardMaterial).envMapIntensity = isTransparentLens
            ? Math.min(0.85, envIntensity * 1.25)
            : envIntensity;
        }
      }
    });
  }

  clearPose(): void {
    this.faceAnchorGroup.visible = false;
    this.visibilityAlpha = 0;
    this.poseSmoother.reset();
    this.render();
  }

  private extractPoseFromTracking(
    tracking: FaceTrackingResult,
    mediaWidth: number,
    mediaHeight: number,
    timestampMs: number,
  ): FacePose {
    const data = tracking.transformationMatrix!;
    this.scratchMatrix.fromArray(data);

    // Defensive check in case a runtime returns row-major matrix ordering.
    if (
      Math.abs((data[15] ?? 1) - 1) < 1e-4 &&
      (Math.abs(data[3] ?? 0) > 0.1 ||
        Math.abs(data[7] ?? 0) > 0.1 ||
        Math.abs(data[11] ?? 0) > 0.1) &&
      Math.abs(data[12] ?? 0) < 1e-4 &&
      Math.abs(data[13] ?? 0) < 1e-4 &&
      Math.abs(data[14] ?? 0) < 1e-4
    ) {
      this.scratchMatrix.transpose();
    }

    this.scratchMatrix.decompose(
      this.scratchPos,
      this.scratchQuat,
      this.scratchScale,
    );
    this.scratchQuat.normalize();

    const rawZCm = this.scratchPos.z;
    const zSkullMeters =
      Number.isFinite(rawZCm) && rawZCm < -5
        ? THREE.MathUtils.clamp(rawZCm / 100, -2.5, -0.18)
        : -0.55;

    this.scratchForward.set(0, 0, 1).applyQuaternion(this.scratchQuat);
    const zNoseMeters = Math.min(
      -0.14,
      zSkullMeters + 0.04 * Math.max(0.2, this.scratchForward.z),
    );

    const mw = mediaWidth > 0 ? mediaWidth : 1280;
    const mh = mediaHeight > 0 ? mediaHeight : 720;
    const containerWidth = Math.max(1, this.container?.clientWidth ?? mw);
    const containerHeight = Math.max(1, this.container?.clientHeight ?? mh);

    const fitScale =
      this.fitMode === 'contain'
        ? Math.min(containerWidth / mw, containerHeight / mh)
        : Math.max(containerWidth / mw, containerHeight / mh);
    const cropScaleX = (mw * fitScale) / containerWidth;
    const cropScaleY = (mh * fitScale) / containerHeight;

    const {
      noseBridge,
      leftInnerEye,
      rightInnerEye,
      leftTemple,
      rightTemple,
    } = tracking.landmarks!;

    const innerMidX = (leftInnerEye.x + rightInnerEye.x) * 0.5;
    const innerMidY = (leftInnerEye.y + rightInnerEye.y) * 0.5;
    const anchorU = 0.7 * noseBridge.x + 0.3 * innerMidX;
    const anchorV = 0.7 * noseBridge.y + 0.3 * innerMidY;

    const ndcX = (2 * anchorU - 1) * cropScaleX;
    const ndcY = (1 - 2 * anchorV) * cropScaleY;

    const camTanHalfV = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    const camTanHalfH = camTanHalfV * this.camera.aspect;
    const noseDepth = -zNoseMeters;

    const posX = ndcX * camTanHalfH * noseDepth;
    const posY = ndcY * camTanHalfV * noseDepth;

    const mpTanHalfV = Math.tan(THREE.MathUtils.degToRad(MP_VERTICAL_FOV_DEG) / 2);
    const mpTanHalfH = mpTanHalfV * (mw / mh);
    const skullDepth = -zSkullMeters;

    const spanX = (rightTemple.x - leftTemple.x) * 2 * mpTanHalfH * skullDepth;
    const spanY = (rightTemple.y - leftTemple.y) * 2 * mpTanHalfV * skullDepth;
    const spanZ = (rightTemple.z - leftTemple.z) * 2 * mpTanHalfH * skullDepth;
    const templeSpan3DMeters = Math.hypot(spanX, spanY, spanZ);

    const targetFrameMeters =
      templeSpan3DMeters * 0.99 * this.activeFrameWidthRatio;
    const scale = THREE.MathUtils.clamp(
      targetFrameMeters / DEFAULT_EYEWEAR_WIDTH_M,
      0.58,
      1.45,
    );

    return {
      position: new THREE.Vector3(posX, posY, zNoseMeters),
      quaternion: this.scratchQuat.clone(),
      scale,
      timestampMs,
    };
  }

  render(): void {
    if (!this.renderer) return;
    this.renderer.render(this.scene, this.camera);
  }

  captureSnapshot(
    sourceElement: HTMLVideoElement | HTMLImageElement,
  ): string | null {
    if (!this.renderer) return null;

    const webglCanvas = this.renderer.domElement;
    const width = webglCanvas.width;
    const height = webglCanvas.height;
    if (width === 0 || height === 0) return null;

    const snapshotCanvas = document.createElement('canvas');
    snapshotCanvas.width = width;
    snapshotCanvas.height = height;

    const ctx = snapshotCanvas.getContext('2d');
    if (!ctx) return null;

    const { width: mw, height: mh, ready } = getMediaDimensions(sourceElement);
    if (ready && mw > 0 && mh > 0) {
      const targetAspect = width / height;
      const mediaAspect = mw / mh;

      if (this.fitMode === 'contain') {
        ctx.fillStyle = '#0a0a0a';
        ctx.fillRect(0, 0, width, height);

        const drawScale = Math.min(width / mw, height / mh);
        const dw = mw * drawScale;
        const dh = mh * drawScale;
        const dx = (width - dw) / 2;
        const dy = (height - dh) / 2;

        ctx.save();
        if (this.mirrored) {
          ctx.translate(width, 0);
          ctx.scale(-1, 1);
        }
        ctx.drawImage(sourceElement, 0, 0, mw, mh, dx, dy, dw, dh);
        ctx.restore();
      } else {
        let sx = 0;
        let sy = 0;
        let sw = mw;
        let sh = mh;

        if (mediaAspect > targetAspect) {
          sw = mh * targetAspect;
          sx = (mw - sw) / 2;
        } else {
          sh = mw / targetAspect;
          sy = (mh - sh) / 2;
        }

        ctx.save();
        if (this.mirrored) {
          ctx.translate(width, 0);
          ctx.scale(-1, 1);
        }
        ctx.drawImage(sourceElement, sx, sy, sw, sh, 0, 0, width, height);
        ctx.restore();
      }
    }

    this.render();
    ctx.save();
    if (this.mirrored) {
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
    }
    ctx.filter = 'blur(0.35px) contrast(0.94) saturate(0.95)';
    ctx.globalAlpha = 0.96;
    ctx.drawImage(webglCanvas, 0, 0, width, height);
    ctx.filter = 'none';
    ctx.globalAlpha = 1;
    ctx.restore();

    return snapshotCanvas.toDataURL('image/png');
  }

  dispose(): void {
    this.activeLoadToken++;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;

    if (this.activeGlassesGroup) {
      this.calibrationGroup.remove(this.activeGlassesGroup);
      this.activeGlassesGroup = null;
    }

    for (const cachedModel of this.modelCache.values()) {
      disposeObject3D(cachedModel);
    }
    this.modelCache.clear();

    this.headOccluder.dispose();
    this.dracoLoader?.dispose();
    this.dracoLoader = null;
    this.loader.setDRACOLoader(null);
    this.scene.clear();
    this.envRenderTarget?.dispose();
    this.envRenderTarget = null;

    this.hemiLight = null;
    this.keyLight = null;
    this.fillLight = null;
    this.appliedEnvIntensity = -1;

    if (this.renderer) {
      const canvas = this.renderer.domElement;
      this.renderer.dispose();
      canvas.remove();
      this.renderer = null;
    }

    this.container = null;
    this.lastMediaWidth = 0;
    this.lastMediaHeight = 0;
    this.visibilityAlpha = 0;
  }
}
