import * as THREE from 'three';
import type { FacePose } from '../types/tracking';

export interface PoseSmootherConfig {
  minCutoff?: number;
  positionBeta?: number;
  scaleBeta?: number;
  rotationBeta?: number;
  dCutoff?: number;
}

function smoothingAlpha(cutoffHz: number, dtSec: number): number {
  const tau = 1 / (2 * Math.PI * Math.max(cutoffHz, 1e-4));
  return 1 / (1 + tau / dtSec);
}

class OneEuroScalar {
  private readonly minCutoff: number;
  private readonly beta: number;
  private readonly dCutoff: number;
  private prevRaw: number | null = null;
  private prevFiltered: number | null = null;
  private prevDerivative = 0;

  constructor(minCutoff: number, beta: number, dCutoff: number) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
  }

  filter(value: number, dtSec: number): number {
    if (this.prevRaw === null || this.prevFiltered === null) {
      this.prevRaw = value;
      this.prevFiltered = value;
      this.prevDerivative = 0;
      return value;
    }

    const rawDerivative = (value - this.prevRaw) / dtSec;
    const dAlpha = smoothingAlpha(this.dCutoff, dtSec);
    const filteredDerivative =
      dAlpha * rawDerivative + (1 - dAlpha) * this.prevDerivative;

    const cutoff = this.minCutoff + this.beta * Math.abs(filteredDerivative);
    const alpha = smoothingAlpha(cutoff, dtSec);
    const filtered = alpha * value + (1 - alpha) * this.prevFiltered;

    this.prevRaw = value;
    this.prevFiltered = filtered;
    this.prevDerivative = filteredDerivative;
    return filtered;
  }

  reset(): void {
    this.prevRaw = null;
    this.prevFiltered = null;
    this.prevDerivative = 0;
  }
}

export class PoseSmoother {
  private readonly minCutoff: number;
  private readonly rotationBeta: number;
  private readonly dCutoff: number;

  private readonly posX: OneEuroScalar;
  private readonly posY: OneEuroScalar;
  private readonly posZ: OneEuroScalar;
  private readonly scaleFilter: OneEuroScalar;

  private prevTimestampMs: number | null = null;
  private prevQuat: THREE.Quaternion | null = null;
  private prevRawQuat: THREE.Quaternion | null = null;
  private prevAngVel = 0;
  private readonly scratchQuat = new THREE.Quaternion();

  constructor(config: PoseSmootherConfig = {}) {
    this.minCutoff = config.minCutoff ?? 1.2;
    const positionBeta = config.positionBeta ?? 12.0;
    const scaleBeta = config.scaleBeta ?? 4.0;
    this.rotationBeta = config.rotationBeta ?? 1.8;
    this.dCutoff = config.dCutoff ?? 1.0;

    this.posX = new OneEuroScalar(this.minCutoff, positionBeta, this.dCutoff);
    this.posY = new OneEuroScalar(this.minCutoff, positionBeta, this.dCutoff);
    this.posZ = new OneEuroScalar(this.minCutoff, positionBeta, this.dCutoff);
    this.scaleFilter = new OneEuroScalar(this.minCutoff, scaleBeta, this.dCutoff);
  }

  smooth(rawPose: FacePose): FacePose {
    const dtSec =
      this.prevTimestampMs === null
        ? 1 / 60
        : Math.min(0.2, Math.max(1 / 240, (rawPose.timestampMs - this.prevTimestampMs) / 1000));
    this.prevTimestampMs = rawPose.timestampMs;

    const position = new THREE.Vector3(
      this.posX.filter(rawPose.position.x, dtSec),
      this.posY.filter(rawPose.position.y, dtSec),
      this.posZ.filter(rawPose.position.z, dtSec),
    );

    const scale = this.scaleFilter.filter(rawPose.scale, dtSec);
    const quaternion = this.smoothQuaternion(rawPose.quaternion, dtSec);

    return {
      position,
      quaternion,
      scale,
      timestampMs: rawPose.timestampMs,
    };
  }

  private smoothQuaternion(target: THREE.Quaternion, dtSec: number): THREE.Quaternion {
    this.scratchQuat.copy(target).normalize();

    if (!this.prevQuat || !this.prevRawQuat) {
      this.prevQuat = this.scratchQuat.clone();
      this.prevRawQuat = this.scratchQuat.clone();
      this.prevAngVel = 0;
      return this.prevQuat.clone();
    }

    // Ensure shortest-path slerp across antipodal quaternions.
    if (this.prevQuat.dot(this.scratchQuat) < 0) {
      this.scratchQuat.set(
        -this.scratchQuat.x,
        -this.scratchQuat.y,
        -this.scratchQuat.z,
        -this.scratchQuat.w,
      );
    }

    const rawDot = THREE.MathUtils.clamp(Math.abs(this.prevRawQuat.dot(this.scratchQuat)), 0, 1);
    const rawAngle = 2 * Math.acos(rawDot);
    const rawAngVel = rawAngle / dtSec;

    const dAlpha = smoothingAlpha(this.dCutoff, dtSec);
    this.prevAngVel = dAlpha * rawAngVel + (1 - dAlpha) * this.prevAngVel;

    const cutoff = this.minCutoff + this.rotationBeta * this.prevAngVel;
    const alpha = smoothingAlpha(cutoff, dtSec);

    this.prevQuat.slerp(this.scratchQuat, alpha).normalize();
    this.prevRawQuat.copy(this.scratchQuat);

    return this.prevQuat.clone();
  }

  reset(): void {
    this.posX.reset();
    this.posY.reset();
    this.posZ.reset();
    this.scaleFilter.reset();
    this.prevTimestampMs = null;
    this.prevQuat = null;
    this.prevRawQuat = null;
    this.prevAngVel = 0;
  }
}
