import { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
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
  const [query, setQuery] = useState('');

  const filteredFamilies = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (inline || !trimmed) return families;

    return families.filter((family) => {
      if (family.name.toLowerCase().includes(trimmed)) return true;
      if (family.id.toLowerCase().includes(trimmed)) return true;
      if (getDimensionsLabel(family).includes(trimmed)) return true;
      return family.variants.some((variant) =>
        variant.sku.toLowerCase().includes(trimmed),
      );
    });
  }, [families, inline, query]);

  if (families.length === 0) return null;

  return (
    <div>
      {!inline && (
        <div className="mb-2 px-4">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-muted" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search SKU or model..."
              aria-label="Search eyewear SKU or model"
              className="h-8 w-full rounded-lg border border-stone-200 bg-stone-50/70 pr-7 pl-8 text-xs text-ink placeholder:text-muted focus:border-burgundy focus:bg-white focus:outline-none"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear frame search"
                onClick={() => setQuery('')}
                className="absolute right-1.5 inline-flex h-5 w-5 items-center justify-center rounded text-muted hover:text-burgundy"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>
      )}

      {filteredFamilies.length === 0 ? (
        <p className="px-4 py-3 text-center text-xs text-muted">
          No frames match &ldquo;{query.trim()}&rdquo;
        </p>
      ) : (
        <div
          role="listbox"
          aria-label="Frame models"
          className={
            inline
              ? 'no-scrollbar flex items-stretch gap-2 overflow-x-auto'
              : 'max-md:no-scrollbar flex items-stretch gap-2.5 overflow-x-auto px-4 py-2 md:grid md:max-h-56 md:grid-cols-2 md:overflow-x-hidden md:overflow-y-auto md:py-0.5'
          }
        >
          {filteredFamilies.map((family) => {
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
      )}
    </div>
  );
}
