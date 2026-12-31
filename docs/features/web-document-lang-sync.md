# Web Document Language Sync and Language Switcher `lang` Attributes

## Problem

- `index.html` hardcodes `<html lang="en">` on the root element.
- `src/i18n.ts` initializes `i18next` with `LanguageDetector` and `en`/`zh` resources, but never synchronizes `document.documentElement.lang` on startup or on `languageChanged` events. When the UI renders in Chinese, screen readers and assistive technologies still see `lang="en"`, failing WCAG 2.2 SC 3.1.1 (Language of Page, Level A, Technique H57).
- `src/components/LanguageSwitcher.tsx` renders opposite-language text (`"中文"`, `"English"`, `"切换到中文"`, `"Switch to English"`) without a `lang` attribute, failing WCAG 2.2 SC 3.1.2 (Language of Parts, Level AA, Technique H58).

## Scope

- `src/i18n.ts`: normalize the active resolved `i18next` language to `"zh"` or `"en"` and sync `document.documentElement.lang` on initialization and on `languageChanged`, guarded for non-DOM environments.
- `src/components/LanguageSwitcher.tsx`: derive `targetLang` (`"en"` when Chinese is active, `"zh"` otherwise) and set `lang={targetLang}` on both the visible label `<span>` and the `sr-only` `<span>`, keeping `title` aligned with `targetLang`.
- `src/i18n.test.ts` and `src/components/LanguageSwitcher.test.tsx`: unit tests covering startup sync, language switching, regional/unsupported locale normalization, non-DOM safety, and switcher markup in both `showLabel` modes.
- Out of scope: visual layout changes, translation copy changes, and `src/components/SEO.tsx` `Helmet` `htmlAttributes` (which must remain unset so it does not overwrite `document.documentElement.lang`).

## Design Choice

- Export `resolveDocumentLanguage` and `syncDocumentLanguage` from `src/i18n.ts`.
- Normalize regional tags (`zh-CN`, `zh-Hans`, `en-US`) and unsupported locales (`fr-FR`) via `i18n.resolvedLanguage ?? lng` with fallback to `"en"`, so `<html lang>` always matches the rendered copy.
- Register the `i18n.on("languageChanged", ...)` listener before `i18n.init(...)` and also invoke `syncDocumentLanguage` after `i18n.init(...)` resolves.
- Guard DOM access with `typeof document !== "undefined" && document.documentElement` so Node SSR/Vitest tests remain safe.
- Keep `LanguageSwitcher.tsx` free of direct `../i18n` imports to avoid side-effect initialization in component unit tests that mock `react-i18next`.

## Acceptance Criteria

1. On startup with English, Chinese, regional (`zh-CN`, `en-US`), or unsupported (`fr-FR`) locale, `document.documentElement.lang` is set to `"zh"` or `"en"` matching the rendered copy.
2. Calling `i18n.changeLanguage` updates `document.documentElement.lang` accordingly.
3. Importing `src/i18n.ts` or calling `syncDocumentLanguage` in Node (no `document`) does not throw.
4. `LanguageSwitcher` sets `lang="zh"` on `"中文"` / `"切换到中文"` when English is active, and `lang="en"` on `"English"` / `"Switch to English"` when Chinese is active, in both `showLabel={true}` and `showLabel={false}` modes.

## Planned Tests

- `npm run test:unit` (`src/i18n.test.ts`, `src/components/LanguageSwitcher.test.tsx`, plus existing unit tests)
- `npm run typecheck` and `npm run lint`
- `npm run build`
- Browser verification confirming `<html lang>` updates on startup and language toggle, plus visual screenshot inspection.
