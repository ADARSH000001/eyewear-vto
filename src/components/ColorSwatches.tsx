import type { FrameVariant } from '../types/catalog';

interface ColorSwatchesProps {
  variants: FrameVariant[];
  activeSku: string | null;
  inline?: boolean;
  onSelectVariant: (variant: FrameVariant) => void;
}

export function ColorSwatches({
  variants,
  activeSku,
  inline = false,
  onSelectVariant,
}: ColorSwatchesProps) {
  if (variants.length === 0) return null;

  return (
    <div
      role="group"
      aria-label="Frame color options"
      className={
        inline
          ? 'no-scrollbar flex items-center gap-1.5 overflow-x-auto'
          : 'no-scrollbar flex items-center gap-2 overflow-x-auto px-4 py-2 md:flex-wrap md:overflow-visible md:py-0'
      }
    >
      {variants.map((variant) => {
        const isSelected = variant.sku === activeSku;

        return (
          <button
            key={variant.sku}
            type="button"
            aria-label={`Select ${variant.colorCode} (${variant.sku})`}
            aria-pressed={isSelected}
            onClick={() => onSelectVariant(variant)}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
              isSelected
                ? 'border-burgundy bg-burgundy-tint text-burgundy'
                : 'border-stone-200 bg-white text-ink hover:border-burgundy/40'
            }`}
          >
            <span
              className={`h-3.5 w-3.5 rounded-full border border-black/15 ${
                isSelected ? 'ring-1 ring-burgundy ring-offset-1' : ''
              }`}
              style={{ backgroundColor: variant.swatchHex }}
            />
            <span>{variant.colorCode}</span>
          </button>
        );
      })}
    </div>
  );
}
