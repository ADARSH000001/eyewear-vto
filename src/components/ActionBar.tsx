import { Camera, Heart, ShoppingBag, Upload } from 'lucide-react';

interface ActionBarProps {
  activeSku: string | null;
  wishlisted: boolean;
  onSnapshot: () => void;
  onUploadPhoto: () => void;
  onToggleWishlist: () => void;
  onAddToCart: () => void;
}

export function ActionBar({
  activeSku,
  wishlisted,
  onSnapshot,
  onUploadPhoto,
  onToggleWishlist,
  onAddToCart,
}: ActionBarProps) {
  const disabled = activeSku === null;

  return (
    <div className="flex items-center gap-2 border-t border-stone-100 bg-white px-4 py-3 md:py-3.5">
      <button
        type="button"
        onClick={onSnapshot}
        disabled={disabled}
        aria-label="Take snapshot"
        title="Snapshot"
        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-stone-200 bg-white text-ink transition hover:border-burgundy/40 hover:text-burgundy disabled:opacity-40 md:hidden"
      >
        <Camera className="h-4 w-4" />
      </button>

      <button
        type="button"
        onClick={onUploadPhoto}
        aria-label="Upload photo"
        title="Upload Photo"
        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-stone-200 bg-white text-ink transition hover:border-burgundy/40 hover:text-burgundy md:hidden"
      >
        <Upload className="h-4 w-4" />
      </button>

      <button
        type="button"
        onClick={onToggleWishlist}
        disabled={disabled}
        aria-label={wishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
        aria-pressed={wishlisted}
        title="Wishlist"
        className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition disabled:opacity-40 md:hidden ${
          wishlisted
            ? 'border-burgundy bg-burgundy-tint text-burgundy'
            : 'border-stone-200 bg-white text-ink hover:border-burgundy/40 hover:text-burgundy'
        }`}
      >
        <Heart className={`h-4 w-4 ${wishlisted ? 'fill-current' : ''}`} />
      </button>

      <button
        type="button"
        onClick={onAddToCart}
        disabled={disabled}
        className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-burgundy px-4 text-sm font-medium text-white transition hover:bg-burgundy-dark active:scale-[0.99] disabled:opacity-40 md:h-11"
      >
        <ShoppingBag className="h-4 w-4" />
        <span>Add to Cart</span>
      </button>
    </div>
  );
}
