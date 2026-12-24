# Web Material Design 3 Expressive UI Refresh

Date: 2026-12-23

## Problem and scope

Following visual comparison in Stitch project `14370279256299185093` (baseline vs. Proposal A Apple HIG vs. Proposal B Google Material Design 3 Expressive), the user selected **Proposal B (Google Material Design 3 Expressive)** for the Picsew Web surface.

This branch refreshes the Web UI across the full journey (`Upload → Processing → Preview`) and secondary surfaces (`Onboarding`, `Utility Menu`, `Feedback`) in both light and dark modes and English/Chinese locales. OpenCV stitching algorithms, analytics contracts, native iOS Swift packages (`apps/ios-native/`), and transitional Capacitor config stay outside scope.

## Design choice

### Tonal surface ladder

Depth is communicated through a 5-tier Material 3 tonal surface ladder rather than heavy shadows or background radial glows:

| Surface role            | Light     | Dark      | Usage                                      |
| ----------------------- | --------- | --------- | ------------------------------------------ |
| Canvas (`low`)          | `#F1F4FC` | `#0E121B` | Page background, dashed dropzone well      |
| Chrome (`surface`)      | `#F9F9FF` | `#141925` | Preview top bar, subtle notes              |
| Card (`lowest`)         | `#FFFFFF` | `#181E2C` | Main stage cards, floating pill dock       |
| Container (`container`) | `#E8EEF9` | `#1F2638` | Viewer frame canvas, circular icon buttons |
| High (`high`)           | `#DFE7F6` | `#283147` | Hover/active tonal fills                   |

### Semantic color roles

All colors live in `src/styles/product.css` and are verified for WCAG AA contrast (`>= 4.5:1` for normal text and filled actions, `>= 3:1` for non-text UI boundaries):

| Role                 | Light (bg / fg)       | Dark (bg / fg)        |
| -------------------- | --------------------- | --------------------- |
| Primary              | `#1B55DF` / `#FFFFFF` | `#AFC6FF` / `#002A78` |
| Primary container    | `#DAE2FF` / `#001849` | `#1E356B` / `#DAE2FF` |
| Secondary container  | `#DCE3F5` / `#141D2E` | `#263149` / `#DCE4F8` |
| Tertiary             | `#6B46C1`             | `#D3BCFF`             |
| Tertiary container   | `#EDE2FF` / `#230B5A` | `#3A2569` / `#EDE2FF` |
| Success              | `#146C2E`             | `#6DD58C`             |
| Success container    | `#D3F4DC` / `#0C4B20` | `#123A22` / `#C4F3D2` |
| Error                | `#B3261E`             | `#FFB4AB`             |
| Error container      | `#F9DEDC` / `#410E0B` | `#53181F` / `#FFDAD6` |
| On surface / variant | `#181C24` / `#444B5A` | `#E3E7F0` / `#B8C0D0` |
| Outline / variant    | `#747B8C` / `#C5CCD9` | `#8F97A8` / `#3A4358` |

### Shape, layout, and component upgrades

