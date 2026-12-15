import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Camera, Glasses, Heart, Ruler, ShoppingBag, Sparkles, Upload, X } from 'lucide-react';
import { ActionBar } from './components/ActionBar';
import { CalibrationPanel } from './components/CalibrationPanel';
import { ColorSwatches } from './components/ColorSwatches';
import { FrameCarousel } from './components/FrameCarousel';
import { TryOnViewport } from './components/TryOnViewport';
import {
  emitToParent,
  parseLaunchParams,
  subscribeToParent,
} from './bridge/parentBridge';
import { getFrameFitLabel } from './engine/faceShapeAnalyzer';
import { findVariantBySku, loadCatalog } from './services/catalogService';
import type {
  CatalogData,
  FrameFamily,
  FrameVariant,
  ModelCalibration,
} from './types/catalog';
import type { FaceShapeInsight } from './types/tracking';

export function App() {
  const launchParams = useMemo(() => parseLaunchParams(), []);

  const [catalog, setCatalog] = useState<CatalogData | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [activeFamilyId, setActiveFamilyId] = useState<string | null>(null);
  const [activeSku, setActiveSku] = useState<string | null>(null);
  const [calibrations, setCalibrations] = useState<Record<string, ModelCalibration>>({});
  const [showHeadOccluder, setShowHeadOccluder] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [faceShape, setFaceShape] = useState<FaceShapeInsight | null>(null);
  const [wishlistSkus, setWishlistSkus] = useState<Set<string>>(() => new Set());
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const photoObjectUrlRef = useRef<string | null>(null);
  const snapshotCaptureRef = useRef<(() => string | null) | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function initCatalog() {
      try {
        const loaded = await loadCatalog();
        if (cancelled) return;

        setCatalog(loaded);
        const initial = findVariantBySku(loaded, launchParams.sku);
        if (initial) {
          setActiveFamilyId(initial.family.id);
          setActiveSku(initial.variant.sku);
          emitToParent({
            type: 'VTO_READY',
            payload: { mode: launchParams.mode, activeSku: initial.variant.sku },
          });
        } else {
          emitToParent({
            type: 'VTO_READY',
            payload: { mode: launchParams.mode, activeSku: null },
          });
        }
      } catch (error) {
        if (cancelled) return;
        const message =
          error instanceof Error ? error.message : 'Unable to load eyewear catalog';
        setCatalogError(message);
        emitToParent({
          type: 'VTO_ERROR',
          payload: { code: 'catalog-load-failed', message },
        });
      }
    }

    void initCatalog();
    return () => {
      cancelled = true;
    };
  }, [launchParams.mode, launchParams.sku]);

  useEffect(() => {
    if (!catalog) return;

    return subscribeToParent((message) => {
      if (message.type !== 'VTO_SET_SKU') return;
      const match = findVariantBySku(catalog, message.payload.sku);
      if (match) {
        setActiveFamilyId(match.family.id);
        setActiveSku(match.variant.sku);
      }
    });
  }, [catalog]);

  useEffect(() => {
    return () => {
      if (photoObjectUrlRef.current) {
        URL.revokeObjectURL(photoObjectUrlRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 2400);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  useEffect(() => {
    if (!isExpanded) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsExpanded(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isExpanded]);

  const activeFamily: FrameFamily | null = useMemo(() => {
    if (!catalog || !activeFamilyId) return null;
    return catalog.families.find((family) => family.id === activeFamilyId) ?? null;
  }, [catalog, activeFamilyId]);

  const activeVariant: FrameVariant | null = useMemo(() => {
    if (!activeFamily || !activeSku) return null;
    return activeFamily.variants.find((variant) => variant.sku === activeSku) ?? null;
  }, [activeFamily, activeSku]);

  const activeCalibration: ModelCalibration | null = useMemo(() => {
    if (!activeVariant) return null;
    return calibrations[activeVariant.sku] ?? activeVariant.calibration;
  }, [activeVariant, calibrations]);

  function handleSelectFamily(family: FrameFamily) {
    const nextVariant = family.variants[0];
    setActiveFamilyId(family.id);
    if (!nextVariant) return;

    setActiveSku(nextVariant.sku);
    emitToParent({
      type: 'VTO_SKU_CHANGED',
      payload: { sku: nextVariant.sku, familyId: family.id },
    });
  }

  function handleSelectVariant(variant: FrameVariant) {
    if (!activeFamily) return;
    setActiveSku(variant.sku);
    emitToParent({
      type: 'VTO_SKU_CHANGED',
      payload: { sku: variant.sku, familyId: activeFamily.id },
    });
  }

  const clearPhotoPreview = useCallback(() => {
    if (photoObjectUrlRef.current) {
      URL.revokeObjectURL(photoObjectUrlRef.current);
      photoObjectUrlRef.current = null;
    }
    setPhotoPreviewUrl(null);
  }, []);

  function handleOpenPhotoUpload() {
    fileInputRef.current?.click();
  }

  function handlePhotoSelected(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    if (photoObjectUrlRef.current) {
      URL.revokeObjectURL(photoObjectUrlRef.current);
    }
    const nextUrl = URL.createObjectURL(file);
    photoObjectUrlRef.current = nextUrl;
    setPhotoPreviewUrl(nextUrl);
  }

  function handleSnapshot() {
    if (!activeVariant) return;
    const dataUrl = snapshotCaptureRef.current?.() ?? null;
    if (!dataUrl) {
      setToastMessage('Start your camera or upload a photo to capture a snapshot');
      return;
    }

    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `secondeye-${activeVariant.sku}.png`;
    link.click();

    emitToParent({
      type: 'VTO_SNAPSHOT',
      payload: { sku: activeVariant.sku, dataUrl },
    });
    setToastMessage(`Saved snapshot for ${activeVariant.sku}`);
  }

  function handleToggleWishlist() {
    if (!activeVariant) return;
    const sku = activeVariant.sku;
    setWishlistSkus((prev) => {
      const next = new Set(prev);
      if (next.has(sku)) {
        next.delete(sku);
      } else {
        next.add(sku);
      }
      return next;
    });
    emitToParent({ type: 'VTO_WISHLIST', payload: { sku } });
  }

  function handleAddToCart() {
    if (!activeVariant) return;
    emitToParent({ type: 'VTO_ADD_TO_CART', payload: { sku: activeVariant.sku } });
    setToastMessage(`Added ${activeVariant.sku} to cart`);
  }

  function handleCalibrationChange(next: ModelCalibration) {
    if (!activeVariant) return;
    setCalibrations((prev) => ({ ...prev, [activeVariant.sku]: next }));
  }

  function handleCalibrationReset() {
    if (!activeVariant) return;
    setCalibrations((prev) => {
      const next = { ...prev };
      delete next[activeVariant.sku];
      return next;
    });
  }

  const totalVariants = useMemo(
    () => catalog?.families.reduce((sum, family) => sum + family.variants.length, 0) ?? 0,
    [catalog],
  );

  const isWishlisted = activeSku !== null && wishlistSkus.has(activeSku);

  return (
    <div className="min-h-dvh bg-white text-ink md:bg-stone-50/80">
      <div className="mx-auto flex h-dvh w-full flex-col bg-white md:max-w-6xl md:gap-4 md:bg-transparent md:px-6 md:py-5">
        <header className="flex shrink-0 items-center justify-between border-b border-stone-100 bg-white px-4 py-3 md:rounded-2xl md:border md:border-stone-200 md:px-5 md:shadow-xs">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-burgundy text-white">
              <Glasses className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-sm font-semibold tracking-tight text-ink md:text-base">
                SecondEye Opticals · 3D Try-On
              </h1>
              <p className="text-[11px] text-muted">
                {catalog
                  ? `${catalog.families.length} frame families · ${totalVariants} styles`
                  : 'Loading catalog...'}
              </p>
            </div>
          </div>

          {launchParams.mode === 'embed' && (
            <button
              type="button"
              aria-label="Close virtual try-on"
              onClick={() => emitToParent({ type: 'VTO_CLOSE' })}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted transition hover:bg-burgundy-tint hover:text-burgundy"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </header>

        {catalogError ? (
          <main className="flex flex-1 items-center justify-center p-6 text-center">
            <div className="max-w-xs rounded-2xl border border-burgundy/20 bg-burgundy-tint p-5">
              <p className="text-sm font-semibold text-burgundy">
                Unable to load eyewear catalog
              </p>
              <p className="mt-1 text-xs text-muted">{catalogError}</p>
            </div>
          </main>
        ) : (
          <div
            className={`flex min-h-0 flex-1 flex-col md:grid md:gap-5 ${
              isExpanded
                ? 'md:grid-cols-1'
                : 'md:grid-cols-[minmax(0,1.85fr)_minmax(320px,1fr)]'
            }`}
          >
            {/* Left (~65% studio, 100% expanded on desktop) / Full-bleed top (mobile) */}
            <main className="relative flex min-h-0 flex-1 flex-col">
              <TryOnViewport
                activeFamily={activeFamily}
                activeVariant={activeVariant}
                activeCalibration={activeCalibration}
                showHeadOccluder={showHeadOccluder}
                isExpanded={isExpanded}
                wishlisted={isWishlisted}
                photoPreviewUrl={photoPreviewUrl}
                snapshotCaptureRef={snapshotCaptureRef}
                onSnapshot={handleSnapshot}
                onUploadPhoto={handleOpenPhotoUpload}
                onToggleWishlist={handleToggleWishlist}
                onToggleExpand={() => setIsExpanded((prev) => !prev)}
                onFaceShapeDetected={setFaceShape}
                onCameraResumed={clearPhotoPreview}
              />

              {/* Immersive wide-view floating bottom frame, color & quick action dock */}
              {isExpanded && (
                <div className="pointer-events-none absolute inset-x-4 bottom-4 z-30 hidden justify-center md:flex">
                  <div className="pointer-events-auto flex w-full max-w-4xl flex-col gap-2.5 rounded-2xl border border-burgundy/15 bg-white/92 p-3 shadow-lg backdrop-blur-md">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <ColorSwatches
                          variants={activeFamily?.variants ?? []}
                          activeSku={activeSku}
                          inline
                          onSelectVariant={handleSelectVariant}
                        />
                      </div>

                      {faceShape && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-burgundy-tint px-2.5 py-1 text-[11px] font-medium text-burgundy">
                          <Sparkles className="h-3 w-3" />
                          {faceShape.shape}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="min-w-0 flex-1">
                        <FrameCarousel
                          families={catalog?.families ?? []}
                          activeFamilyId={activeFamilyId}
                          inline
                          onSelectFamily={handleSelectFamily}
                        />
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={handleSnapshot}
                          disabled={!activeVariant}
                          aria-label="Take snapshot"
                          title="Take snapshot"
                          className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-stone-200 bg-white text-ink transition hover:border-burgundy/40 hover:text-burgundy disabled:opacity-40"
                        >
                          <Camera className="h-4 w-4" />
                        </button>

                        <button
                          type="button"
                          onClick={handleOpenPhotoUpload}
                          aria-label="Upload photo"
                          title="Upload photo"
                          className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-stone-200 bg-white text-ink transition hover:border-burgundy/40 hover:text-burgundy"
                        >
                          <Upload className="h-4 w-4" />
                        </button>

                        <button
                          type="button"
                          onClick={handleToggleWishlist}
                          disabled={!activeVariant}
                          aria-label={isWishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
                          aria-pressed={isWishlisted}
                          title="Wishlist"
                          className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border transition disabled:opacity-40 ${
                            isWishlisted
                              ? 'border-burgundy bg-burgundy-tint text-burgundy'
                              : 'border-stone-200 bg-white text-ink hover:border-burgundy/40 hover:text-burgundy'
                          }`}
                        >
                          <Heart className={`h-4 w-4 ${isWishlisted ? 'fill-current' : ''}`} />
                        </button>

                        <button
                          type="button"
                          onClick={handleAddToCart}
                          disabled={!activeVariant}
                          className="inline-flex h-10 items-center gap-2 rounded-xl bg-burgundy px-4 text-xs font-semibold text-white transition hover:bg-burgundy-dark disabled:opacity-40"
                        >
                          <ShoppingBag className="h-4 w-4" />
                          <span>Add to Cart</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {toastMessage && (
                <div
                  role="status"
                  className={`pointer-events-none absolute bottom-3 left-1/2 z-40 -translate-x-1/2 rounded-full bg-burgundy px-3.5 py-1.5 text-xs font-medium text-white shadow-md ${
                    isExpanded ? 'md:bottom-36' : 'md:bottom-16'
                  }`}
                >
                  {toastMessage}
                </div>
              )}
            </main>

            {/* Right (~35% sidebar on desktop, hidden in wide mode) / Bottom drawer (mobile) */}
            <aside
              className={`flex shrink-0 flex-col bg-white md:min-h-0 md:overflow-hidden md:rounded-2xl md:border md:border-stone-200 md:shadow-sm ${
                isExpanded ? 'md:hidden' : ''
              }`}
            >
              <div className="max-h-[46dvh] overflow-y-auto md:max-h-none md:flex-1 md:space-y-4 md:py-4">
                {activeFamily && activeVariant && (
                  <div className="mx-4 hidden rounded-xl border border-burgundy/15 bg-burgundy-tint/50 p-3.5 md:block">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-[11px] font-medium tracking-wide text-burgundy uppercase">
                          Active Frame
                        </p>
                        <h2 className="text-base font-semibold text-ink">
                          {activeFamily.name} · {activeVariant.colorCode}
                        </h2>
                      </div>
                      <span className="rounded-md bg-white px-2 py-0.5 font-mono text-[11px] font-medium text-burgundy shadow-2xs">
                        {activeVariant.sku}
                      </span>
                    </div>

                    <div className="mt-2.5 flex items-center gap-3 border-t border-burgundy/10 pt-2 text-[11px] text-muted">
                      <Ruler className="h-3.5 w-3.5 shrink-0 text-burgundy" />
                      <span>Lens {activeFamily.measurements.lensWidthMm} mm</span>
                      {activeFamily.measurements.bridgeWidthMm !== undefined && (
                        <span>Bridge {activeFamily.measurements.bridgeWidthMm} mm</span>
                      )}
                      <span>Temple {activeFamily.measurements.templeLengthMm} mm</span>
                    </div>
                  </div>
                )}

                {faceShape && (
                  <div className="mx-4 mt-2 rounded-xl border border-burgundy/20 bg-burgundy-tint/70 px-3 py-2 md:mt-0">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-burgundy">
                      <Sparkles className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        Face Shape: {faceShape.shape} —{' '}
                        {getFrameFitLabel(
                          faceShape.shape,
                          activeFamily?.measurements,
                        )}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] leading-snug text-muted">
                      {faceShape.tip}
                    </p>
                  </div>
                )}

                <div className="md:space-y-1.5">
                  <p className="hidden px-4 text-[11px] font-semibold tracking-wide text-muted uppercase md:block">
                    Color ({activeFamily?.variants.length ?? 0})
                  </p>
                  <ColorSwatches
                    variants={activeFamily?.variants ?? []}
                    activeSku={activeSku}
                    onSelectVariant={handleSelectVariant}
                  />
                </div>

                <div className="md:space-y-1.5">
                  <p className="hidden px-4 text-[11px] font-semibold tracking-wide text-muted uppercase md:block">
                    Frame Models
                  </p>
                  <FrameCarousel
                    families={catalog?.families ?? []}
                    activeFamilyId={activeFamilyId}
                    onSelectFamily={handleSelectFamily}
                  />
                </div>

                {launchParams.debug && activeVariant && activeCalibration && (
                  <CalibrationPanel
                    sku={activeVariant.sku}
                    calibration={activeCalibration}
                    showHeadOccluder={showHeadOccluder}
                    onToggleHeadOccluder={setShowHeadOccluder}
                    onChange={handleCalibrationChange}
                    onReset={handleCalibrationReset}
                  />
                )}
              </div>

              <ActionBar
                activeSku={activeSku}
                wishlisted={isWishlisted}
                onSnapshot={handleSnapshot}
                onUploadPhoto={handleOpenPhotoUpload}
                onToggleWishlist={handleToggleWishlist}
                onAddToCart={handleAddToCart}
              />
            </aside>
          </div>
        )}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handlePhotoSelected}
        className="hidden"
      />
    </div>
  );
}

export default App;
