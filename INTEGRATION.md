# SecondEye 3D Virtual Try-On — Safe Production Integration Guide

This standalone app deploys independently to **`https://vto.secondeye.in`** and embeds safely inside **`https://secondeye.in`** (`apps/web`) via `<iframe allow="camera; clipboard-write">`, without adding Three.js or MediaPipe bundles to your main storefront.

---

## 1. React `<VtoModal />` Wrapper for `apps/web`

Drop this component into `apps/web` to open any SKU inside the VTO modal and handle storefront actions (`VTO_ADD_TO_CART`, `VTO_WISHLIST`, `VTO_SKU_CHANGED`, `VTO_CLOSE`):

```tsx
import { useEffect } from 'react';

const VTO_ORIGIN = 'https://vto.secondeye.in';

interface VtoModalProps {
  sku: string;
  isOpen: boolean;
  onClose: () => void;
  onAddToCart: (sku: string) => void;
  onToggleWishlist: (sku: string) => void;
  onSkuChanged?: (sku: string, familyId: string) => void;
}

export function VtoModal({
  sku,
  isOpen,
  onClose,
  onAddToCart,
  onToggleWishlist,
  onSkuChanged,
}: VtoModalProps) {
  useEffect(() => {
    if (!isOpen) return;

    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== VTO_ORIGIN || !event.data?.type) return;
      const { type, payload } = event.data;

      if (type === 'VTO_ADD_TO_CART' && payload?.sku) onAddToCart(payload.sku);
      if (type === 'VTO_WISHLIST' && payload?.sku) onToggleWishlist(payload.sku);
      if (type === 'VTO_SKU_CHANGED' && payload?.sku) onSkuChanged?.(payload.sku, payload.familyId);
      if (type === 'VTO_CLOSE') onClose();
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [isOpen, onAddToCart, onClose, onSkuChanged, onToggleWishlist]);

  if (!isOpen) return null;

  const src = `${VTO_ORIGIN}/?sku=${encodeURIComponent(sku)}&mode=embed`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-0 sm:p-4">
      <div className="h-full w-full overflow-hidden bg-white sm:h-[90vh] sm:max-w-5xl sm:rounded-2xl">
        <iframe
          src={src}
          title="SecondEye 3D Virtual Try-On"
          allow="camera; clipboard-write"
          className="h-full w-full border-0"
        />
      </div>
    </div>
  );
}
```

---

## 2. `Permissions-Policy` Header on `secondeye.in`

Browsers block `getUserMedia()` inside cross-origin iframes unless the parent page explicitly delegates `camera` permission. Add this response header on `secondeye.in` (reverse proxy, CDN, or hosting config):

```http
Permissions-Policy: camera=(self "https://vto.secondeye.in"), microphone=(), geolocation=()
```

> Also make sure `vto.secondeye.in` does **not** send `X-Frame-Options: DENY` or `SAMEORIGIN` (or set `Content-Security-Policy: frame-ancestors https://secondeye.in https://www.secondeye.in;`).

---

## 3. Backend API & Cloudflare R2 CORS Configuration

### `apps/api/.env`
Include `https://vto.secondeye.in` in your existing `CORS_ORIGIN` list so the VTO app can fetch `/catalog` from `VITE_API_BASE_URL`:

```env
CORS_ORIGIN=https://secondeye.in,https://www.secondeye.in,https://vto.secondeye.in
```

### Cloudflare R2 Bucket CORS Policy
Three.js `GLTFLoader` requests `.glb` assets with `crossOrigin = "anonymous"`. Add this CORS rule to your R2 bucket (**R2 → Bucket → Settings → CORS Policy**):

```json
[
  {
    "AllowedOrigins": [
      "https://vto.secondeye.in",
      "https://secondeye.in",
      "https://www.secondeye.in"
    ],
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag", "Content-Length"],
    "MaxAgeSeconds": 86400
  }
]
```

---

## 4. Admin Portal (`apps/admin`) Deep-Link Env Variable

Set `VITE_VTO_URL` in `apps/admin/.env` so `Models3D` preview links open the standalone VTO app directly on any SKU (add `&debug=1` for calibration mode):

```env
VITE_VTO_URL=https://vto.secondeye.in
```

Example admin preview link:
```ts
const previewUrl = `${import.meta.env.VITE_VTO_URL}/?sku=${encodeURIComponent(sku)}&debug=1`;
```

---

## 5. Deploying `vto.secondeye.in` (Cloudflare Pages / Vercel)

### Build Settings
- **Root directory**: `VTO`
- **Install command**: `npm ci`
- **Build command**: `npm run build`
- **Output directory**: `dist`

### Production Environment Variables
```env
VITE_API_BASE_URL=https://api.secondeye.in
VITE_ALLOWED_PARENT_ORIGINS=https://secondeye.in,https://www.secondeye.in
VITE_DEBUG_CALIBRATION=false
```
*(Leave `VITE_API_BASE_URL` blank if deploying in standalone mode with `public/catalog.json` and `public/models/*.glb`.)*

### Option A — Cloudflare Pages
1. Connect the repository in **Cloudflare Dashboard → Workers & Pages → Create → Pages**.
2. Set build command `npm run build` and output directory `dist`.
3. Add the environment variables above under **Settings → Environment variables**.
4. Bind custom domain `vto.secondeye.in` under **Custom domains** (Cloudflare automatically provisions SSL and keeps `secondeye.in` untouched).

### Option B — Vercel
1. Import the project in Vercel, set **Root Directory** to `VTO`, **Framework Preset** to `Vite`, **Build Command** `npm run build`, **Output Directory** `dist`.
2. Add the environment variables above in **Project Settings → Environment Variables**.
3. Add domain `vto.secondeye.in` under **Settings → Domains** and point its `CNAME` record in Cloudflare DNS to `cname.vercel-dns.com`.
