# Typed Failure Codes, Inline Recovery Banners, and Semantic Error Tokens

## Problem

Stitching failures on Web collapse distinct failure causes (too few frames, no scrolling motion, no usable keyframes, unreliable overlap, or media decode exceptions) into two generic outcomes (`empty_output` or `processing_failed`) and render one generic text alert with no shortcut to report the issue even though diagnostic logs are already captured.

On Native iOS, `PicsewAppShellModel.startProcessing()` assigns raw `error.localizedDescription` from `PicsewAlgorithm` and `PicsewMedia` (containing internal computer-vision jargon such as _refined window_, _outside mask_, _low-resolution frames_, and _grayscale rendering context_) directly to `errorMessage`, and `UploadFeatureView` renders it in neutral `PicsewPalette.ink` because `PicsewPalette` has no semantic error tokens.

## Scope

- Define a shared set of six typed failure codes across Web and Native iOS:
  - `insufficient_frames` / `.insufficientFrames`
  - `no_scrolling_motion` / `.noScrollingMotion`
  - `no_usable_keyframes` / `.noUsableKeyframes`
  - `unreliable_overlap` / `.unreliableOverlap`
  - `media_decode_failed` / `.mediaDecodeFailed`
  - `unexpected_stitching_failure` / `.unexpectedStitchingFailure`
- Return typed failure codes from `processVideo` in `src/lib/picsew.ts` (preserving diagnostic logs and algorithm thresholds).
- Pass `failureCode` and `onReportIssue` from `src/App.tsx` into `src/components/VideoUpload.tsx` and render a compact inline semantic error banner with cause-specific title, recovery guidance, and a one-click `Report issue` button opening `FeedbackPage` with `lastProcessingError` and `processingLogs` attached.
- Add English and Chinese localized cause-specific error copy and `Report issue` labels to `src/locales/en.json` and `src/locales/zh.json`.
- Add adaptive `PicsewPalette.error` and `PicsewPalette.errorSubtle` color tokens in `PicsewDesignSystem`.
- Map all `PicsewAlgorithm` and `PicsewMedia` errors to plain-language titles and recovery guidance in `PicsewApp` and style the upload error banner in `UploadFeatureView` with the new semantic error tokens.

## Out of Scope

- Changing core stitching algorithm thresholds or adding automatic video trimming.
- Adding new backend endpoints or changing `FeedbackForm` submission behavior.

## Acceptance Criteria

1. Fewer than 2 frames, no scrolling window, no keyframes after filtering, unreliable overlap, or a decode exception on Web renders a distinct localized error banner in `VideoUpload`.
2. Clicking `Report issue` in the Web error banner opens `FeedbackPage` with `lastProcessingError` and `processingLogs` populated.
3. Clearing or replacing the selected video clears the failure state and removes the error banner on both Web and Native iOS.
4. Any `PicsewAlgorithm` or `PicsewMedia` error on Native iOS displays plain-language recovery copy instead of raw `error.localizedDescription`.
5. The Native iOS error banner uses `PicsewPalette.error` and `PicsewPalette.errorSubtle` in light and dark modes with WCAG AA contrast.

## Planned Tests

- Web unit tests: `src/lib/picsew-result.test.ts`, `src/components/VideoUpload.test.tsx`, `src/lib/analytics-events.test.ts`.
- Web E2E tests: `e2e/web-ui.spec.ts`, `e2e/analytics.spec.ts`.
- Native iOS tests: `PicsewDesignSystemTests.swift`, `PicsewAppTests.swift` (executed in macOS CI via `ios-native-harness.yml`).
