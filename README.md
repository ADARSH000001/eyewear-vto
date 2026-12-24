# SecondEye 3D Virtual Try-On (VTO)

Standalone, production-grade 3D Eyewear Virtual Try-On web application for **SecondEye Opticals**, built to run independently at `vto.secondeye.in` and embed inside `secondeye.in` via `<iframe allow="camera; clipboard-write">`.

## Tech Stack

- **Framework:** React 19 + TypeScript (strict mode)
- **Bundler & Styling:** Vite 6 + Tailwind CSS v4 (`@tailwindcss/vite`)
- **3D Rendering:** Three.js (`three` + `RoomEnvironment` PMREM + `GLTFLoader` with `DRACOLoader` & `MeshoptDecoder`)
- **Face Tracking:** MediaPipe Tasks Vision (`@mediapipe/tasks-vision` `FaceLandmarker`)
- **Icons:** `lucide-react`

---

## Architecture & Folder Structure

```text
VTO/
├── public/
│   ├── catalog.json                 # Auto-generated catalog (30 frame families, 254 SKU variants + calibrations)
│   └── models/                      # Eyewear .glb 3D models (255 files scanned by sync-catalog)
├── scripts/
│   └── sync-catalog.mjs             # Zero-dep generator syncing public/models/*.glb -> public/catalog.json
├── src/
│   ├── bridge/
│   │   └── parentBridge.ts          # URL param parser (?sku=, ?mode=, ?debug=1) & origin-checked postMessage bridge
│   ├── components/
│   │   ├── ActionBar.tsx            # Mobile action dock + Add to Cart CTA
│   │   ├── CalibrationPanel.tsx     # ?debug=1 X/Y/Z/Scale/Tilt sliders, Copy JSON & Head Occluder toggle
│   │   ├── CameraErrorOverlay.tsx   # Burgundy-and-white autoplay prompt, retry & photo-upload fallback
│   │   ├── ColorSwatches.tsx        # Variant color switcher (C1–C13+)
│   │   ├── FrameCarousel.tsx        # Searchable, scrollable frame family selector with lens/bridge/temple specs
│   │   └── TryOnViewport.tsx        # Video/Photo + WebGL overlay, tracking loop, HUD & Expand toggle
│   ├── config/
│   │   └── env.ts                   # Typed loader for VITE_API_BASE_URL, VITE_ALLOWED_PARENT_ORIGINS, VITE_DEBUG_CALIBRATION
│   ├── engine/
│   │   ├── cameraManager.ts         # Progressive getUserMedia constraints, 10s timeout & mobile autoplay recovery
│   │   ├── faceShapeAnalyzer.ts     # 468-landmark face shape classifier + 20-frame stabilizer
│   │   ├── faceTracker.ts           # MediaPipe FaceLandmarker (VIDEO + lazy IMAGE mode, GPU -> CPU fallback)
│   │   ├── headOccluder.ts          # Sculpted depth-only head proxy + ?debug=1 wireframe toggle
│   │   ├── modelNormalizer.ts       # Auto-scale, nose-bridge pivot centering, volume fix & procedural lens sheen
│   │   ├── poseSmoother.ts          # One-Euro Filter for position, scale & shortest-path quaternion slerp
│   │   └── vtoScene.ts              # Three.js renderer, PMREM lighting, Draco/Meshopt GLTFLoader & snapshots
│   ├── services/
│   │   └── catalogService.ts        # Loads /catalog.json or remote VITE_API_BASE_URL/catalog with fallback
│   ├── types/
│   │   ├── bridge.ts                # Inbound/outbound postMessage & launch parameter types
│   │   ├── catalog.ts               # CatalogData, FrameFamily, FrameVariant, ModelCalibration
│   │   └── tracking.ts              # Camera status, key landmarks, face shape & pose types
│   ├── App.tsx                      # Responsive shell wiring catalog, state, bridge & wide/studio views
│   ├── index.css                    # Tailwind v4 import + SecondEye burgundy (#6B1D2F) theme tokens
│   └── main.tsx
├── .env.example
├── AGENTS.md
├── INTEGRATION.md                   # Production iframe, Permissions-Policy, API/R2 CORS & deploy guide
├── index.html
├── package.json
├── tsconfig.json
└── vite.config.ts                   # Dev & preview server (port 5175) + direct /models/*.glb dev serving
```

