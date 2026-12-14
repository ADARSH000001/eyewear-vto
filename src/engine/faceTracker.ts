import {
  FaceLandmarker,
  FilesetResolver,
  type FaceLandmarkerResult,
} from '@mediapipe/tasks-vision';
import type { FaceTrackingResult, KeyFaceLandmarks } from '../types/tracking';
import { extractFaceShapeMetrics } from './faceShapeAnalyzer';

const WASM_BASE_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/wasm';
const FACE_LANDMARKER_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

const LANDMARK_NOSE_BRIDGE = 168;
const LANDMARK_LEFT_INNER_EYE = 133;
const LANDMARK_RIGHT_INNER_EYE = 362;
const LANDMARK_LEFT_OUTER_EYE = 33;
const LANDMARK_RIGHT_OUTER_EYE = 263;
const LANDMARK_LEFT_TEMPLE = 234;
const LANDMARK_RIGHT_TEMPLE = 454;

function emptyResult(timestampMs: number): FaceTrackingResult {
  return {
    hasFace: false,
    transformationMatrix: null,
    landmarks: null,
    faceShapeMetrics: null,
    faceWidthNormalized: 0,
    interEyeDistanceNormalized: 0,
    timestampMs,
  };
}

async function createLandmarkerWithFallback(
  runningMode: 'VIDEO' | 'IMAGE',
): Promise<FaceLandmarker> {
  const visionFileset = await FilesetResolver.forVisionTasks(WASM_BASE_URL);

  try {
    return await FaceLandmarker.createFromOptions(visionFileset, {
      baseOptions: {
        modelAssetPath: FACE_LANDMARKER_MODEL_URL,
        delegate: 'GPU',
      },
      runningMode,
      numFaces: 1,
      outputFacialTransformationMatrixes: true,
      outputFaceBlendshapes: false,
    });
  } catch (gpuError) {
    console.warn(
      `[FaceTracker] GPU delegate unavailable for ${runningMode} mode, falling back to CPU`,
      gpuError,
    );
    return FaceLandmarker.createFromOptions(visionFileset, {
      baseOptions: {
        modelAssetPath: FACE_LANDMARKER_MODEL_URL,
        delegate: 'CPU',
      },
      runningMode,
      numFaces: 1,
      outputFacialTransformationMatrixes: true,
      outputFaceBlendshapes: false,
    });
  }
}

function extractTrackingResult(
  result: FaceLandmarkerResult,
  mediaWidth: number,
  mediaHeight: number,
  timestampMs: number,
  skipFaceShape = false,
): FaceTrackingResult {
  const face = result.faceLandmarks[0];
  if (!face || face.length === 0) {
    return emptyResult(timestampMs);
  }

  const noseBridge = face[LANDMARK_NOSE_BRIDGE];
  const leftInnerEye = face[LANDMARK_LEFT_INNER_EYE];
  const rightInnerEye = face[LANDMARK_RIGHT_INNER_EYE];
  const leftOuterEye = face[LANDMARK_LEFT_OUTER_EYE];
  const rightOuterEye = face[LANDMARK_RIGHT_OUTER_EYE];
  const leftTemple = face[LANDMARK_LEFT_TEMPLE];
  const rightTemple = face[LANDMARK_RIGHT_TEMPLE];

  if (
    !noseBridge ||
    !leftInnerEye ||
    !rightInnerEye ||
    !leftOuterEye ||
    !rightOuterEye ||
    !leftTemple ||
    !rightTemple
  ) {
    return emptyResult(timestampMs);
  }

  const rawMatrix = result.facialTransformationMatrixes[0];
  const transformationMatrix =
    rawMatrix && rawMatrix.data.length >= 16
      ? new Float32Array(rawMatrix.data.slice(0, 16))
      : null;

  const landmarks: KeyFaceLandmarks = {
    noseBridge: { x: noseBridge.x, y: noseBridge.y, z: noseBridge.z },
    leftInnerEye: { x: leftInnerEye.x, y: leftInnerEye.y, z: leftInnerEye.z },
    rightInnerEye: { x: rightInnerEye.x, y: rightInnerEye.y, z: rightInnerEye.z },
    leftOuterEye: { x: leftOuterEye.x, y: leftOuterEye.y, z: leftOuterEye.z },
    rightOuterEye: { x: rightOuterEye.x, y: rightOuterEye.y, z: rightOuterEye.z },
    leftTemple: { x: leftTemple.x, y: leftTemple.y, z: leftTemple.z },
    rightTemple: { x: rightTemple.x, y: rightTemple.y, z: rightTemple.z },
  };

  // Only compute face shape when head is approximately front-facing so yaw doesn't skew width ratios.
  const isFrontFacing =
    transformationMatrix === null ||
    Math.abs(transformationMatrix[10] ?? 1) >= 0.9;

  const faceShapeMetrics =
    !skipFaceShape && isFrontFacing
      ? extractFaceShapeMetrics(face, mediaWidth, mediaHeight)
      : null;

  const faceWidthNormalized = Math.hypot(
    rightTemple.x - leftTemple.x,
    rightTemple.y - leftTemple.y,
  );
  const interEyeDistanceNormalized = Math.hypot(
    rightOuterEye.x - leftOuterEye.x,
    rightOuterEye.y - leftOuterEye.y,
  );

  return {
    hasFace: true,
    transformationMatrix,
    landmarks,
    faceShapeMetrics,
    faceWidthNormalized,
    interEyeDistanceNormalized,
    timestampMs,
  };
}

