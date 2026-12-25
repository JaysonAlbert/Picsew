# Web scroll trajectory experiment

The existing matcher can report success after a fast jump, a periodic false match or truncation at 80 seconds. A confidence threshold alone cannot reject a wrong high peak. Preserve the default Web processor and native implementation. Only an explicit Web URL parameter `?algorithm=v2` selects the experiment. Never fall back silently or persist the choice.

Sample the whole timeline including the final decodable instant. Retain compact row features and a small set of grayscale frames for motion and fixed controls. Seek extra midpoints for uncertain links. Require several distinctive strips to agree, including signed movement, then check constraints across neighboring frames. Reject disconnected motion and ambiguous peaks. Distinguish a terminal system overlay from an unexplained gap. Order source frames by document coverage, account for brief elastic overshoot and verify original-resolution offsets before copying pixels. Share the validated overlay compositor and readiness checks.

## Acceptance

- Use deterministic source pixels with known displacement for fast motion, isolated jumps, denser samples, reverse and return, periodic content, missing overlap and a 90-second timeline. Verify every row or require a clear failure for unknowable movement.
- Require both processors on all retained recordings, including private files kept outside Git. Independently compare overlapping source bands covering the document at known offsets, including the first and last visible content. Keep the existing exact dimensions, landmarks and overlay tests. Compare synthetic documents throughout, and validate the orientation source across its frame.
- Measure time and resident memory in isolated browser runs with identical input, settings and output encoding. Report raw results and variability. Compare correctness before interpreting speed. Repeat full validation before commit and merge.
- No promotion in this change. Revisit after stable repeated results on the complete suite, evaluation on additional devices and recordings, and review of time and memory regressions.

## Local comparison

Run `npm run test:video:compare` and repeat with `PICSEW_VIDEO_REVERSE=1 npm run test:video:compare`. Preserve the first run's `test-results/video-gate` directory separately before the next run. Both commands require the complete local corpus and a host with POSIX ps. Each dynamic input and version gets its own browser. Each test writes measurement.json beside its local output. Time covers the create action through visible preview. Sample the browser process tree every 100 ms. RSS can double count shared pages and omit system-managed WebKit processes. Keep all artifacts local.

