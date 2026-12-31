# Web OpenCV Web Worker Pipeline

## Problem Statement

Running `@techstark/opencv-js` initialization and all stitching stages (`findRefinedScrollingWindow`, `selectKeyframes`, `filterKeyframes`, `findFloatingOverlays`, Pass 1 / Pass 2 stitching, V2 trajectory analysis) plus synchronous `canvas.toDataURL("image/png")` on the browser main thread causes multi-second UI freezes during screen-recording stitching.

Baseline measurements on `demo1.mp4` (1018×6601) in Chrome:

- V1: Total 31,895 ms, 39 long tasks, **5,772 ms TBT**, 961 ms p95 long task, 1,404 ms max long task, 1,383 ms max rAF gap.
- V2: Total 27,520 ms, 22 long tasks, **3,565 ms TBT**, 1,284 ms p95 long task, 1,446 ms max long task, 1,417 ms max rAF gap.

## Scope

- Move `@techstark/opencv-js` loading and all OpenCV WASM computation into a dedicated ES module Web Worker (`src/lib/picsew.worker.ts`).
- Keep `HTMLVideoElement` seeking and 2D canvas frame capture on the main thread, transferring captured RGBA `ArrayBuffer`s to the worker via transferable messages so only one full-resolution frame is held in flight (preserving iOS Safari memory safety).
- Stream incremental progress percentages and processing log lines from the worker to the main thread so `ProcessingView` updates continuously without stalls.
- Encode the stitched output PNG off the main thread using `OffscreenCanvas.convertToBlob` inside the worker, falling back to transferring the RGBA buffer back to the main thread and using async `canvas.toBlob` instead of synchronous `canvas.toDataURL("image/png")`.
- Preserve exact stitching geometry, keyframe selection, floating-overlay recovery, pixel fidelity, and the `processVideo` return contract (`"success" | "empty_output" | "processing_failed"`).
- Out of scope: moving video decoding itself off the main thread with WebCodecs, or changing `ProcessingView` layout/copy.

## Design

- `src/lib/opencv-runtime.ts`: Direct `@techstark/opencv-js` loader imported only by the worker (and Node fallback).
- `src/lib/picsew-engine.ts`: DOM-free OpenCV analysis and stitching engine shared by the Web Worker and Node/Vitest unit tests. Guarantees all `cv.Mat` and `cv.MatVector` instances are freed in `finally` blocks on both success and failure/cancellation paths.
- `src/lib/picsew-worker-protocol.ts`: Typed Main <-> Worker RPC message protocol with transferable `ArrayBuffer` frame exchange.
- `src/lib/picsew.worker.ts`: Dedicated module worker hosting OpenCV WASM, `runOpenCVPipeline`, and off-thread PNG encoding via `OffscreenCanvas.convertToBlob`.
- `src/lib/picsew-worker-client.ts`: Main-thread worker lifecycle manager (`initWorkerOpenCV`, `runWorkerPipeline`, `cancelWorkerRun`) with crash recovery so retries start cleanly.
- `src/lib/canvas-export.ts`: Consumes worker-encoded PNG data URLs or encodes a canvas asynchronously via `canvas.toBlob`.
- `src/lib/opencv.ts`: On browser main thread (`typeof Worker !== "undefined"`), delegates `getOpenCV()` to `initWorkerOpenCV()` so `engineStatus` reflects worker readiness without loading OpenCV WASM on the main thread.
- `src/lib/picsew.ts`: Orchestrates `HTMLVideoElement` seeking/capture on the main thread and delegates OpenCV execution to `runWorkerPipeline` (or direct `runOpenCVPipeline` when `Worker` is unavailable in Node unit tests).
- `src/App.tsx`: Uses async `encodeOutputCanvasToPng(canvas)` and cancels any in-flight worker run on reset.
- `vite.config.ts`: Bundles the module worker cleanly (`worker: { format: "es" }`) without pulling `@techstark/opencv-js` into the main-thread entry chunk.

## Acceptance Criteria

1. No OpenCV WASM computation runs on the browser main thread during `handleStartProcessing`.
2. Main-thread long tasks during OpenCV analysis and stitching drop below 50 ms p95 on demo recordings.
3. All `cv.Mat` and `cv.MatVector` instances are freed on both success and failure paths.
4. `npm run check`, `npm run build`, `npm run test:unit`, and Playwright E2E tests pass with identical stitched output.
5. Before-and-after benchmark records main-thread TBT and total end-to-end runtime.

## Planned Tests

- Unit tests: `npm run test:unit` including existing `picsew-result.test.ts`, `scroll-continuity.test.ts`, `scroll-v2.test.ts`, plus new `picsew-worker-client.test.ts` and `canvas-export.test.ts`.
- E2E tests: `npm run test:e2e:smoke`, `e2e/floating-overlay.spec.ts`, and available video stitching tests in `e2e/picsew.spec.ts` and `e2e/algorithm-recordings.spec.ts`.
- Performance benchmark: Chrome PerformanceObserver `longtask` + rAF gap measurement on `demo1.mp4` (V1 and V2) and `fixtures/floating-overlay/fixed.webm`.
