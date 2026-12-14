import { AlertCircle, Camera, Upload } from 'lucide-react';
import type { CameraErrorState } from '../types/tracking';

interface CameraErrorOverlayProps {
  error: CameraErrorState | null;
  onStartCamera: () => void;
  onUploadPhoto: () => void;
}

export function CameraErrorOverlay({
  error,
  onStartCamera,
  onUploadPhoto,
}: CameraErrorOverlayProps) {
  const isAutoplayPrompt = error === null || error.code === 'autoplay_blocked';

  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-burgundy-tint/90 p-5 backdrop-blur-xs">
      <div className="w-full max-w-xs rounded-2xl border border-burgundy/15 bg-white p-6 text-center shadow-lg">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-burgundy/10 text-burgundy">
          {isAutoplayPrompt ? (
            <Camera className="h-6 w-6" />
          ) : (
            <AlertCircle className="h-6 w-6" />
          )}
        </div>

        <h2 className="text-base font-semibold text-ink">
          {isAutoplayPrompt ? '3D Virtual Try-On' : 'Camera Unavailable'}
        </h2>

        <p className="mt-1.5 text-xs leading-relaxed text-muted">
          {error
            ? error.message
            : 'Tap below to enable your front camera or upload a photo to preview frames.'}
        </p>

        <div className="mt-5 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onStartCamera}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-burgundy px-4 py-2.5 text-sm font-medium text-white transition hover:bg-burgundy-dark active:scale-[0.99]"
          >
            <Camera className="h-4 w-4" />
            {isAutoplayPrompt ? 'Tap to Start Camera' : 'Retry Camera'}
          </button>

          <button
            type="button"
            onClick={onUploadPhoto}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-burgundy/25 bg-white px-4 py-2 text-xs font-medium text-burgundy transition hover:bg-burgundy-tint"
          >
            <Upload className="h-3.5 w-3.5" />
            Try With a Photo
          </button>
        </div>
      </div>
    </div>
  );
}
