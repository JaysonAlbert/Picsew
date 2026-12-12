# Web Precision Studio UI & Interaction Refresh

Date: 2026-12-12

## Problem and scope

Live desktop and mobile inspection of the Web surface (`picsew.ibotcloud.top`) identified both functional UI defects and visual/interaction polish gaps:

1. **Feedback form action overflow (P0)**: On desktop and mobile, `Submit` collapses vertically letter-by-letter while `Cancel` stretches past the card's right edge because `.app-secondary-action` enforces `width: 100%` alongside a `flex-1` submit button.
2. **Detached desktop utility menu (P0)**: At desktop widths, `.app-utility-sheet` anchors to the far top-right viewport edge rather than the centered header trigger, and blurs the entire viewport for two menu items. Switching language leaves the menu open.
3. **Onboarding dialog desktop positioning and initial focus outline (P0)**: On desktop, the onboarding modal sits visually low and shows a harsh browser focus rectangle on its non-interactive heading on initial open.
4. **Desktop upload emptiness and weak dropzone affordance (P1)**: At wide desktop widths (1280px–1440px), the single narrow card leaves most of the viewport empty, lacks a clear dashed dropzone / drag-and-paste affordance, and hides video preview inside a raw `<details>` block.
5. **Processing and preview interaction polish (P1)**: Processing shows only a bare ring without stage milestones; preview lacks an explicit zoom toggle button, one-click clipboard copy on capable browsers, and non-blocking toast feedback (`sonner` is installed but unused).
6. **Appearance control & guide re-entry (P2)**: Users cannot manually toggle light/dark appearance or reopen the quick guide from the utility bar.

This branch refreshes the Web UI and interactions under **Precision Apple Studio** while staying strictly aligned with the shared visual contract in [product-ui-guidelines.md](../product-ui-guidelines.md) and [shared-technology-theme.md](shared-technology-theme.md). OpenCV algorithms, native iOS Swift packages, and analytics contracts stay outside scope.

## Design choice

- **Shared visual DNA preserved**: Retain `#2457E6` electric-blue primary actions, `#6941C6` restrained violet secondary accents, cool-white (`#F3F6FC` / `#FFFFFF`) light surfaces, and navy (`#080F20` / `#121D33`) dark surfaces with >= 4.5:1 text/action contrast. Layer subtle top-edge radial ambiance via `background-image` while keeping solid `background-color` roles intact.
- **Explicit theme control**: Support system default plus manual light/dark switching persisted in `localStorage` (`picsew:theme-preference:v1`), exposed in the header and utility menu.
- **Anchored utility menu & clean header**: Keep the `Open menu` button anchored cleanly with a right-aligned dropdown relative to `.product-header`, auto-closing on language switch, and add a quick guide trigger and theme switcher.
- **Wide-desktop Precision Studio stage (`>= 960px`)**: Use a balanced two-column upload workspace—left editorial heading + concise 3-step visual overview, right elevated dashed dropzone stage with `privacy` caption and primary action tray immediately beneath—while preserving the 640px–959px single-column layout and `< 640px` mobile thumb-zone layout.
- **Full-viewport drag & clipboard paste**: Highlight the dropzone cleanly on drag, accept `video/mp4,video/quicktime,video/*`, support pasting video files (`Ctrl/Cmd + V`), and display recording metadata chips (duration, resolution, size) directly on selection.
- **Structured processing card**: Pair the animated SVG progress ring and scan-line highlight with a compact 4-milestone step indicator while staying compact (`<= 360px` desktop height).
- **Content-first preview upgrades**: Add a compact header zoom toggle (`1×` / `2×`), one-click PNG clipboard copy when supported, subtle studio canvas framing, and `sonner` toast feedback while maintaining >= 75% mobile viewer height, >= 44px touch targets, no technical result-details block, and original-pixel exports.

## Acceptance criteria and planned tests

- Feedback form `Submit` and `Cancel` buttons render side-by-side (or wrap cleanly) within the card bounds with zero overflow or vertical single-character wrapping on desktop and mobile.
- Utility menu anchors cleanly to the header container and closes automatically after toggling language.
- Onboarding dialog centers vertically on desktop, retains keyboard focus trap and Escape return-to-import behavior, and hides the harsh initial focus outline on the non-interactive heading.
- All existing unit tests (`npm run test:unit`), lint/typecheck (`npm run check`), build (`npm run build`), and Playwright smoke tests (`npm run test:e2e:smoke`) pass, plus new regression tests covering feedback button bounds, theme switching, anchored utility menu, and preview zoom/copy interactions.
- Fresh desktop and mobile screenshots in both light and dark modes are captured for visual review before merging to `main`.
