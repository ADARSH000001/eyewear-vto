import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
} from 'react';
import {
  Camera,
  Heart,
  Loader2,
  Maximize2,
  Minimize2,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { CameraManager } from '../engine/cameraManager';
import { FaceShapeStabilizer, classifyFaceShape } from '../engine/faceShapeAnalyzer';
import { FaceTracker } from '../engine/faceTracker';
import { VtoScene } from '../engine/vtoScene';
import type {
  FrameFamily,
  FrameVariant,
  ModelCalibration,
} from '../types/catalog';
import type {
  CameraErrorState,
  CameraStatus,
  FaceShapeInsight,
  FaceTrackingResult,
  TrackingStatus,
} from '../types/tracking';
import { CameraErrorOverlay } from './CameraErrorOverlay';

interface TryOnViewportProps {
  activeFamily: FrameFamily | null;
  activeVariant: FrameVariant | null;
  activeCalibration: ModelCalibration | null;
  showHeadOccluder: boolean;
  isExpanded: boolean;
  wishlisted: boolean;
  photoPreviewUrl: string | null;
  snapshotCaptureRef: MutableRefObject<(() => string | null) | null>;
  onSnapshot: () => void;
  onUploadPhoto: () => void;
  onToggleWishlist: () => void;
  onToggleExpand: () => void;
  onFaceShapeDetected: (insight: FaceShapeInsight | null) => void;
  onCameraResumed?: () => void;
}

const STATUS_LABELS: Record<TrackingStatus, string> = {
  idle: 'Starting',
  initializing: 'Loading Tracker',
  ready: 'Camera Ready',
  tracking: 'Face Tracked',
  'no-face': 'Align Face',
  error: 'Camera Issue',
};

function formatMeasurements(family: FrameFamily): string {
  const { lensWidthMm, bridgeWidthMm, templeLengthMm } = family.measurements;
  return bridgeWidthMm !== undefined
    ? `${lensWidthMm}-${bridgeWidthMm}-${templeLengthMm} mm`
    : `${lensWidthMm}-${templeLengthMm} mm`;
}

export function TryOnViewport({
  activeFamily,
  activeVariant,
  activeCalibration,
  showHeadOccluder,
  isExpanded,
  wishlisted,
  photoPreviewUrl,
  snapshotCaptureRef,
  onSnapshot,
  onUploadPhoto,
  onToggleWishlist,
  onToggleExpand,
  onFaceShapeDetected,
  onCameraResumed,
}: TryOnViewportProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const photoImgRef = useRef<HTMLImageElement | null>(null);
  const canvasContainerRef = useRef<HTMLDivElement | null>(null);

  const cameraManagerRef = useRef<CameraManager | null>(null);
  const faceTrackerRef = useRef<FaceTracker | null>(null);
  const vtoSceneRef = useRef<VtoScene | null>(null);
  const trackingStatusRef = useRef<TrackingStatus>('idle');
  const faceShapeStabilizerRef = useRef(new FaceShapeStabilizer(20));
  const lastReportedShapeRef = useRef<string | null>(null);

  const photoTrackingRef = useRef<FaceTrackingResult | null>(null);
  const photoSessionRef = useRef(0);
  const photoUrlRef = useRef<string | null>(photoPreviewUrl);
  photoUrlRef.current = photoPreviewUrl;

  const [cameraStatus, setCameraStatus] = useState<CameraStatus>('starting');
  const [trackingStatus, setTrackingStatus] = useState<TrackingStatus>('initializing');
  const [cameraError, setCameraError] = useState<CameraErrorState | null>(null);
  const [isModelLoading, setIsModelLoading] = useState(false);
  const [modelError, setModelError] = useState<string | null>(null);
  const [isPhotoAnalyzing, setIsPhotoAnalyzing] = useState(false);
  const [photoNoFace, setPhotoNoFace] = useState(false);

  const updateTrackingStatus = useCallback((next: TrackingStatus) => {
    if (trackingStatusRef.current === next) return;
    trackingStatusRef.current = next;
    setTrackingStatus(next);
  }, []);

  const reportFaceShape = useCallback(
    (insight: FaceShapeInsight | null) => {
      const nextKey = insight?.shape ?? null;
      if (lastReportedShapeRef.current === nextKey) return;
      lastReportedShapeRef.current = nextKey;
      onFaceShapeDetected(insight);
    },
    [onFaceShapeDetected],
  );

  const startCameraSession = useCallback(async () => {
    const videoEl = videoRef.current;
    const cameraManager = cameraManagerRef.current;
    if (!videoEl || !cameraManager) return;

    photoSessionRef.current++;
    photoTrackingRef.current = null;
    setIsPhotoAnalyzing(false);
    setPhotoNoFace(false);
    faceShapeStabilizerRef.current.reset();
    reportFaceShape(null);

    vtoSceneRef.current?.setDisplayMode({ fitMode: 'cover', mirrored: true });
    vtoSceneRef.current?.clearPose();
    onCameraResumed?.();
    setCameraError(null);
    setCameraStatus('starting');

    const result = await cameraManager.startCamera(videoEl);
    if (result.status === 'active') {
      setCameraStatus('active');
      setCameraError(null);
      updateTrackingStatus(
        faceTrackerRef.current?.isReady() ? 'no-face' : 'initializing',
      );
      return;
    }

    if (result.status === 'autoplay_blocked') {
      setCameraStatus('autoplay_blocked');
      setCameraError(result.error);
      updateTrackingStatus('idle');
      return;
    }

    setCameraStatus('error');
    setCameraError(result.error);
    updateTrackingStatus('error');
  }, [onCameraResumed, reportFaceShape, updateTrackingStatus]);

  useEffect(() => {
    const container = canvasContainerRef.current;
    if (!container) return;

    const cameraManager = new CameraManager();
    const faceTracker = new FaceTracker();
    const vtoScene = new VtoScene();

    cameraManagerRef.current = cameraManager;
    faceTrackerRef.current = faceTracker;
    vtoSceneRef.current = vtoScene;

    vtoScene.mount({ container });
    snapshotCaptureRef.current = () => {
      if (photoUrlRef.current && photoImgRef.current) {
        return vtoScene.captureSnapshot(photoImgRef.current);
      }

      const videoEl = videoRef.current;
      if (
        !videoEl ||
        !cameraManager.isActive() ||
        videoEl.paused ||
        videoEl.readyState < HTMLMediaElement.HAVE_CURRENT_DATA
      ) {
        return null;
      }
      return vtoScene.captureSnapshot(videoEl);
    };

    let disposed = false;

    void faceTracker
      .initialize()
      .then(() => {
        if (disposed || photoUrlRef.current) return;
        if (cameraManager.isActive()) {
          updateTrackingStatus('no-face');
        } else {
          updateTrackingStatus('ready');
        }
      })
      .catch((error) => {
        if (disposed) return;
        console.error('[TryOnViewport] FaceTracker initialization failed', error);
        updateTrackingStatus('error');
      });

    if (!photoPreviewUrl) {
      void startCameraSession();
    }

    return () => {
      disposed = true;
      snapshotCaptureRef.current = null;
      cameraManager.stopCamera(videoRef.current);
      faceTracker.dispose();
      vtoScene.dispose();
      cameraManagerRef.current = null;
      faceTrackerRef.current = null;
      vtoSceneRef.current = null;
    };
    // Run once on mount/unmount; photoPreviewUrl transitions are handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Enter 3D Photo-Upload mode cleanly when photoPreviewUrl is provided.
  useEffect(() => {
    if (!photoPreviewUrl) return;

    photoSessionRef.current++;
    photoTrackingRef.current = null;
    cameraManagerRef.current?.stopCamera(videoRef.current);
    vtoSceneRef.current?.setDisplayMode({ fitMode: 'contain', mirrored: false });
    vtoSceneRef.current?.clearPose();
    faceShapeStabilizerRef.current.reset();
    reportFaceShape(null);

    setCameraError(null);
    setCameraStatus('idle');
    setIsPhotoAnalyzing(true);
    setPhotoNoFace(false);
    updateTrackingStatus('initializing');
  }, [photoPreviewUrl, reportFaceShape, updateTrackingStatus]);

  const analyzeUploadedPhoto = useCallback(
    async (imgEl: HTMLImageElement) => {
      const tracker = faceTrackerRef.current;
      const scene = vtoSceneRef.current;
      if (!tracker || !scene) return;

      const session = ++photoSessionRef.current;
      setIsPhotoAnalyzing(true);
      setPhotoNoFace(false);

      try {
        const tracking = await tracker.detectForImage(imgEl);
        if (session !== photoSessionRef.current || !photoUrlRef.current) return;

        photoTrackingRef.current = tracking;
        setIsPhotoAnalyzing(false);

        if (tracking.hasFace) {
          scene.updateFromPhoto(tracking, imgEl);
          updateTrackingStatus('tracking');
          if (tracking.faceShapeMetrics) {
            reportFaceShape(classifyFaceShape(tracking.faceShapeMetrics));
          }
        } else {
          scene.clearPose();
          setPhotoNoFace(true);
          updateTrackingStatus('no-face');
        }
      } catch (error) {
        if (session !== photoSessionRef.current) return;
        console.error('[TryOnViewport] Photo face detection failed', error);
        setIsPhotoAnalyzing(false);
        setPhotoNoFace(true);
        updateTrackingStatus('error');
      }
    },
    [reportFaceShape, updateTrackingStatus],
  );

  // Re-align static photo overlay on window resize.
  useEffect(() => {
    if (!photoPreviewUrl) return;

    const handleResize = () => {
      if (photoTrackingRef.current && photoImgRef.current) {
        vtoSceneRef.current?.updateFromPhoto(
          photoTrackingRef.current,
          photoImgRef.current,
        );
      }
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [photoPreviewUrl]);

  // Live webcam tracking & Three.js render loop.
  useEffect(() => {
    if (cameraStatus !== 'active' || photoPreviewUrl) return;

    let rafId = 0;
    let lastVideoTime = -1;

    const tick = () => {
      const videoEl = videoRef.current;
      const tracker = faceTrackerRef.current;
      const scene = vtoSceneRef.current;

      if (
        videoEl &&
        scene &&
        tracker &&
        tracker.isReady() &&
        videoEl.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
        videoEl.videoWidth > 0 &&
        videoEl.videoHeight > 0
      ) {
        if (videoEl.currentTime !== lastVideoTime) {
          lastVideoTime = videoEl.currentTime;
          const now = performance.now();
          const tracking = tracker.detectForVideo(videoEl, now);
          scene.updateFromTracking(tracking, videoEl, now);
          updateTrackingStatus(tracking.hasFace ? 'tracking' : 'no-face');

          if (tracking.faceShapeMetrics) {
            const stabilized = faceShapeStabilizerRef.current.push(
              tracking.faceShapeMetrics,
            );
            if (stabilized) {
              reportFaceShape(stabilized);
            }
          }
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [cameraStatus, photoPreviewUrl, reportFaceShape, updateTrackingStatus]);

  // Load selected 3D eyewear GLB whenever activeVariant changes (live video or photo mode).
  useEffect(() => {
    const scene = vtoSceneRef.current;
    if (!scene || !activeVariant) return;

    let cancelled = false;
    setIsModelLoading(true);
    setModelError(null);

    void scene
      .loadFrameModel(
        activeVariant,
        activeCalibration ?? activeVariant.calibration,
        activeFamily?.measurements,
      )
      .then(() => {
        if (cancelled) return;
        setIsModelLoading(false);
        if (photoUrlRef.current && photoTrackingRef.current && photoImgRef.current) {
          scene.updateFromPhoto(photoTrackingRef.current, photoImgRef.current);
        }
      })
      .catch((error) => {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : String(error);
        console.error(
          `[TryOnViewport] Failed to load model ${activeVariant.sku} (${activeVariant.modelUrl}): ${message}`,
          error,
        );
        setIsModelLoading(false);
        setModelError(`Unable to load ${activeVariant.sku}`);
      });

    return () => {
      cancelled = true;
    };
    // Calibration updates are applied immediately by the dedicated effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeVariant, activeFamily]);

  useEffect(() => {
    if (!activeCalibration) return;
    vtoSceneRef.current?.applyCalibration(activeCalibration);
  }, [activeCalibration]);

  useEffect(() => {
    vtoSceneRef.current?.setHeadOccluderDebugVisible(showHeadOccluder);
  }, [showHeadOccluder]);

  const showOverlay =
    !photoPreviewUrl &&
    (cameraStatus === 'autoplay_blocked' || cameraStatus === 'error');

  const showCenterFaceHint =
    !photoPreviewUrl &&
    cameraStatus === 'active' &&
    trackingStatus === 'no-face';

  return (
    <section
      aria-label="Virtual Try-On Viewport"
      className="relative flex-1 overflow-hidden bg-burgundy-tint md:h-full md:rounded-2xl md:border md:border-burgundy/15 md:shadow-sm"
    >
      <video
        ref={videoRef}
        playsInline
        muted
        autoPlay
        className={`h-full w-full -scale-x-100 object-cover ${
          photoPreviewUrl ? 'hidden' : 'block'
        }`}
      />

      {photoPreviewUrl && (
        <img
          ref={photoImgRef}
          src={photoPreviewUrl}
          alt="Uploaded 3D try-on preview"
          onLoad={(event) => void analyzeUploadedPhoto(event.currentTarget)}
          className="absolute inset-0 h-full w-full bg-neutral-950 object-contain"
        />
      )}

      {/* Transparent WebGL layer with optical softness & black-level blend matching webcam */}
      <div
        ref={canvasContainerRef}
        className="pointer-events-none absolute inset-0 z-10"
        style={{
          filter: 'blur(0.35px) contrast(0.94) saturate(0.95)',
          opacity: 0.96,
        }}
      />

      {/* Top HUD */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-30 flex items-start justify-between gap-2 p-3 md:p-4">
        {activeFamily && activeVariant ? (
          <div className="rounded-xl border border-burgundy/15 bg-white/92 px-3 py-1.5 shadow-xs backdrop-blur-xs">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-ink">
                {activeFamily.name}
              </span>
              <span className="rounded bg-burgundy-tint px-1.5 py-0.5 text-[10px] font-semibold text-burgundy">
                {activeVariant.colorCode}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-muted">
              {formatMeasurements(activeFamily)}
            </p>
          </div>
        ) : (
          <div />
        )}

        <div className="flex flex-col items-end gap-1.5">
          <div className="flex items-center gap-1.5">
            {photoPreviewUrl ? (
              <button
                type="button"
                onClick={() => void startCameraSession()}
                className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-burgundy/25 bg-white/95 px-3 py-1.5 text-[11px] font-semibold text-burgundy shadow-sm backdrop-blur-xs transition hover:bg-burgundy-tint"
              >
                <RefreshCw className="h-3 w-3" />
                <span>Back to Live Camera</span>
              </button>
            ) : (
              <div className="inline-flex items-center gap-1.5 rounded-full border border-burgundy/15 bg-white/92 px-2.5 py-1 text-[11px] font-medium text-ink shadow-xs backdrop-blur-xs">
                <span
                  className={`h-2 w-2 rounded-full ${
                    trackingStatus === 'tracking'
                      ? 'bg-emerald-500'
                      : trackingStatus === 'error'
                        ? 'bg-red-500'
                        : 'bg-burgundy'
                  }`}
                />
                {STATUS_LABELS[trackingStatus]}
              </div>
            )}

            <button
              type="button"
              onClick={onToggleExpand}
              aria-label={isExpanded ? 'Exit wide view' : 'Expand wide view'}
              aria-pressed={isExpanded}
              title={isExpanded ? 'Studio View' : 'Expand View'}
              className="pointer-events-auto hidden items-center gap-1.5 rounded-full border border-burgundy/15 bg-white/95 px-2.5 py-1 text-[11px] font-medium text-ink shadow-xs backdrop-blur-xs transition hover:border-burgundy/40 hover:text-burgundy md:inline-flex"
            >
              {isExpanded ? (
                <>
                  <Minimize2 className="h-3.5 w-3.5" />
                  <span>Studio</span>
                </>
              ) : (
                <>
                  <Maximize2 className="h-3.5 w-3.5" />
                  <span>Expand</span>
                </>
              )}
            </button>
          </div>

          {(isModelLoading || isPhotoAnalyzing) && (
            <div className="inline-flex items-center gap-1.5 rounded-full bg-burgundy/90 px-2.5 py-1 text-[11px] font-medium text-white shadow-xs backdrop-blur-xs">
              <Loader2 className="h-3 w-3 animate-spin" />
              <span>
                {isPhotoAnalyzing ? 'Detecting face in photo' : 'Loading frame'}
              </span>
            </div>
          )}

          {modelError && (
            <div className="rounded-full bg-red-600/90 px-2.5 py-1 text-[11px] font-medium text-white shadow-xs">
              {modelError}
            </div>
          )}
        </div>
      </div>

      {/* Desktop floating quick actions (studio view) */}
      <div
        className={`pointer-events-none absolute right-4 bottom-4 z-30 hidden items-center gap-2 ${
          isExpanded ? '' : 'md:flex'
        }`}
      >
        <button
          type="button"
          onClick={onSnapshot}
          disabled={!activeVariant}
          aria-label="Take snapshot"
          title="Take snapshot"
          className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-burgundy/15 bg-white/95 px-3.5 py-2 text-xs font-medium text-ink shadow-sm backdrop-blur-xs transition hover:border-burgundy/40 hover:text-burgundy disabled:opacity-40"
        >
          <Camera className="h-3.5 w-3.5" />
          <span>Snapshot</span>
        </button>

        <button
          type="button"
          onClick={onUploadPhoto}
          aria-label="Upload photo"
          title="Upload photo"
          className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-burgundy/15 bg-white/95 px-3.5 py-2 text-xs font-medium text-ink shadow-sm backdrop-blur-xs transition hover:border-burgundy/40 hover:text-burgundy"
        >
          <Upload className="h-3.5 w-3.5" />
          <span>{photoPreviewUrl ? 'Change Photo' : 'Photo'}</span>
        </button>

        <button
          type="button"
          onClick={onToggleWishlist}
          disabled={!activeVariant}
          aria-label={wishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
          aria-pressed={wishlisted}
          title="Wishlist"
          className={`pointer-events-auto inline-flex h-9 w-9 items-center justify-center rounded-full border shadow-sm backdrop-blur-xs transition disabled:opacity-40 ${
            wishlisted
              ? 'border-burgundy bg-burgundy text-white'
              : 'border-burgundy/15 bg-white/95 text-ink hover:border-burgundy/40 hover:text-burgundy'
          }`}
        >
          <Heart className={`h-4 w-4 ${wishlisted ? 'fill-current' : ''}`} />
        </button>
      </div>

      {showCenterFaceHint && (
        <div
          className={`pointer-events-none absolute inset-x-0 z-30 flex justify-center px-4 ${
            isExpanded ? 'bottom-4 md:bottom-36' : 'bottom-4'
          }`}
        >
          <div className="rounded-full border border-burgundy/20 bg-white/92 px-4 py-1.5 text-xs font-medium text-burgundy shadow-sm backdrop-blur-xs">
            Center your face in the frame
          </div>
        </div>
      )}

      {photoPreviewUrl && photoNoFace && (
        <div
          className={`pointer-events-none absolute inset-x-0 z-30 flex justify-center px-4 ${
            isExpanded ? 'bottom-4 md:bottom-36' : 'bottom-4'
          }`}
        >
          <div className="rounded-full border border-burgundy/25 bg-white/95 px-4 py-1.5 text-xs font-medium text-burgundy shadow-sm backdrop-blur-xs">
            No face detected — try a clear front-facing photo
          </div>
        </div>
      )}

      {showOverlay && (
        <CameraErrorOverlay
          error={cameraError}
          onStartCamera={() => void startCameraSession()}
          onUploadPhoto={onUploadPhoto}
        />
      )}
    </section>
  );
}
