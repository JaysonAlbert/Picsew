# Feedback Inline Validation, Explicit Consent, and Prefilled GitHub Fallback

## Problem

Both web and native iOS feedback flows had UX trust and reliability gaps:

- Submitting short or invalid input on web threw raw `ZodError` JSON arrays into the alert banner.
- Web feature requests hardcoded `willingToTestBeta: true` without any user consent control.
- The web feedback form always displayed a "Diagnostic context included" box with placeholder values (`Duration: -s, Resolution: -x-, Logs: 0`), even before uploading a video or on feature requests.
- When `VITE_FEEDBACK_ENDPOINT` was unset, the web form showed developer-facing copy telling users to connect a backend endpoint.
- On native iOS, tapping `Send feedback` opened a blank `github.com/JaysonAlbert/Picsew/issues/new` URL, discarding everything typed in the `TextEditor`.

## Scope

- Web schema & validation (`src/lib/feedback.ts`, `src/lib/feedback-client.ts`)
- Web feedback UI & localization (`src/components/FeedbackForm.tsx`, `src/components/FeedbackPage.tsx`, `src/styles/product.css`, `src/locales/en.json`, `src/locales/zh.json`)
- Native iOS feedback screen (`apps/ios-native/PicsewApp/Features/Feedback/FeedbackFeature.swift`)
- Automated unit and E2E tests (`src/lib/feedback-client.test.ts`, `e2e/picsew.spec.ts`, `apps/ios-native/PicsewApp/Tests/PicsewAppTests/PicsewAppTests.swift`)

## Design Choices

1. **Structured `safeParse` validation**: Add custom user-facing validation messages in `src/lib/feedback.ts` and expose `validateFeedbackSubmission` returning structured per-field error codes. `submitFeedback` validates with `safeParse` and throws a plain `FeedbackValidationError` instead of raw `ZodError` JSON.
2. **Inline errors & character counters**: Render localized inline error messages and live `current / min` counters beneath affected fields (`Details`, `Use case`, `Requested feature`, `Error details`, `Email`). Place `Stage` and `Severity` side by side on desktop bug reports.
3. **Explicit beta consent**: Bind an unchecked-by-default checkbox on `feature_request` to `willingToTestBeta`.
4. **Honest diagnostics**: Show the diagnostic context summary only for `bug_report` and `processing_failure` when real video metadata or processing logs exist.
5. **Prefilled GitHub fallback & copy**: Preserve `VITE_FEEDBACK_ENDPOINT` remote delivery; when unset, save locally and show plain user-facing copy with one-click prefilled GitHub issue and copy-to-clipboard actions. Truncate long diagnostic logs to keep encoded GitHub URLs under 6,000 characters and inform the user when truncated.
6. **Native iOS prefilled GitHub handoff**: Add `FeedbackGitHubIssueBuilder` to percent-encode `title` and `body` query parameters under 6,000 characters, add minimum-length guidance and a `Copy feedback` fallback in `FeedbackFeatureView`.

## Acceptance Criteria

- Submitting a 3-character message on web renders a plain localized inline error under `Details` and never prints JSON brackets or `ZodError`.
- Opening web feedback before uploading a video hides empty diagnostic placeholders.
- Submitting a web feature request without checking beta consent sends `willingToTestBeta: false`.
- Submitting on web without `VITE_FEEDBACK_ENDPOINT` shows plain user-facing confirmation with prefilled GitHub and copy buttons and no backend setup instructions.
- Tapping `Send feedback` on iOS opens `github.com/JaysonAlbert/Picsew/issues/new` with the typed draft prefilled in `title` and `body`.

## Planned Tests

- Vitest unit tests in `src/lib/feedback-client.test.ts`
- Playwright E2E tests in `e2e/picsew.spec.ts` and `e2e/web-ui.spec.ts`
- Swift Testing unit tests in `apps/ios-native/PicsewApp/Tests/PicsewAppTests/PicsewAppTests.swift`
