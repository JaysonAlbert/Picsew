# Native iOS sequential AVAssetReader decode and shared full-resolution keyframe pass

Date: 2026-12-29

## Problem and scope

`PicsewMediaAnalyzer` previously decoded video frames using synchronous zero-tolerance `AVAssetImageGenerator.copyCGImage(at:actualTime:)` loops directly inside `async` methods:

1. `extractLowResolutionGrayFrames` executed up to 480 zero-tolerance random seeks on Swift cooperative threads and omitted `maximumSize`, decoding full-resolution frames before downscaling on the CPU via `CGContext.draw`.
2. `PicsewNativeAppPipeline.run` reloaded `PicsewVideoMetadata` and decoded every keyframe in `filtered.cleanIndices` twice — once in `extractFullResolutionGrayKeyframes` and again in `extractFullResolutionColorKeyframes`.

This change optimizes native iOS/macOS media extraction in `PicsewMedia` and `PicsewAppCore` without modifying `PicsewAlgorithm`, UI screens, or the `PicsewAppPipelineStage.allCases` progress sequence.

## Design choices

1. **Single-pass sequential `AVAssetReader` for low-resolution grayscale extraction**
   - `extractLowResolutionGrayFrames` uses `AVAssetReader` + `AVAssetReaderTrackOutput` configured with `kCVPixelFormatType_32BGRA` and `alwaysCopiesSampleData = false`.
   - Frames are sampled sequentially at `Double(index) * metadata.frameIntervalSeconds` up to `extractionCount`, holding the previous frame across variable-frame-rate (VFR) gaps and cancelling reading as soon as `extractionCount` frames are captured.
   - Each sampled `CVPixelBuffer` is rasterized directly into a `CGColorSpaceCreateDeviceGray()` context sized to `request.resizeScale` using a normalized `preferredTransform` CTM (`F_src * T_norm * F_dst * S`) so upright dimensions and top-down row order match `AVAssetImageGenerator`.

2. **Dedicated background decode queue with prompt cancellation**
   - Synchronous `AVAssetReader.copyNextSampleBuffer()`, `AVAssetImageGenerator.copyCGImage`, and CoreGraphics rasterization execute on a dedicated `DispatchQueue` (`com.picsew.media.decode`, `.userInitiated`) bridged to Swift `async throws` via `withTaskCancellationHandler` and `withCheckedThrowingContinuation`.
   - Cancellation is checked on every frame; cancelling the Swift `Task` sets a lock-protected flag that halts reading and throws `CancellationError`.

3. **Combined single-pass full-resolution keyframe extraction**
   - Added `PicsewFullResolutionCombinedKeyframeBatch` and `PicsewMediaAnalyzer.extractFullResolutionKeyframes(from:keyframeIndices:metadata:request:)`.
   - Each requested keyframe index is decoded once into a `CGImage`, from which both `PicsewFullResolutionColorFrame` (RGBA) and `PicsewFullResolutionGrayFrame` (grayscale) are derived in memory.
   - `PicsewNativeAppPipeline.run` reuses its loaded `PicsewVideoMetadata` and invokes `extractFullResolutionKeyframes` once, emitting all `PicsewAppPipelineStage.allCases` stages in their original order.
   - Existing public methods (`extractLowResolutionGrayFrames`, `extractFullResolutionGrayKeyframes`, `extractFullResolutionColorKeyframes`) remain source-compatible and delegate to the non-blocking background-queue implementation.

## Acceptance criteria

- `extractLowResolutionGrayFrames` reads frames in a single sequential `AVAssetReader` pass without zero-tolerance random seeks.
- `PicsewNativeAppPipeline.run` decodes each keyframe in `filtered.cleanIndices` only once and derives grayscale frames in memory from the same decoded pass.
- No synchronous video decode call executes directly on a Swift cooperative thread, and task cancellation halts extraction promptly.
- All existing `PicsewMediaTests` and `PicsewAppCoreTests` pass unchanged, including `decodedColorKeepsVisualTopRow`, `decodedGrayKeepsVisualTopRow`, and `pipelineProgressStagesAdvanceInOrder`.
- New tests verify rotated (`preferredTransform`) orientation, task cancellation, single-pass full-resolution keyframe decode count, and record baseline vs optimized extraction wall-clock time on `test-video.mp4`.

## Planned tests

- `PicsewMediaTests`:
  - Existing metadata, low-res, full-res gray/color, and orientation tests.
  - Combined full-resolution keyframe extraction parity and single-decode verification.
  - Programmatic 90°-rotated video orientation test for both sequential `AVAssetReader` and combined full-res extraction.
  - Task cancellation test verifying prompt `CancellationError`.
  - Baseline vs optimized sequential extraction benchmark test on `test-video.mp4`.
- `PicsewAppCoreTests`:
  - Existing progress stage ordering and end-to-end sample video stitching tests.
  - New test asserting `PicsewNativeAppPipeline.run` decodes each keyframe in `filtered.cleanIndices` exactly once.
