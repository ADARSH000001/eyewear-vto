# SecondEye 3D Virtual Try-On (VTO)

Standalone, production-grade 3D Eyewear Virtual Try-On web application for **SecondEye Opticals**, built to run independently at `vto.secondeye.in` and embed inside `secondeye.in` via `<iframe allow="camera; clipboard-write">`.

## Tech Stack

- **Framework:** React 19 + TypeScript (strict mode)
- **Bundler & Styling:** Vite 6 + Tailwind CSS v4 (`@tailwindcss/vite`)
- **3D Rendering:** Three.js (`three` + `RoomEnvironment` PMREM + `GLTFLoader`)
- **Face Tracking:** MediaPipe Tasks Vision (`@mediapipe/tasks-vision` `FaceLandmarker`)
- **Icons:** `lucide-react`

---

## Architecture & Folder Structure

```text
VTO/
├── public/
│   ├── catalog.json                 # 4 frame families, 16 SKU variants + per-SKU calibrations
│   └── models/                      # 16 .glb 3D eyewear files (M-1002, M-5011, M-5012, M-5022 C1–C13)
├── src/
│   ├── bridge/
│   │   └── parentBridge.ts          # URL param parser (?sku=, ?mode=, ?debug=1) & origin-checked postMessage bridge
│   ├── components/
│   │   ├── ActionBar.tsx            # Mobile action dock + Add to Cart CTA
│   │   ├── CalibrationPanel.tsx     # ?debug=1 X/Y/Z/Scale/Tilt sliders, Copy JSON & Head Occluder toggle
│   │   ├── CameraErrorOverlay.tsx   # Burgundy-and-white autoplay prompt, retry & photo-upload fallback
│   │   ├── ColorSwatches.tsx        # Variant color switcher (C1–C13)
│   │   ├── FrameCarousel.tsx        # Frame family selector with lens/bridge/temple specs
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
│   │   └── vtoScene.ts              # Three.js renderer, PMREM lighting, ambient sampler, model cache & snapshots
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
└── vite.config.ts                   # Dev & preview server configured on port 5175
```

---

## Core Engine Features

- **Mobile-Safe Camera Pipeline (`cameraManager.ts`):** Progressive `getUserMedia` constraint fallbacks (`1280x720@30` → `640x480` → `{ video: true }`), a 10-second startup safety timeout, `playsInline`/`muted` enforcement, and `autoplay_blocked` recovery that reuses the open stream on tap.
- **Face Tracking & Jitter Smoothing (`faceTracker.ts`, `poseSmoother.ts`, `vtoScene.ts`):** Uses MediaPipe `FaceLandmarker` (`runningMode: 'VIDEO'` and lazy `'IMAGE'` mode, GPU → CPU fallback) with 70/30 nose-bridge (`168`) / inner-eye (`133`/`362`) anchoring, exact `object-cover` / `object-contain` unprojection, 3D temple-span (`234`–`454`) scaling (`0.99` × clamped millimeter width ratio `[0.97, 1.06]`), a close face-hugging seat (`y = -0.0015` m, `z = -0.024` m, `-0.125` rad pantoscopic tilt), and a One-Euro Filter over position, scale, and shortest-path quaternion `slerp`.
- **GLB Normalization, Temple Fade-Out & Procedural Lens Sheen (`modelNormalizer.ts`):** Auto-scales disparate `.glb` models to `0.142` m, centers X at `0`, aligns Y at `52%` height, places the front rim at `Z = 0` with temples extending along `-totalDepth`, clamps `KHR_materials_volume` wash-out on solid frames, injects an `onBeforeCompile` shader fade across `58%`–`78%` of `totalDepth` (discarding curved ear-hooks beyond `78%` so tails blend smoothly at the ear/hair line), and generates subtle curved anti-reflective lens sheen planes (`opacity: 0.09`) when a model lacks transparent lenses.
- **Contoured Two-Part 3D Head Occluder (`headOccluder.ts`):** Depth-only (`colorWrite: false, depthWrite: true`, `renderOrder = 0`) occluder combining a tight inner face/cheek plane (`FacePlaneOccluder`, front `≈ -0.033` m with an indented nose-bridge pocket `≈ -0.045` m so inner temple stubs never show inside lenses in front view while deep rims stay unclipped) and a side-head cranium dome (`CraniumOccluder`, `rx = 0.063` m, center `z = -0.132` m) to hide the far temple arm cleanly on turns. Includes a debug wireframe toggle (`?debug=1`).
- **Webcam Lighting Adaptation & Optical Blend (`vtoScene.ts`, `TryOnViewport.tsx`):** Samples the center 50% face region every `250 ms` on a `16x16` canvas to adapt exposure (`0.65`–`1.0`), light color tint, `HemisphereLight`/`DirectionalLight` balance, and `envMapIntensity` (`0.35`–`0.65`), paired with a subtle optical CSS/canvas blend (`blur(0.35px) contrast(0.94) saturate(0.95)`, `0.96` opacity).
- **Live Webcam, 3D Photo Try-On & Snapshots:** Supports instant switching across all 16 frames on both live video and uploaded static photos (`Back to Live Camera` toggle), plus composited PNG snapshot downloads.
- **Face Shape AI Badge (`faceShapeAnalyzer.ts`):** Analyzes forehead (`54`–`284`), cheekbone (`234`–`454`), jawline (`172`–`397`), and face length (`10`–`152`) proportions, stabilized over 20 front-facing frames into `Oval`, `Round`, `Square`, `Heart`, or `Oblong` with frame-fit tips.
- **Responsive Studio & Immersive Wide View (`App.tsx`, `CalibrationPanel.tsx`):** Full-screen mobile layout below `768px`, 2-column SecondEye burgundy-and-white studio layout on desktop (`>= 768px`), an **Expand / Studio** wide-view toggle with a floating bottom frame/color dock, and a `?debug=1` calibration panel with `Copy JSON`, `Reset`, and `Show Head Occluder`.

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

### Build & Preview

```bash
npm run build     # Runs tsc --noEmit && vite build -> dist/
npm run preview   # Serves dist/ on port 5175
```

### Environment Variables

Copy `.env.example` to `.env` if overriding defaults:

| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_API_BASE_URL` | `""` (empty) | Remote API base URL (`GET /catalog`) returning R2 `.glb` URLs; empty uses `/catalog.json`. |
| `VITE_ALLOWED_PARENT_ORIGINS` | `https://secondeye.in,https://www.secondeye.in` | Comma-separated parent origins permitted to send/receive `postMessage` bridge events. |
| `VITE_DEBUG_CALIBRATION` | `false` | Set `"true"` to show `CalibrationPanel` by default without `?debug=1`. |

---

## Adding or Updating 3D Models

### Standalone Mode (`public/catalog.json` + `public/models/*.glb`)
1. Drop the exported `.glb` file into `public/models/` (exact filename, no trailing spaces).
2. Add or update its family/variant entry in `public/catalog.json`:
   ```json
   {
     "sku": "M-5022-44-140-C14",
     "colorCode": "C14",
     "colorName": "Color C14",
     "swatchHex": "#6B1D2F",
     "modelUrl": "/models/M-5022-44-140-C14.glb",
     "calibration": { "scale": 1, "offsetX": 0, "offsetY": 0, "offsetZ": 0, "rotationX": 0 }
   }
   ```
3. Tune the fit visually at `http://localhost:5175/?sku=<SKU>&debug=1`, click **Copy JSON**, and paste the tuned values into `calibration`.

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
