# Real recording regressions

## Floating control

The original source supplied by the user for the repeated down-arrow issue is
stored locally as `floating-arrow-2026-10-01.mp4` in this directory. The user explicitly chose local-only storage for the original video; it is
ignored by Git. Only the test code and this sample documentation are committed.

- Original filename: `ScreenRecording_10-01-2026 12-38-08_1.MP4`.
- SHA-256: `b253a6975b933c41c96ec6ac6f3756a8944061e557985e2fba4ea79e88859560`.
- Size: 21,615,810 bytes; duration: 11.485261 seconds.
- Codec: HEVC; dimensions: 1206 × 2622; average frame rate: approximately 60 fps.
- Defect: a white circular scroll-to-bottom button stays at the same viewport
  position while the conversation scrolls; the old output repeats its black arrow.
- Preservation: original bytes; no transcode, crop or content modification.

Place the original file at the path above, then run:

```sh
PICSEW_VIDEO_E2E=1 npx playwright test e2e/algorithm-recordings.spec.ts --grep floating-arrow-2026-10-01
```

The test requires a browser that can decode HEVC (installed Chrome on this Mac).
It saves `stitched.png` and `diagnostics.json` under ignored `test-results/`.
The fixture's opt-in case fails if the original source is absent. Default CI
continues to validate the public synthetic floating-control fixtures.

See [fixture investigation](../../docs/features/real-floating-arrow-recording.md)
and [algorithm design](../../docs/features/floating-overlay-stitching-fix.md).

## Regression acceptance

The original baseline generated a 1206 × 5893 image with three fixed-arrow
occurrences, including cropped duplicates. The updated test seeks the input to
0.5 seconds and samples the measured upper glyph at x=578, y=2100 (50 × 34), then
counts matching black/white shapes in the output. The source template itself is
validated so a black or empty decoded frame cannot create a false pass.

Acceptance is exactly one occurrence in the final 600 output rows, where the
recording never reveals a clean background for the footer button. A nonempty
image alone no longer passes this sample's test. The new result is 1206 × 8108,
with one footer occurrence; restored candidates also recover omitted content.
See [the incremental fix](../../docs/features/floating-arrow-real-recovery.md).
Other local recordings check the measured output dimensions. Public synthetic
fixtures separately verify document pixels and genuine moving arrows.

## Paused scroll recordings (2026-12-24)

These original 1206 × 2622 HEVC samples stay local in this directory.

| Local filename                 | SHA-256                                                          | Expected height |
| ------------------------------ | ---------------------------------------------------------------- | --------------- |
| scroll-2026-12-24-08-26-48.mp4 | fdf62750a597d2b35955826f8a8e643d29f2ba6281fa658a9c91714b057ea0b8 | 5918            |
| scroll-2026-12-24-08-28-04.mp4 | 1eb1372308e705d8cf0600ba90558019f16d7447751ea15d135aa0c806200d7a | 5878            |

Run both with `npm run test:scroll` using installed Chrome with HEVC support.
The full `npm run test:e2e:video` suite also includes them. Each case compares
overlapping bands of text with the original recording at measured resting
positions and checks the footer and total height.

## Required gate

Run `npm run test:video:gate` before merging. Husky runs the same browser-free
command (Vitest + Node + FFmpeg + real OpenCV.js WASM) after `lint-staged`
before each commit, natively decoding HEVC without launching a browser. Use
`npm run test:video:gate:browser` / `npm run test:video:compare` for isolated
Chrome/Chromium/WebKit cross-decoder checks and timing/memory comparisons.

Keep `demo5.mp4` at the checkout root and the three private originals in
`fixtures/recordings/`. Linked worktrees can read these ignored files from
the main checkout. Set `PICSEW_REQUIRE_PRIVATE_VIDEOS=1` to fail if any private
recording is missing. Missing samples, skipped cases and untested videos under
the root or `fixtures/` fail the gate. Register new cases with a `video`
annotation containing the repository-relative path and verify their content.

In GitHub Actions (`verify-core`), store the 4 original un-transcoded files in a
private repository (default: `<owner>/picsew-private-fixtures`, overridable via
`vars.PRIVATE_FIXTURES_REPO`) and configure either `PRIVATE_FIXTURES_DEPLOY_KEY`
(recommended, read-only Deploy Key) or `PRIVATE_FIXTURES_TOKEN` (read-only
Fine-grained PAT). When either secret is present, CI checks out the private repo
with `persist-credentials: false`, enforces `PICSEW_REQUIRE_PRIVATE_VIDEOS=1`,
and removes all private files in an `if: always()` step without uploading them
as artifacts. External fork PRs without credentials verify the 17 public videos.
See [browser-free video gate](../../docs/features/browser-free-video-gate.md)
and [web scroll continuity](../../docs/features/web-scroll-continuity.md).
