# Web Utility Sheet Radix Popover Accessibility

## Problem

`src/components/AppUtilityMenu.tsx` rendered `#app-utility-sheet` with `role="menu"` around headings, paragraphs, and standard `Button` elements, used a manual `window` `keydown` Escape handler without restoring focus to the trigger button, and kept a static `aria-label="Open menu"` even while expanded. Live axe-core and keyboard audits flagged:

- Critical `aria-required-children` violation on `#app-utility-sheet` in light and dark modes (WCAG 2.2 SC 1.3.1 / SC 4.1.2).
- Broken focus order on open and focus loss to `document.body` on Escape (WCAG 2.2 SC 2.4.3).
- Static trigger accessible name that does not reflect expanded state (WCAG 2.2 SC 4.1.2).

## Scope

- Refactor `src/components/AppUtilityMenu.tsx` to use the shared `Popover`, `PopoverTrigger`, and `PopoverContent` primitives from `src/components/ui/popover.tsx` (`@radix-ui/react-popover`).
- Add localized `app.menu.close` strings in `src/locales/en.json` and `src/locales/zh.json` and dynamically switch the trigger `aria-label` based on `open`.
- Adjust `.app-utility-sheet` positioning and focus-visible styling in `src/styles/product.css` so Radix Popper handles placement (`align="end"`, `sideOffset={10}`) cleanly without altering visual geometry or right-edge alignment.
- Update unit tests in `src/components/AppUtilityMenu.test.tsx` and Playwright E2E assertions in `e2e/web-ui.spec.ts`.

## Design Choice

Use a non-modal Radix Popover disclosure (`role="dialog"`) instead of an ARIA `menu` widget:

- Native `Button` controls and `LanguageSwitcher` remain standard buttons with Tab / Shift+Tab navigation and do not require `menuitem` roles or roving tabindex.
- `PopoverContent` keeps `id="app-utility-sheet"`, `align="end"`, `sideOffset={10}`, and links the sheet heading and description via `aria-labelledby` and `aria-describedby`.
- `PopoverTrigger` explicitly sets `aria-controls="app-utility-sheet"` so it matches the custom `id` on `PopoverContent`, while Radix manages `aria-expanded` and `aria-haspopup="dialog"`.
- Radix Popover automatically moves focus into `#app-utility-sheet` on open and restores focus to the trigger on Escape, outside dismissal, theme toggle, or language selection. When transitioning to the onboarding dialog (`onOpenGuide`) or feedback page (`onOpenFeedbackPage`), `onCloseAutoFocus` prevents Radix from stealing focus back to the header trigger.

## Acceptance Criteria

- Zero axe-core violations (including `aria-required-children`) on `#app-utility-sheet` in desktop light and dark modes.
- Opening `#app-utility-sheet` with Enter or Space moves keyboard focus inside the popover.
- Pressing Escape from any button inside `#app-utility-sheet` closes the sheet and restores focus to the trigger button rather than `document.body`.
- Selecting "How it works" or "Feedback" closes the sheet and hands focus to the onboarding dialog or feedback page instead of pulling focus back to the trigger.
- Trigger exposes `aria-expanded="false"` with `Open menu` / `打开菜单` when collapsed and `aria-expanded="true"` with `Close menu` / `关闭菜单` when expanded.
- Existing utility menu E2E assertions pass, including right-edge alignment within 4px, language switching, and opening the feedback page.

## Planned Tests

- Unit tests (`src/components/AppUtilityMenu.test.tsx`): verify closed and open trigger attributes, `role="dialog"`, `aria-labelledby` / `aria-describedby` linkage, and action buttons via `npm run test:unit`.
- E2E tests (`e2e/web-ui.spec.ts`): verify keyboard open/Tab/Escape focus restoration, secondary-flow focus handoff to onboarding, ARIA dialog attributes, localized open/close labels, right-edge alignment within 4px, language switching, and feedback navigation.
- Lint, typecheck, build, and change-rationale log checks (`npm run typecheck`, `npm run lint`, `npm run build`, `npm run log:check`).
