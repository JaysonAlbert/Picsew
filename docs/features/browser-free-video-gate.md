# Browser-Free Video Regression Gate & Multi-Browser CI

## Problem

Running the mandatory full-corpus video regression gate inside Playwright browsers hits three structural issues:

1. **Codec gaps on Linux/CI**: Headless Linux Chrome lacks proprietary HEVC (`hvc1`) decoders, so committed real recordings (`demo.MP4`, `demo3.mp4`, `demo4.mp4`) time out waiting for `loadedmetadata`.
2. **Slow, flaky pre-commit hooks**: Launching a full browser per video inflates pre-commit latency and mixes browser seek/compositor timing noise with algorithm regressions.
3. **Duplicated effort with Issue #62**: `src/lib/picsew.ts` couples video decoding (`HTMLVideoElement`) and canvas output (`HTMLCanvasElement`) directly into the OpenCV.js stitching core, even though the core already runs in pure Node.js (proven by `src/lib/scroll-v2.test.ts`).

## Design Choice: `FrameSource` + Two-Tier Gate

### 1. Minimal `FrameSource` Abstraction

Extract a thin platform-agnostic interface in `src/lib/frame-source.ts`:

- `FrameRgba`: `{ data: Uint8ClampedArray; width: number; height: number }`
- `FrameSource`: `{ width, height, duration, readFrameRgba(timeSeconds, width, height), close?() }`
- `StitchedFrame`: `{ data: Uint8Array; width: number; height: number }`

`src/lib/picsew.ts` keeps all stitching, trajectory, overlay detection, and seam verification logic unchanged on top of `FrameSource`:

- **`createBrowserVideoFrameSource(video, addLog)`** wraps the existing `<video>` + off-screen `<canvas>` path, preserving WebKit's 4-attempt transparent-frame retry and zero-extra-copy `cv.imshow` via `processVideo(...)`.
- **`processFrameSource(source, options)`** runs the exact same pipeline headlessly and returns `{ status, failureReason, frame: StitchedFrame }` after deleting internal OpenCV `Mat` buffers.
- **`createFfmpegFrameSource(filePath, { preloadTimes })`** (under `scripts/video-gate/ffmpeg-frame-source.ts`) uses `ffprobe` + `ffmpeg` to decode H.264, HEVC (`hvc1`), WebM, rotated streams, and PNG oracle images (`document.png`) in Node.js with zero extra npm dependencies:
  - `probeVideo` extracts packet PTS values via `ffprobe` and skips discarded edit-list sentinel packets (`flags` containing `"D"`).
  - `resolveFrameIndex` mirrors Chromium HTML5 `<video>` active-frame selection (`framePtsUs[k] <= Math.trunc(Math.max(0, t) * 1_000_000)`).
  - When `preloadTimes` is provided, a single-pass `ffmpeg -filter_script:v select='<balanced eq(pts,P)>',setpts=N -fps_mode passthrough` decodes unique requested frames into a per-video temporary raw file (shared across V1 and V2 and cleaned up in `close()`), while cache misses (such as V2 bisection midpoints) fall back to `-copyts` seek with a 16-entry LRU cache.

### 2. Shared Single-Source-of-Truth Oracles

Move `tracks`, `documentSizes`, `scrollSamples`, and pure typed-array comparison helpers (`compareDocumentStrip`, `detectArrowRows`, `evaluateOverlayRgba`, `verifyOrientationFrame`) into `e2e/document-tracks.ts` so both the browser-free Node gate and Playwright specs enforce identical assertions.

### 3. Two-Tier Automated Verification

| Layer                                 | Command / Location                                               | Scope                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Pre-commit (browser-free)**         | `npm run test:video:gate` (run by `.husky/pre-commit`)           | `src/lib/scroll-v2.test.ts` + `vitest run --config vitest.video-gate.config.ts` covering all 17 committed public videos (including HEVC `demo.MP4`, `demo3.mp4`, `demo4.mp4`, all 10 WebM/MP4 overlay fixtures, and the orientation control) plus all local private recordings present in the checkout/main worktree (`PICSEW_REQUIRE_PRIVATE_VIDEOS=1` enforces private presence explicitly), across both V1 and V2. |
| **PR/MR & Pre-Deploy CI**             | `.github/workflows/deploy.yml`                                   | `verify-core` (`log:check`, `typecheck`, `lint`, `test:unit`, optional private fixtures checkout from `picsew-private-fixtures`, browser-free `test:video:gate` with `ffmpeg`) + parallel `verify-browsers` matrix (`chromium`, `firefox`, `mobile-webkit`) running all browser E2E flows (`--grep-invert "[video]"`) + `deploy` gated on `needs: [verify-core, verify-browsers]` for pushes to `main`/`master`.      |
| **Optional local browser comparison** | `npm run test:video:gate:browser` / `npm run test:video:compare` | Preserves isolated Chrome/Chromium/WebKit timing and RSS benchmarking on demand.                                                                                                                                                                                                                                                                                                                                      |