---

## Core Engine Features

- **Mobile-Safe Camera Pipeline (`cameraManager.ts`):** Progressive `getUserMedia` constraint fallbacks (`1280x720@30` → `640x480` → `{ video: true }`), a 10-second startup safety timeout, `playsInline`/`muted` enforcement, and `autoplay_blocked` recovery that reuses the open stream on tap.
- **Face Tracking & Jitter Smoothing (`faceTracker.ts`, `poseSmoother.ts`, `vtoScene.ts`):** Uses MediaPipe `FaceLandmarker` (`runningMode: 'VIDEO'` and lazy `'IMAGE'` mode, GPU → CPU fallback) with 70/30 nose-bridge (`168`) / inner-eye (`133`/`362`) anchoring, exact `object-cover` / `object-contain` unprojection, 3D temple-span (`234`–`454`) scaling (`0.99` × clamped millimeter width ratio `[0.97, 1.06]`), a close face-hugging seat (`y = 0.000` m, `z = -0.024` m, `-0.065` rad pantoscopic tilt), and a One-Euro Filter over position, scale, and shortest-path quaternion `slerp`.
- **GLB Normalization, Temple Fade-Out & Procedural Lens Sheen (`modelNormalizer.ts`, `vtoScene.ts`):** `GLTFLoader` supports Draco (`1.5.7` decoder) and Meshopt-compressed `.glb` assets with CORS enabled. `normalizeEyewearModel()` guards missing normals/empty bounds/custom materials, auto-scales to `0.142` m, centers X at `0`, aligns Y at `52%` height, places the front rim at `Z = 0`, clamps `KHR_materials_volume` wash-out, injects an `onBeforeCompile` shader fade across `58%`–`78%` of `totalDepth` (discarding curved ear-hooks beyond `78%`), and adds subtle curved anti-reflective lens sheen planes (`opacity: 0.09`) when a model lacks transparent lenses.
- **Contoured Two-Part 3D Head Occluder (`headOccluder.ts`):** Depth-only (`colorWrite: false, depthWrite: true`, `renderOrder = 0`) occluder combining a tight inner face/cheek plane (`FacePlaneOccluder`, front `≈ -0.033` m with an indented nose-bridge pocket `≈ -0.045` m so inner temple stubs never show inside lenses in front view while deep rims stay unclipped) and a side-head cranium dome (`CraniumOccluder`, `rx = 0.063` m, center `z = -0.132` m) to hide the far temple arm cleanly on turns. Includes a debug wireframe toggle (`?debug=1`).
- **Webcam Lighting Adaptation & Optical Blend (`vtoScene.ts`, `TryOnViewport.tsx`):** Samples the center 50% face region every `250 ms` on a `16x16` canvas to adapt exposure (`0.65`–`1.0`), light color tint, `HemisphereLight`/`DirectionalLight` balance, and `envMapIntensity` (`0.35`–`0.65`), paired with a subtle optical CSS/canvas blend (`blur(0.35px) contrast(0.94) saturate(0.95)`, `0.96` opacity).
- **Live Webcam, 3D Photo Try-On & Snapshots:** Supports instant switching across all catalog frames on both live video and uploaded static photos (`Back to Live Camera` toggle), plus composited PNG snapshot downloads.
- **Face Shape AI Badge (`faceShapeAnalyzer.ts`):** Analyzes forehead (`54`–`284`), cheekbone (`234`–`454`), jawline (`172`–`397`), and face length (`10`–`152`) proportions, stabilized over 20 front-facing frames into `Oval`, `Round`, `Square`, `Heart`, or `Oblong` with frame-fit tips.
- **Responsive Studio, Search & Immersive Wide View (`App.tsx`, `FrameCarousel.tsx`, `CalibrationPanel.tsx`):** Full-screen mobile layout below `768px`, 2-column SecondEye burgundy-and-white studio layout on desktop (`>= 768px`) with SKU/model search and a `max-h-56` scrollable family grid, an **Expand / Studio** wide-view toggle with a floating bottom dock, and a `?debug=1` calibration panel with `Copy JSON`, `Reset`, and `Show Head Occluder`.

---

## Getting Started