- **Centered desktop studio canvas (`>= 960px`)**: Vertically centers the two-column Upload workspace (left editorial hero + `01`/`02`/`03` three-color tonal step cards; right unified `28px` Extra-Large M3 stage card) and the Processing card inside `100dvh`.
- **Upload stage**:
  - Empty state displays a custom scrolling-recording icon (vertical rounded phone bezel + play triangle + downward chevron), M3 Assist Chips (`8px` radius: `MP4 / MOV`, desktop `Drag & drop` & `Ctrl / ⌘ + V paste`, mobile `On-device`), and a full-pill tonal `Choose video` button inside the dashed well.
  - Selected/ready state shows a vertical `78×138px` phone-bezel video thumbnail (stylized scrolling-content frame, play badge, and tabular clock duration — avoiding a second eager `<video>` element that contends with WebKit's decoder during processing), M3 readiness pill, filename, metadata chips (size, duration, resolution), an outlined pill `Replace video` action, and the collapsible playable `<details>` preview.
  - Full-pill `56px` filled `Create screenshot` CTA sits right beside the hairline-separated privacy caption on desktop (`0 <= gap <= 32px`) and remains anchored at the bottom thumb zone on narrow mobile (`< 640px`).
- **Processing stage**: Thick `11px` rounded-cap M3 circular progress indicator (`r=66`, symmetric track gap, and stop indicator dot mapped to the end of the inactive track near 12 o'clock after `-90deg` rotation), paired with a 4-segment pill progress bar, 4 tonal milestone pills, and a tonal keep-open pill. Keeps desktop card height compact (`<= 360px`).
- **Preview stage**: Compact `52px`/`58px` top bar with tonal pill `New` back button and tonal `1×`/`2×` zoom toggle (Primary Container tint when zoomed). Desktop centers the stitched image at a comfortable `480px` reading width (`min(960px, 200%)` at `2×` zoom); mobile keeps full-width edge-to-edge scrolling occupying `>= 75%` of the viewport. Export controls sit in a floating white M3 pill dock (`Save image` filled pill + `Copy` and `Share` Secondary Container tonal pills) with `>= 44×44px` targets and unmodified original PNG exports.
- **Secondary surfaces**: `Onboarding` uses `28px` radius and 3-color tonal step icon tiles matching the Upload overview; `Utility Menu` uses `24px` radius and `16px` tonal action buttons anchored within `4px` of the circular menu trigger; `Feedback` uses `28px` radius, `12px` tonal inputs, and full-pill `Submit` / outlined pill `Cancel` buttons.
- **Modern Web Guidance alignment**: Declares `<meta name="color-scheme" content="light dark">`, applies `:root` `color-scheme` and `accent-color`, defines `@media (forced-colors: active)` boundaries and rings using system color keywords, and opts into transitions/motion inside `@media (prefers-reduced-motion: no-preference)`.

## Acceptance criteria and planned tests

- Preserve all existing `data-testid` attributes, accessible names/roles, keyboard navigation, focus restoration, analytics events, error recovery states, and original-resolution PNG exports.
- Update unit tests (`VideoUpload.test.tsx`, `ProcessingView.test.tsx`, `PreviewView.test.tsx`) to verify M3 assist chips, video thumbnail/replace action, 4-segment progress track + stop indicator dot, and preview zoom/floating dock structure.
- Keep all existing Playwright smoke regressions green across both `chromium` and `mobile-webkit`, adding checks for desktop `480px` centered preview width (`~960px` at `2×`), 4-segment processing bar (`<= 360px` desktop height), and upload ready thumbnail bezel.
- Run `npm run check`, `npm run test:unit`, `npm run test:e2e:smoke`, and `npm run build` with zero errors, and visually inspect fresh desktop/mobile light and dark mode screenshots.

## Delivery evidence

- `npm run check`: passed (`0` errors, `10` pre-existing Playwright warnings).
- `npm run test:unit`: `16` test files, `66/66` tests passed.
- `npm run build`: passed (existing OpenCV chunk-size warning unchanged).
- Playwright E2E smoke (after final `src/styles/product.css` update): `67/67` passed across `e2e/floating-overlay.spec.ts` on Chromium (`5/5`, `29.1s`) and `e2e/web-ui.spec.ts`, `e2e/picsew.spec.ts`, `e2e/analytics.spec.ts` on Chromium (`31/31`) and mobile WebKit (`31/31`: `27` passed in the initial batch, while `selection` and `technology theme ... light` passed on immediate rerun after a WPE stall, followed by `technology theme ... dark` and `precision studio` passing with `--timeout=60000`; an earlier full single-pass run prior to removing the SVG stroke transition also passed all `67/67`).
- Local VM limitation (`[mobile-webkit] › e2e/floating-overlay.spec.ts`): all `5` synthetic MP4 tests timed out at Playwright's default `5000ms` assertion threshold in this remote Linux VM (~`5.9s` from click to preview in a direct WebKit probe confirming `480×1400` with `672,000/672,000` non-zero pixels and `44,604` recovered floating-control pixels). Unmodified `main` (`557e374`) tested in a clean temporary worktree reproduced the identical `5000ms` timeout (`11.6s`). `e2e/floating-overlay.spec.ts` was left untouched to preserve strict branch scope; GitHub Actions `ubuntu-24.04` CI validates the full matrix on the PR.
- Visual self-review: **GO**. Fresh Chromium screenshots verified across desktop light/dark empty upload, desktop ready state (stylized phone-bezel thumbnail + single-line `Create screenshot`), desktop processing (thick M3 ring + stop dot + 4-segment bar + single-row uniform milestone pills `<= 360px`), desktop preview (`480px` centered reading column + centered floating white pill dock), utility menu (right-anchored tonal items), onboarding dialog (3-color tonal step icon tiles + visible focus ring), feedback page (side-by-side pill `Submit`/`Cancel`), mobile light/dark preview (`>= 75%` height), Chinese mobile dark upload, and `320px` `200%` large-text preview (zero header overlap or pill clipping). Computed light and dark shell/action WCAG contrast passed `>= 4.5:1` inside `e2e/web-ui.spec.ts`.
