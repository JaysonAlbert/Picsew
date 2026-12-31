# Static Screenshot Stitching (Web & Native iOS)

## Problem Statement

Users arriving with existing overlapping screenshots (e.g., chat threads, articles, receipts) cannot import or stitch static images on Web or Native iOS. Both `src/components/VideoUpload.tsx` and `apps/ios-native/PicsewApp/Features/Upload/UploadFeature.swift` accept only a single video file and ignore static image files, forcing users to re-record a scrolling video first.

## Scope

- **Web (`src/`)**:
  - Accept either a single scrolling video or 2–50 static screenshots (`image/png`, `image/jpeg`, `image/webp`) via file picker, drag-and-drop, clipboard paste, and Capacitor Photos/Files pickers (`src/lib/native-media.ts`).
  - Display an ordered portrait thumbnail strip with order badges, drag-and-drop and button reordering, individual removal, `+ Add more`, `Replace files`, and `Clear selection`.
  - Validate batch count, supported file types, batch limit (50), and uniform image width before processing, surfacing actionable inline error messages without discarding valid selections.
  - Add `processImages` in `src/lib/picsew.ts` (delegating to `src/lib/picsew-engine.ts` inside `src/lib/picsew.worker.ts` in browsers, with a non-Worker fallback for Node/Vitest) to decode images incrementally, detect the shared scrollable region (with a safe middle fallback band when fewer than 3 images are supplied), calculate pairwise vertical offsets, and stitch a full-resolution PNG off the main thread.
  - Localize all new UI copy in `src/locales/en.json` and `src/locales/zh.json`.
- **Native iOS (`apps/ios-native/`)**:
  - Extend `PicsewMediaAnalyzer` in `PicsewMedia` to validate and decode ordered static image URLs (with EXIF orientation normalization) into low-resolution gray, full-resolution gray, and full-resolution color frames.
  - Extend `PicsewAppPipelineRunning` and `PicsewNativeAppPipeline` in `PicsewAppCore` with `run(imageURLs:onProgress:)`, reusing `PicsewScrollingWindowDetector` (with safe fallback band for `< 3` images), `PicsewOffsetCalculator`, and `PicsewStitcher`, enforcing a 2–100 image limit and uniform image width.
  - Update `PicsewAppShellModel`, `PicsewSystemClient`, `PicsewHostApp`, and `UploadFeature` so `PhotosPicker` and `.fileImporter` support multi-image selection alongside single-video selection, with an ordered thumbnail strip and inline validation errors.
- **Out of Scope**:
  - Manual seam dragging and post-stitch cropping.
  - Changing the default single-video stitching algorithm (V1 remains default).

## Design Choices

1. **Zero extra clicks for single-video users**: No mandatory mode switcher. Selecting, dropping, or pasting a single video enters the existing video-ready flow immediately.
2. **Memory-safe incremental decoding & Web Worker execution**: On Web, `processImages` transfers one decoded RGBA frame buffer at a time to the dedicated OpenCV Web Worker (`src/lib/picsew.worker.ts`) via `runWorkerImagesPipeline`, keeping OpenCV WASM off the main thread while holding at most two full-resolution OpenCV `Mat` frames in memory at once during both offset measurement and stitching passes (releasing each frame immediately after use). Encoded PNGs and dimensions flow back through `setPreEncodedPng` / `exportOutputCanvasToImageUrl`. Non-Worker environments (Node/Vitest) fall back directly to `runStaticImagesPipeline`. On Native iOS, low-res, full-res gray, and full-res color frames are loaded per pass.
3. **Uniform width & safe fallback window**: Mismatched widths are detected before processing so the user can remove/replace the offending screenshot without losing the rest of the batch. When fewer than 3 screenshots are provided (or motion contour detection finds no band), a safe 12% top / 12% bottom inset band excludes typical status/navigation and home-indicator bars while preserving full header/footer assembly.
4. **Shared preview & export flow**: Stitched output from static screenshots enters the exact same `PreviewView` / `PreviewFeature` (zoom, copy, save, share) with 100% on-device local processing.

## Acceptance Criteria

- Web users can pick, drop, or paste 2+ PNG/JPEG/WebP screenshots, reorder/add/remove them, and generate a stitched PNG via `processImages`.
- Native iOS users can pick 2+ screenshots from Photos or Files in `UploadFeature` and stitch them via `PicsewNativeAppPipeline`.
- Single-video selection, processing, and export remain unchanged on both Web and Native iOS.
- Unsupported files, `< 2` screenshots, mismatched widths, or unreliable overlaps display clear inline errors.
- All new Web UI copy is localized in `en.json` and `zh.json`.

## Planned Tests

- Unit tests (`src/lib/static-images.test.ts`): File classification, mixed/unsupported filtering, batch limits, uniform width validation, and reordering.
- OpenCV.js unit tests (`src/lib/picsew-images.test.ts`): Stitching 2 and 3 overlapping synthetic screenshots, width mismatch rejection, `< 2` rejection, and missing overlap rejection.
- Component & native-media unit tests (`src/components/VideoUpload.test.tsx`, `src/lib/native-media.test.ts`).
- Web E2E tests (`e2e/web-ui.spec.ts`): Multi-screenshot upload, reorder, remove, width-mismatch recovery, and end-to-end stitching to preview.
- Swift unit tests (`PicsewAppCoreTests.swift`, `PicsewAppTests.swift`): Static image pipeline and shell model state transitions.
