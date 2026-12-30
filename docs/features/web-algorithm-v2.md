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