### Private Video Fixtures in CI (No Transcoding)

To verify the 4 private un-transcoded HEVC recordings (`demo5.mp4` and `fixtures/recordings/*`) in Linux CI without leaking personal content into the public repository:

- Original files live byte-for-byte in a private repository (`vars.PRIVATE_FIXTURES_REPO`, defaulting to `<owner>/picsew-private-fixtures`).
- `verify-core` checks `secrets.PRIVATE_FIXTURES_DEPLOY_KEY` (preferred, read-only Deploy Key that does not expire) and falls back to `secrets.PRIVATE_FIXTURES_TOKEN` (read-only Fine-grained PAT scoped solely to the private fixtures repo).
- When either secret is present, `actions/checkout@v4` pulls the private repo into `.private-fixtures/` with `persist-credentials: false`, `lfs: true`, and `fetch-depth: 1`, stages the video files into `demo5.mp4` and `fixtures/recordings/`, removes `.private-fixtures/`, and runs `npm run test:video:gate` with `PICSEW_REQUIRE_PRIVATE_VIDEOS=1`.
- An `if: always()` cleanup step deletes `.private-fixtures/`, `demo5.mp4`, and staged videos under `fixtures/recordings/` before the job exits, and private videos are never uploaded as workflow artifacts.
- External fork PRs (or repositories without either secret configured) fall back to `PICSEW_REQUIRE_PRIVATE_VIDEOS=0`, verifying all 17 committed public videos.

### Limitations & Caveats

- FFmpeg does not reproduce browser-specific seek quirks (such as WebKit returning transparent first frames) or iOS Safari's `16M` pixel `<canvas>` ceiling; those remain covered by `verify-browsers` (`chromium`, `firefox`, `mobile-webkit`) and device testing.
- VFR timestamps and color conversion can differ slightly between FFmpeg and browser `<video>` decoders, so `verifyDocument` compares stitched output against reference strips decoded by the same `FrameSource` from the original video. On `demo3.mp4` specifically (`dts_shift = 1160` across 2 GOPs), FFmpeg's strict `pts <= t` selection lands on the `RASL_R` frame at `pts=4791` (`7.9850s`), which contains a real 1px iOS `@3x` sub-pixel layout snap, causing both V1 and V2 to stitch exact height `7569` (tail offset `4947`, `MAE ≈ 0.01`). That override is scoped strictly to `scripts/video-gate/video-gate.test.ts`; `e2e/document-tracks.ts` remains `[1206, 7568]` / `4946` for browser E2E, and all other 16 public videos keep strict `0px` exact height and offset parity. Cross-decoder alignment should still be spot-checked on macOS with `npm run test:video:gate:browser` when evaluating promotion.
- In `e2e/floating-overlay.spec.ts`, explicit wait timeouts (`30_000` for button enablement and `60_000` for the output heading) match `e2e/algorithm-recordings.spec.ts` so CPU-only Linux CI software decoding across `chromium`, `firefox`, and `mobile-webkit` does not hit Playwright's 5s default `expect` timeout; all pixel, band, dimension, and MAE assertions are unchanged.
- On CI runners without private fixture credentials (for example, external fork PRs), `verify-core` verifies all 17 committed public videos; once `PRIVATE_FIXTURES_DEPLOY_KEY` or `PRIVATE_FIXTURES_TOKEN` is configured, `verify-core` enforces all 21 videos automatically.

## Acceptance Criteria

- `processVideo(...)` remains 100% backward-compatible for Web callers and tests.
- `npm run test:video:gate` runs without launching any browser and passes on **all 17 committed public videos** (including HEVC `demo.MP4`, `demo3.mp4`, `demo4.mp4`) across both V1 and V2, in both `V1→V2` and `V2→V1` orders, with zero skips and strict completeness check.
- `playwright.config.ts` and `.github/workflows/deploy.yml` run browser E2E across `chromium`, `firefox`, and `mobile-webkit`, blocking `deploy` until both `verify-core` and `verify-browsers` succeed.
- Normal `git commit` passes `.husky/pre-commit` (`lint-staged` + `log:check` + browser-free `npm run test:video:gate`) without `--no-verify`.
