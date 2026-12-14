export interface ModelCalibration {
  scale: number;
  offsetX: number;
  offsetY: number;
  offsetZ: number;
  rotationX: number;
}

export interface FrameMeasurements {
  lensWidthMm: number;
  bridgeWidthMm?: number;
  templeLengthMm: number;
}

export interface FrameVariant {
  sku: string;
  colorCode: string;
  colorName: string;
  swatchHex: string;
  modelUrl: string;
  calibration: ModelCalibration;
}

export interface FrameFamily {
  id: string;
  name: string;
  measurements: FrameMeasurements;
  variants: FrameVariant[];
}

export interface CatalogData {
  version: string;
  families: FrameFamily[];
}