export class FaceTracker {
  private videoLandmarker: FaceLandmarker | null = null;
  private imageLandmarker: FaceLandmarker | null = null;
  private videoInitPromise: Promise<void> | null = null;
  private imageInitPromise: Promise<FaceLandmarker> | null = null;
  private disposed = false;
  private lastTimestampMs = -1;

  async initialize(): Promise<void> {
    if (this.videoLandmarker) return;
    if (this.videoInitPromise) return this.videoInitPromise;

    this.disposed = false;
    this.videoInitPromise = (async () => {
      const created = await createLandmarkerWithFallback('VIDEO');
      if (this.disposed) {
        created.close();
        return;
      }
      this.videoLandmarker = created;
    })();

    try {
      await this.videoInitPromise;
    } catch (error) {
      this.videoInitPromise = null;
      throw error;
    }
  }

  private async ensureImageLandmarker(): Promise<FaceLandmarker> {
    if (this.imageLandmarker) return this.imageLandmarker;
    if (this.imageInitPromise) return this.imageInitPromise;

    this.imageInitPromise = (async () => {
      const created = await createLandmarkerWithFallback('IMAGE');
      if (this.disposed) {
        created.close();
        throw new Error('FaceTracker was disposed');
      }
      this.imageLandmarker = created;
      return created;
    })();

    try {
      return await this.imageInitPromise;
    } catch (error) {
      this.imageInitPromise = null;
      throw error;
    }
  }

  detectForVideo(video: HTMLVideoElement, timestampMs: number): FaceTrackingResult {
    if (
      !this.videoLandmarker ||
      video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
      video.videoWidth === 0 ||
      video.videoHeight === 0
    ) {
      return emptyResult(timestampMs);
    }

    const safeTimestamp = Math.max(timestampMs, this.lastTimestampMs + 0.01);
    this.lastTimestampMs = safeTimestamp;

    const result = this.videoLandmarker.detectForVideo(video, safeTimestamp);
    return extractTrackingResult(
      result,
      video.videoWidth,
      video.videoHeight,
      timestampMs,
    );
  }

  async detectForImage(image: HTMLImageElement): Promise<FaceTrackingResult> {
    if (!image.complete || image.naturalWidth === 0 || image.naturalHeight === 0) {
      return emptyResult(performance.now());
    }

    const landmarker = await this.ensureImageLandmarker();
    if (this.disposed) {
      return emptyResult(performance.now());
    }

    const result = landmarker.detect(image);
    return extractTrackingResult(
      result,
      image.naturalWidth,
      image.naturalHeight,
      performance.now(),
    );
  }

  isReady(): boolean {
    return this.videoLandmarker !== null;
  }

  dispose(): void {
    this.disposed = true;
    this.videoLandmarker?.close();
    this.imageLandmarker?.close();
    this.videoLandmarker = null;
    this.imageLandmarker = null;
    this.videoInitPromise = null;
    this.imageInitPromise = null;
    this.lastTimestampMs = -1;
  }
}
