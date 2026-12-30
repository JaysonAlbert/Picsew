# Cooperative Cancellation and Navigation Lock During Stitching

## Problem

Users cannot stop an active stitching run on Web or Native iOS if they select the wrong screen recording or if processing stalls:

- Neither `src/components/ProcessingView.tsx` nor `apps/ios-native/PicsewApp/Features/Processing/ProcessingFeature.swift` provides a cancel action.
- `src/lib/picsew.ts` (`processVideo` / `extractFrames`) runs up to 480 video seeks and all stitching stages without checking an `AbortSignal`.
- `apps/ios-native/Packages/PicsewAppCore/Sources/PicsewAppCore/PicsewAppCore.swift` (`PicsewNativeAppPipeline.run`) and `PicsewMedia.swift` run all 9 pipeline stages and frame extraction loops without `Task.checkCancellation()`.
- Both apps leave secondary navigation (Feedback and Guide on Web; Feedback toolbar action on iOS) enabled during processing, allowing users to hide an active run in the background or return to an upload screen with a disabled CTA.

## Scope

1. **Web cooperative cancellation**: Per-run `AbortController` in `src/App.tsx`, `AbortSignal` threading through `src/lib/picsew.ts` (`processVideo`, `extractFrames`, `seekTo`, `readVideoFrame`, `findRefinedScrollingWindow`, `selectKeyframes`, `filterKeyframes`, `stitchKeyframes`, `processTrajectory`), and guaranteed OpenCV `Mat` cleanup in `finally` blocks.
2. **Native iOS cooperative cancellation**: Stored cancellable `Task` handle and `cancelProcessing()` on `PicsewAppShellModel`, `Task.checkCancellation()` before all 9 stages of `PicsewNativeAppPipeline.run` and inside `PicsewMediaAnalyzer` frame extraction loops.
3. **One-tap Cancel control**: Secondary pill Cancel button on Web `ProcessingView` below the keep-open pill (matching approved design) and matching secondary Cancel button on iOS `ProcessingFeatureView` below the supporting text.
4. **Clean abort recovery**: Reset running flags (`processingRef` / `isRunning`), clear partial canvas/result buffers, suppress stale progress callbacks from aborted runs, return to upload with the selected video intact, and display neutral cancellation feedback instead of an error alert.
5. **Locked secondary navigation**: Disable `AppUtilityMenu` (Feedback & Guide) on Web while `currentStep === "processing"`, and hide the Feedback toolbar action on iOS while `model.route == .processing` (with model-level guard in `showFeedback()`).

## Acceptance Criteria

- Clicking Cancel during frame extraction or stitching on Web aborts `processVideo`, frees OpenCV resources, resets `processingRef.current`, suppresses stale progress callbacks, and returns to upload with no error alert.
- Tapping Cancel on iOS cancels the active `Task`, sets `isRunning` to `false`, suppresses stale progress callbacks, and returns to `.upload` with `canStartProcessing` enabled for the selected video.
- Users cannot navigate to Feedback or Guide while processing is active on Web or iOS.
- Automated unit and E2E tests verify mid-run cancellation, resource cleanup, stale-callback suppression, and navigation locking on both platforms.
