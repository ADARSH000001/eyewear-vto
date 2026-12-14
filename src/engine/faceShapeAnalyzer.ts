import type { FrameMeasurements } from '../types/catalog';
import type {
  FaceShape,
  FaceShapeInsight,
  FaceShapeMetrics,
  LandmarkPoint,
} from '../types/tracking';

const LANDMARK_FOREHEAD_LEFT = 54;
const LANDMARK_FOREHEAD_RIGHT = 284;
const LANDMARK_CHEEK_LEFT = 234;
const LANDMARK_CHEEK_RIGHT = 454;
const LANDMARK_JAW_LEFT = 172;
const LANDMARK_JAW_RIGHT = 397;
const LANDMARK_FOREHEAD_TOP = 10;
const LANDMARK_CHIN_BOTTOM = 152;

const STYLE_TIPS: Record<FaceShape, string> = {
  Oval: 'Balanced proportions suit geometric, round, and classic frames.',
  Round: 'Angular and structured rims add crisp definition.',
  Square: 'Soft round or curved edges balance a strong jawline.',
  Heart: 'Lighter or rounded lower rims complement a wider brow.',
  Oblong: 'Wider or taller frames add balanced horizontal proportion.',
};

function pixelDistance(
  a: LandmarkPoint,
  b: LandmarkPoint,
  width: number,
  height: number,
): number {
  return Math.hypot((b.x - a.x) * width, (b.y - a.y) * height);
}

export function extractFaceShapeMetrics(
  landmarks: readonly LandmarkPoint[],
  mediaWidth: number,
  mediaHeight: number,
): FaceShapeMetrics | null {
  const fL = landmarks[LANDMARK_FOREHEAD_LEFT];
  const fR = landmarks[LANDMARK_FOREHEAD_RIGHT];
  const cL = landmarks[LANDMARK_CHEEK_LEFT];
  const cR = landmarks[LANDMARK_CHEEK_RIGHT];
  const jL = landmarks[LANDMARK_JAW_LEFT];
  const jR = landmarks[LANDMARK_JAW_RIGHT];
  const top = landmarks[LANDMARK_FOREHEAD_TOP];
  const bottom = landmarks[LANDMARK_CHIN_BOTTOM];

  if (!fL || !fR || !cL || !cR || !jL || !jR || !top || !bottom) {
    return null;
  }

  const w = mediaWidth > 0 ? mediaWidth : 1;
  const h = mediaHeight > 0 ? mediaHeight : 1;

  const foreheadWidth = pixelDistance(fL, fR, w, h);
  const cheekboneWidth = pixelDistance(cL, cR, w, h);
  const jawlineWidth = pixelDistance(jL, jR, w, h);
  const faceLength = pixelDistance(top, bottom, w, h);

  if (cheekboneWidth <= 1e-4 || jawlineWidth <= 1e-4 || faceLength <= 1e-4) {
    return null;
  }

  return {
    foreheadWidth,
    cheekboneWidth,
    jawlineWidth,
    faceLength,
  };
}

export function classifyFaceShape(metrics: FaceShapeMetrics): FaceShapeInsight {
  const { foreheadWidth, cheekboneWidth, jawlineWidth, faceLength } = metrics;

  const lengthToCheek = faceLength / cheekboneWidth;
  const jawToCheek = jawlineWidth / cheekboneWidth;
  const foreheadToJaw = foreheadWidth / jawlineWidth;
  const foreheadToCheek = foreheadWidth / cheekboneWidth;

  let shape: FaceShape;
  if (lengthToCheek >= 1.5) {
    shape = 'Oblong';
  } else if (foreheadToJaw >= 1.15 && jawToCheek < 0.85) {
    shape = 'Heart';
  } else if (lengthToCheek <= 1.28 && jawToCheek >= 0.86 && foreheadToCheek >= 0.84) {
    shape = 'Square';
  } else if (lengthToCheek <= 1.24 && jawToCheek < 0.88) {
    shape = 'Round';
  } else {
    shape = 'Oval';
  }

  return { shape, tip: STYLE_TIPS[shape] };
}

export function getFrameFitLabel(
  shape: FaceShape,
  measurements?: FrameMeasurements,
): string {
  if (!measurements) return 'Great fit for this frame';

  if (shape === 'Round' || shape === 'Square') {
    return measurements.lensWidthMm >= 50
      ? 'Great fit for this frame'
      : 'Snug compact fit';
  }
  if (shape === 'Heart' || shape === 'Oblong') {
    return measurements.lensWidthMm <= 50
      ? 'Great fit for this frame'
      : 'Bold wide fit';
  }
  return 'Great fit for this frame';
}

export class FaceShapeStabilizer {
  private readonly windowSize: number;
  private samples: FaceShape[] = [];
  private stabilizedShape: FaceShape | null = null;

  constructor(windowSize = 20) {
    this.windowSize = windowSize;
  }

  push(metrics: FaceShapeMetrics): FaceShapeInsight | null {
    const current = classifyFaceShape(metrics).shape;
    this.samples.push(current);
    if (this.samples.length > this.windowSize) {
      this.samples.shift();
    }

    if (this.samples.length < this.windowSize) {
      return this.stabilizedShape
        ? { shape: this.stabilizedShape, tip: STYLE_TIPS[this.stabilizedShape] }
        : null;
    }

    const counts = new Map<FaceShape, number>();
    for (const shape of this.samples) {
      counts.set(shape, (counts.get(shape) ?? 0) + 1);
    }

    let winner: FaceShape = current;
    let maxVotes = -1;
    for (const [shape, votes] of counts.entries()) {
      if (votes > maxVotes) {
        maxVotes = votes;
        winner = shape;
      }
    }

    // Require clear majority (>= 60%) before switching away from an established shape.
    if (
      this.stabilizedShape === null ||
      winner === this.stabilizedShape ||
      maxVotes >= Math.ceil(this.windowSize * 0.6)
    ) {
      this.stabilizedShape = winner;
    }

    const active = this.stabilizedShape;
    return { shape: active, tip: STYLE_TIPS[active] };
  }

  reset(): void {
    this.samples = [];
    this.stabilizedShape = null;
  }
}
