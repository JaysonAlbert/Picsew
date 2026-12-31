# Toast Header Clearance Fix

## Problem

`<Toaster position="top-center" theme={theme} />` in `src/App.tsx` uses Sonner's default top offset, rendering error/status toasts directly over `.product-preview-header` (`New capture`, heading, and `1×` zoom toggle) on mobile viewports.

In CI (`mobile-webkit`), `e2e/analytics.spec.ts` (`download_error remains distinguishable from dispatch and allows retry`) clicks `"New capture"` immediately after `toast.error(...)` fires. The toast intercepts the pointer event, Playwright's click retry loop keeps the toast hovered (`data-expanded="true"`), and Sonner pauses its auto-dismiss timer until Playwright's 900,000 ms (15-minute) global test timeout expires. Retry #1 then passes in seconds, turning a ~3-minute `mobile-webkit` job into ~19 minutes (observed on PR #78 run `52754893723` and PR #84 run `52781584584`).

## Scope

- `src/App.tsx`: Configure top offset on `<Toaster>` (`offset={{ top: 76 }}` and `mobileOffset={{ top: 76 }}`).
- `e2e/analytics.spec.ts`: Bound the `"New capture"` click timeout to `{ timeout: 15_000 }` so future header occlusion fails fast instead of hanging for 15 minutes.

## Design Choice

- Use Sonner 2.0.3's supported `offset={{ top: 76 }}` and `mobileOffset={{ top: 76 }}` props so top-center toasts render cleanly below the ~56 px preview/app header while remaining well above the bottom action dock (unlike `bottom-center`, which could collide with primary bottom actions).
- Keep the E2E click assertion unchanged (`New capture` must be genuinely clickable without force-clicking or dismissing the toast manually), adding only `{ timeout: 15_000 }` to turn any regression into a fast failure.

## Acceptance Criteria

- Top-center Sonner toasts render below `.product-preview-header` on both desktop and mobile viewports without covering `New capture` or the zoom toggle.
- `e2e/analytics.spec.ts` (`download_error`) clicks `"New capture"` within 15 seconds while the error toast is visible.
- `npm run check`, `npm run test:unit`, `npm run build`, `npm run test:video:gate`, and multi-browser CI (`chromium`, `firefox`, `mobile-webkit`) pass.

## Planned Tests

- `npm run check`
- `npm run test:unit`
- `npm run build`
- `npm run test:video:gate` (via Husky pre-commit)
- Multi-browser CI E2E matrix on the PR, specifically confirming `Browser E2E (mobile-webkit)` completes in ~3–4 minutes with zero `download_error` timeout retries.
