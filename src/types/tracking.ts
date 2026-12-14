import type * as THREE from 'three';

export type CameraStatus =
  | 'idle'
  | 'starting'
  | 'active'
  | 'autoplay_blocked'
  | 'error';

export type TrackingStatus =
  | 'idle'
  | 'initializing'
  | 'ready'
  | 'tracking'
  | 'no-face'
  | 'error';

export type CameraErrorCode =
  | 'autoplay_blocked'
  | 'permission_denied'
  | 'not_found'
  | 'in_use'
  | 'timeout'
  | 'unsupported'
  | 'unknown';

export interface CameraErrorState {
  code: CameraErrorCode;
  message: string;
}

export interface LandmarkPoint {
  x: number;
  y: number;
  z: number;
}

export interface KeyFaceLandmarks {
  /** Index 168: Nose bridge between eyebrows */
  noseBridge: LandmarkPoint;
  /** Index 133: Left inner eye corner */
  leftInnerEye: LandmarkPoint;
  /** Index 362: Right inner eye corner */
  rightInnerEye: LandmarkPoint;
  /** Index 33: Left outer eye corner */
  leftOuterEye: LandmarkPoint;
  /** Index 263: Right outer eye corner */
  rightOuterEye: LandmarkPoint;
  /** Index 234: Left temple boundary */
  leftTemple: LandmarkPoint;
  /** Index 454: Right temple boundary */
  rightTemple: LandmarkPoint;
}

export type FaceShape = 'Oval' | 'Round' | 'Square' | 'Heart' | 'Oblong';

export interface FaceShapeMetrics {
  /** Landmark 54 <-> 284 in normalized units */
  foreheadWidth: number;
  /** Landmark 234 <-> 454 in normalized units */
  cheekboneWidth: number;
  /** Landmark 172 <-> 397 in normalized units */
  jawlineWidth: number;
  /** Landmark 10 <-> 152 in normalized units */
  faceLength: number;
}

export interface FaceShapeInsight {
  shape: FaceShape;
  tip: string;
}

export interface FaceTrackingResult {
  hasFace: boolean;
  /** 4x4 column-major facial transformation matrix from MediaPipe FaceLandmarker. */
  transformationMatrix: Float32Array | null;
  landmarks: KeyFaceLandmarks | null;
  faceShapeMetrics: FaceShapeMetrics | null;
  /** Normalized Euclidean distance between left (234) and right (454) temples. */
  faceWidthNormalized: number;
  /** Normalized Euclidean distance between outer eye corners (33 and 263). */
  interEyeDistanceNormalized: number;
  timestampMs: number;
}

export interface FacePose {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  scale: number;
  timestampMs: number;
}