### Prerequisites
- Node.js 20+ and `npm`

### Install & Run Locally

```bash
npm install
npm run dev
```

- Opens on **`http://localhost:5175/`**
- Open **`http://localhost:5175/?debug=1`** for live `scale`, `offsetX`, `offsetY`, `offsetZ`, `rotationX` sliders and the `Show Head Occluder` wireframe toggle.
- Pass **`?sku=M-5022-44-140-C2`** to launch pre-selected on any SKU.

### Build & Sync Scripts

```bash
npm run sync-catalog  # Scans public/models/*.glb and regenerates public/catalog.json
npm run build         # Runs prebuild (sync-catalog), tsc --noEmit && vite build -> dist/
npm run preview       # Serves dist/ on port 5175
```

> `predev` and `prebuild` run `npm run sync-catalog` automatically before `npm run dev` and `npm run build`.

### Environment Variables

Copy `.env.example` to `.env` if overriding defaults:

| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_API_BASE_URL` | `""` (empty) | Remote API base URL (`GET /catalog`) returning R2 `.glb` URLs; empty uses `/catalog.json`. |
| `VITE_ALLOWED_PARENT_ORIGINS` | `https://secondeye.in,https://www.secondeye.in` | Comma-separated parent origins permitted to send/receive `postMessage` bridge events. |
| `VITE_DEBUG_CALIBRATION` | `false` | Set `"true"` to show `CalibrationPanel` by default without `?debug=1`. |

---

## Adding or Updating 3D Models

### Standalone Mode (`public/models/*.glb` + `npm run sync-catalog`)
1. Drop exported `.glb` files into `public/models/` using either supported naming convention (or any custom fallback name):
   - **5-part:** `M-1002-55-17-150-C4.glb` → family `M-1002`, lens `55 mm`, bridge `17 mm`, temple `150 mm`, color `C4`
   - **4-part:** `M-5023-44-140-C1.glb` → family `M-5023`, lens `44 mm`, default bridge `18 mm`, temple `140 mm`, color `C1`
2. Run `npm run sync-catalog` (or simply run `npm run dev` / `npm run build`, which run it automatically):
   - Validates each `.glb` file's 20-byte `'glTF'` v2 binary header and JSON chunk before inclusion (printing a warning list and skipping any corrupt/unreadable files).
   - Groups variants by frame family and naturally sorts both families and color codes (`C1, C2, ..., C9, C10, C11`).
   - Preserves any existing `calibration`, `swatchHex`, and `colorName` overrides from `public/catalog.json`.
   - Encodes filenames with `encodeURIComponent` in `modelUrl` to safely support spaces.
   - During `npm run dev`, `vite.config.ts` serves `/models/*.glb` directly from disk so newly added `.glb` files load immediately without hitting Vite's startup `public/` cache or SPA HTML fallback.
3. Tune any SKU visually at `http://localhost:5175/?sku=<SKU>&debug=1`, click **Copy JSON**, and paste the tuned values into that SKU's `calibration` in `public/catalog.json`.

### Production API & Cloudflare R2 Mode
Set `VITE_API_BASE_URL` to your SecondEye API base URL (e.g. `https://api.secondeye.in`). `catalogService.ts` fetches `${VITE_API_BASE_URL}/catalog` (supporting `{ families }` or `{ data: { families } }`) and automatically falls back to `/catalog.json` if unreachable. `GLTFLoader` sets `crossOrigin = 'anonymous'` for Cloudflare R2 `.glb` assets.

---

## Deployment & Website Integration

See **[INTEGRATION.md](./INTEGRATION.md)** for copy-pasteable production instructions covering:
- React `<VtoModal />` iframe wrapper for `apps/web` (`allow="camera; clipboard-write"`)
- `postMessage` bridge events (`VTO_READY`, `VTO_SKU_CHANGED`, `VTO_WISHLIST`, `VTO_ADD_TO_CART`, `VTO_SNAPSHOT`, `VTO_CLOSE`, `VTO_SET_SKU`)
- Required `Permissions-Policy` header on `secondeye.in`
- `apps/api` `CORS_ORIGIN` and Cloudflare R2 bucket CORS JSON
- `apps/admin` `VITE_VTO_URL` configuration and Cloudflare Pages / Vercel deployment
