import type { FrameFamily } from '../types/catalog';

interface FrameCarouselProps {
  families: FrameFamily[];
  activeFamilyId: string | null;
  inline?: boolean;
  onSelectFamily: (family: FrameFamily) => void;
}

function getDimensionsLabel(family: FrameFamily): string {
  const { lensWidthMm, bridgeWidthMm, templeLengthMm } = family.measurements;
  return bridgeWidthMm !== undefined
    ? `${lensWidthMm}-${bridgeWidthMm}-${templeLengthMm}`
    : `${lensWidthMm}-${templeLengthMm}`;
}

export function FrameCarousel({
  families,
  activeFamilyId,
  inline = false,
  onSelectFamily,
}: FrameCarouselProps) {
  if (families.length === 0) return null;

  return (
    <div
      role="listbox"
      aria-label="Frame models"
      className={
        inline
          ? 'no-scrollbar flex items-stretch gap-2 overflow-x-auto'
          : 'no-scrollbar flex items-stretch gap-2.5 overflow-x-auto px-4 py-2 md:grid md:grid-cols-2 md:overflow-visible md:py-0'
      }
    >
      {families.map((family) => {
        const isSelected = family.id === activeFamilyId;
        const variantCount = family.variants.length;

        return (
          <button
            key={family.id}
            type="button"
            role="option"
            aria-selected={isSelected}
            onClick={() => onSelectFamily(family)}
            className={`flex min-w-[116px] shrink-0 flex-col items-start rounded-xl border px-3 py-2 text-left transition md:min-w-0 ${
              isSelected
                ? 'border-burgundy bg-burgundy text-white shadow-xs'
                : 'border-stone-200 bg-white text-ink hover:border-burgundy/40'
            }`}
          >
            <span className="text-xs font-semibold tracking-tight">
              {family.name}
            </span>
            <span
              className={`mt-0.5 text-[11px] ${
                isSelected ? 'text-white/80' : 'text-muted'
              }`}
            >
              {getDimensionsLabel(family)} mm
            </span>
            <span
              className={`mt-1 text-[10px] font-medium ${
                isSelected ? 'text-white/90' : 'text-burgundy'
              }`}
            >
              {variantCount} {variantCount === 1 ? 'color' : 'colors'}
            </span>
          </button>
        );
      })}
    </div>
  );
}
