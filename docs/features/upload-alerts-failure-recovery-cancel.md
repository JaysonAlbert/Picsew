# Upload Rejection Alerts, Typed Failure Recovery, and Cancel Controls

## Problem

1. **Silent file rejection**: `src/components/VideoUpload.tsx` checks `file.type.startsWith("video/")` in drop, picker, and paste handlers and silently returns when a user supplies a non-video file or a valid video whose browser-reported `file.type` is empty.
2. **Generic failure recovery**: `src/App.tsx` tracks distinct failure codes (`empty_output`, `resources_unavailable`, `processing_failed`) for analytics, but passes only a boolean `generationFailed` flag to `VideoUpload`. All stitching failures render one generic alert without cause-specific guidance or an inline path to `FeedbackPage`. On iOS, `UploadFeature.swift` shows `model.errorMessage` without an inline button to report an issue.
3. **No processing cancellation**: Neither web `ProcessingView` + `processVideo` nor iOS `ProcessingFeature` + `PicsewAppShellModel` lets users abort an in-progress stitching run.

## Scope

- Web upload validation & alerts (`src/components/VideoUpload.tsx`, `src/locales/en.json`, `src/locales/zh.json`, `src/styles/product.css`)
- Typed failure messages and inline feedback actions (`src/App.tsx`, `src/components/VideoUpload.tsx`, `apps/ios-native/PicsewApp/Features/Upload/UploadFeature.swift`)
- Cooperative cancellation on web and iOS (`src/lib/picsew.ts`, `src/lib/analytics-events.ts`, `src/lib/analytics-task.ts`, `src/components/ProcessingView.tsx`, `src/App.tsx`, `apps/ios-native/PicsewApp/Core/PicsewAppShellModel.swift`, `apps/ios-native/PicsewApp/Features/Processing/ProcessingFeature.swift`)
- Unit and E2E tests covering validation, typed errors, inline feedback, and cancellation.

## Design Choices

- **File validation**: Accept `file.type.startsWith("video/")`, plus `.mp4`, `.mov`, `.m4v`, and `.webm` when `file.type` is empty, delegating actual decode validation to browser metadata loading (`recordingStatus === "unreadable"`). Reject other files with an inline `role="alert"` message that clears when a valid file is selected or selection is cleared.
- **Typed failure alerts**: Keep `generationFailed` for compatibility while passing `failureCode: TaskErrorCode | null` and `onOpenFeedback` to `VideoUpload`. Map `empty_output`, `resources_unavailable`, and `processing_failed` to distinct localized troubleshooting messages with an inline `Report issue` button opening `FeedbackPage` with attached diagnostics. Mirror the inline `Report issue` button next to `model.errorMessage` in iOS `UploadFeature.swift`.
- **Cooperative cancellation**:
  - Web: Add an optional `AbortSignal` parameter to `processVideo` (returning `"cancelled"` on abort), check `signal.aborted` between pipeline stages and frame seeks, suppress late progress callbacks, and ensure OpenCV `Mat` cleanup in `extractFrames`, `stitchKeyframes`, `processTrajectory`, and `processVideo`. Wire `AbortController` in `App.tsx`, record `"processing_cancelled"` in `cancel_reason`, and return to `upload` without an error alert.
  - iOS: Track the active processing `Task` and run token in `PicsewAppShellModel`, ignore late `ProgressBridge` updates and `CancellationError` after cancel, add `cancelProcessing()`, and expose a Cancel button in `ProcessingFeature.swift`.

## Acceptance Criteria

- Dropping, picking, or pasting a non-video file displays an inline `role="alert"` message; selecting a valid video or clearing selection dismisses it.
- Empty-MIME `.mp4`, `.mov`, `.m4v`, and `.webm` files are accepted for metadata decoding.
- `empty_output`, `resources_unavailable`, and `processing_failed` render distinct localized troubleshooting copy and an inline feedback button that opens `FeedbackPage`.
- iOS `UploadFeatureView` shows an inline `Report issue` button next to `model.errorMessage` calling `model.showFeedback()`.
- Web and iOS processing views provide a Cancel button that cooperatively cancels active work and returns cleanly to upload with no error banner.

## Planned Tests

- Unit tests in `src/components/VideoUpload.test.tsx`, `src/components/ProcessingView.test.tsx`, `src/lib/picsew-result.test.ts`, `src/lib/analytics-events.test.ts`, and `src/lib/analytics-task.test.ts`.
- E2E tests in `e2e/web-ui.spec.ts` and `e2e/analytics.spec.ts`.
- Swift tests in `apps/ios-native/PicsewApp/Tests/PicsewAppTests/PicsewAppTests.swift`.
