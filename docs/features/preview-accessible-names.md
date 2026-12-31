# Preview Header Button Accessible Names (WCAG 2.2 SC 2.5.3)

## Problem

Live Playwright and axe-core accessibility audits of `PreviewView` flagged serious `label-content-name-mismatch` violations under WCAG 2.2 SC 2.5.3 (Label in Name, Level A) and Failure `F96`:

1. **Zoom toggle button (`.product-zoom-toggle`)**: Displays `1×` or `2×` visually (`src/components/PreviewView.tsx`), while setting `aria-label` to `preview.actions.zoomIn` (`Zoom to 2×` / `放大到 2×`) or `preview.actions.zoomOut` (`Fit width` / `适应宽度`). Neither accessible name includes the visible `1×` or `2×` text.
2. **New capture button (`.product-new-capture`) in Chinese**: Displays `新建` (`preview.actions.new`), while `aria-label` uses `preview.actions.startOver` (`重新创建`), which does not contain `新建`.

## Scope

- Update `src/locales/en.json` and `src/locales/zh.json` so each preview header button's accessible name starts with its visible label text (WCAG 2.2 Technique `G208`).
- Keep `src/components/PreviewView.tsx` bindings (`aria-label`, `aria-pressed`), visible text, visual styling, and zoom toggle behavior unchanged.
- Keep English `preview.actions.startOver` as `"New capture"` so existing Playwright locators in `e2e/web-ui.spec.ts` and `e2e/analytics.spec.ts` remain valid.
- Add unit tests in `src/components/PreviewView.test.tsx` and update zoom button locators in `e2e/web-ui.spec.ts`.

## Design Choice

- **English (`src/locales/en.json`)**:
  - `preview.actions.startOver`: `"New capture"` (unchanged; starts with visible `"New"`)
  - `preview.actions.zoomIn`: `"1×, zoom to 2×"` (starts with `"1×"` using U+00D7 `×`)
  - `preview.actions.zoomOut`: `"2×, fit width"` (starts with `"2×"` using U+00D7 `×`)
- **Chinese (`src/locales/zh.json`)**:
  - `preview.actions.startOver`: `"新建长截图"` (starts with visible `"新建"`)
  - `preview.actions.zoomIn`: `"1×，放大到 2×"` (starts with `"1×"` using U+00D7 `×`)
  - `preview.actions.zoomOut`: `"2×，适应宽度"` (starts with `"2×"` using U+00D7 `×`)

Using the exact multiplication sign `×` (U+00D7) matches the visible `1×` / `2×` label rendered by `PreviewView.tsx` and allows speech-input users to activate the controls consistently across browsers without altering the compact header layout.

## Acceptance Criteria

- In both English and Chinese locales, `.product-new-capture` accessible name starts with its visible text (`New` / `新建`).
- In both English and Chinese locales, `.product-zoom-toggle` accessible name starts with `1×` when `zoom === 1` and `2×` when `zoom === 2`.
- `aria-pressed` and zoom toggle behavior remain intact.
- `npm run check`, `npm run test:unit`, `npm run build`, and Playwright E2E tests pass.

## Planned Tests

- Unit test in `src/components/PreviewView.test.tsx` verifying English and Chinese locale strings for `.product-new-capture` and `.product-zoom-toggle` (both `1×` and `2×` states) start with their visible label text.
- E2E test in `e2e/web-ui.spec.ts` verifying clicking the zoom toggle via its updated exact accessible names (`"1×, zoom to 2×"` and `"2×, fit width"`).
- Live browser verification of `PreviewView` in both English and Chinese locales across `1×` and `2×` zoom states.