Use the [review issue](https://github.com/JaysonAlbert/Picsew/issues/61) for results and unresolved release criteria. The orientation clip is a six-frame static decoding control, excluded from performance averages.

## Reducing repeated work in V2

The initial version extracts row features and still seeks each selected frame twice during assembly. On demo4 the final full-width search alone took about 4.8 s. Use each predicted displacement and its existing error tolerance to bound the search and reserve output space. Check the original full-width pixels, score and displacement before copying. Keep only adjacent frames for recovery and reuse the final frame for the footer. Export only the verified rows. Release analysis buffers before assembly. Keep the two-pass baseline and the same ambiguity, sampling and coverage requirements.

Count media seeks on a known trajectory and compare rendered outputs against the review version. Run both orders of the full benchmark. A time improvement cannot compensate for a wrong seam or incomplete output.

## Shared overlay cost

Profiling two short scrolls showed that the stationary-control scan spent around two seconds repeatedly accessing OpenCV Mat data inside pixel loops. Cache one typed-array view per sampled frame for the synchronous scan in both versions. There are no OpenCV allocations, awaits or Mat releases inside the scan. Never keep the views across calls or memory growth. Check acquisition counts and detected regions, then repeat both benchmark orders and compare each output to its pre-optimization PNG.

## Active-Column Resilient Pose-Graph (V2 hardening)

Multi-strip vertical normalized cross-correlation with pose-graph trajectory verification and single-pass bounded seam assembly remains the right core paradigm for 1D scrolling screenshots: it preserves sub-pixel-accurate row positions, rejects ambiguous periodic layouts rather than guessing, and avoids the drift, descriptor sparsity, and cost of generic 2D keypoints/optical flow or phase-correlation FFTs. However, review of `827bdc2` surfaced structural fragilities that block promotion:

1. **Horizontal projection & static sidebars**: A 24-column full-width signature merges fine glyphs and lets static desktop sidebars inject competing zero-displacement peaks. Upgrade `SUMMARY_COLS` to `64` and derive the active horizontal column span from `motionWindow`'s motion mask (bridging up to 2-bin text gutters while separating wider static sidebars). When a genuine static sidebar is detected (`< 85%` active width), restrict V2's seam template columns to that active band while still copying full-width output pixels.
2. **Main-lobe secondary-peak suppression**: A fixed `±5` row exclusion window penalizes large-font or high-DPI content whose autocorrelation peak spans more than 5 rows. Walk outward along the monotonically descending main lobe (up to `45%` of strip height, minimum `round(stripHeight * 0.08)` clamped to `[5, 20]`) before finding the runner-up peak; treat unlocalized single-lobe flat responses as ambiguous.
3. **Resilient trajectory linking**:
   - Trim leading system overlays (e.g. Control Center dismissal) symmetrically with trailing overlays when the chrome outside the body changes (`outsideChange > 0.2`) and the subsequent frames connect cleanly.
   - Bridge 1–4 mid-recording transient occluded/glitch frames (notifications, Dynamic Island, decoder hiccups) when a direct link across the disruption keeps `>= 35%` overlap (`|delta| <= 0.65 * height`), `votes >= 3`, and connects into the next frame.
   - Bound adaptive bisection by minimum interval (`dt <= 1/60s`, `depth <= 5`) and budget instead of a fixed `depth >= 3` cap so long recordings with fast flicks can still recover.
4. **Scale-aware outlier-resilient pose graph**: Scale the 2/3-frame conflict tolerance to `max(3, round(height * 0.004))`. Dismiss a disagreeing cross-edge only when it is weak (`votes === 2`), every spanned adjacent edge is stronger (`votes >= 3`), and an agreeing cross-edge overlaps it. Relax with 16 weighted Gauss-Seidel passes.
5. **Coverage/seam consistency & iOS scaling**:
   - Tighten `selectCoverage` midpoint-skip threshold from `< 0.72h` to `<= 0.70h` so skipped pairs always fit inside `measureSeam`'s dynamically sized primary template search (`>= h/6`).
   - Trim brief (`< 10%`) elastic overshoot symmetrically at both start and end.
   - Size `measureSeam`'s primary template dynamically from `expected` and `tolerance(expected)` so the search window never collapses, and permit `vOffset === 0` when iOS `decodeScale < 1` compresses a tiny trailing step below the integer tolerance.
6. **Clean floating-overlay sampling**: Sample up to 16 half-resolution grayscale frames across the timeline, filter them to `[cleanStartTime, cleanEndTime]` after leading/trailing overlay trimming, and backfill up to 8 frames from `plan` timestamps if fewer than 6 clean samples remain.
7. **Canvas limits, async Blob export & actionable errors**:
   - Guard canvas allocations with `checkCanvasLimits` (max height `32767`, max area `16M` on iOS / `250M` on desktop).
   - Export via `canvas.toBlob("image/png")` + `URL.createObjectURL` (with `toDataURL` fallback and object-URL revocation) and immediately zero the canvas backing store; resolve `blob:` to a data URL only inside Capacitor native photo/share helpers.
   - Surface structured `ProcessingFailureReason` codes (`no_scrolling_area`, `unverified_overlap`, `ambiguous_periodic_content`, `conflicting_trajectory`, `seam_verification_failed`, `output_too_large`, `unknown`) via an optional 6th callback on `processVideo` so the UI displays concise localized (`en`/`zh`) recovery guidance without changing analytics enums or `processVideo`'s return contract.

### Planned verification

- Keep V1 as default and `?algorithm=v2` opt-in; preserve all existing unit and E2E assertions.
- Add unit tests in `src/lib/scroll-v2.test.ts`, `src/lib/picsew-utils.test.ts`, and `src/lib/native-media.test.ts` covering static left sidebars, leading overlays, transient mid-recording occlusions, leading elastic bounce, long fast flicks (> 240s), wide-lobe smooth content, clean overlay sampling with terminal sheets, iOS sub-pixel scaling, canvas limits, blob resolution, and structured failure reasons.
- Run `npm run check`, `npm run build`, `npm run test:unit`, improvement-log tests, `npm run test:e2e:smoke`, and both comparison orders (`V1→V2`, `V2→V1`) on all 17 videos available in the environment (6 real recordings, 10 synthetic overlay fixtures across Chromium WebM and Mobile WebKit MP4, and the orientation control). Flag the 4 private local-only recordings for final Mac gate verification before merging.
