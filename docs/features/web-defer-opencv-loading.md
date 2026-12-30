# Defer OpenCV Loading Until Video Selection

## Problem

Every web visitor currently downloads and initializes `@techstark/opencv-js` (~11.33 MB raw / ~3.84 MB gzip) on initial page mount, even before selecting a video. Although `vite.config.ts` isolates `@techstark/opencv-js` into a separate `opencv` manual chunk excluded from `index.html` modulepreload, a mount-time `useEffect` in `src/App.tsx` unconditionally imports `./lib/opencv` and awaits `getOpenCV()`.

## Scope

- Web app startup and video selection flow (`src/App.tsx`, `src/components/VideoUpload.tsx`).
- Unit tests (`src/components/VideoUpload.test.tsx`) and Playwright E2E tests (`e2e/web-ui.spec.ts`).
- Out of scope: UI redesign, copy changes, Web Worker migration, stitching algorithm changes, and Vite chunking changes.

## Design Choice

1. Add an `"idle"` state to `engineStatus` (`"idle" | "loading" | "ready" | "failed"`) and initialize `App` with `"idle"`.
2. Remove the mount-time OpenCV loading `useEffect` in `src/App.tsx`.
3. Trigger OpenCV loading from `handleVideoSelect` whenever a non-null `File` is selected (covering file picker, drag-and-drop, clipboard paste, and native iOS import) via a deduplicated `ensureOpenCVLoaded` helper backed by a ref to the in-flight/resolved promise.
   - Selecting, replacing, or clearing a video reuses the single in-flight or resolved promise and never resets a `"ready"` engine back to `"loading"`.
   - On failure, clear the promise ref so selecting another video can retry cleanly, while setting `engineStatus` to `"failed"` so `VideoUpload` displays the existing engine error alert and reload action.
4. Keep `VideoUpload` treating `"idle"` as not ready without showing an error alert, and showing `upload.loadingResources` while a video is selected and either metadata or OpenCV is still loading.

## Acceptance Criteria

- Initial load of `/` issues zero network requests for `src/lib/opencv.ts` or the `opencv` chunk.
- Production bundle keeps `opencv` as an on-demand chunk not referenced in `build/index.html` (~169 kB gzip initial mount assets).
- Selecting a video transitions `engineStatus` from `"idle"` -> `"loading"` -> `"ready"` in parallel with video metadata decoding and enables screenshot creation once both are ready.
- Clearing or replacing a video does not trigger duplicate OpenCV loads or reset a ready engine.
- OpenCV initialization failure after video selection shows the reload alert and recovers after reload + selecting a video.

## Planned Tests

- `npm run check` (`eslint . && tsc --noEmit`)
- `npm run test:unit` (including new `VideoUpload` unit tests for `"idle"`, `"loading"`, and `"failed"` states)
- `npm run test:e2e:smoke` (including updated OpenCV failure recovery test and new E2E regression test asserting zero OpenCV requests on initial mount and single load across replace/clear)
- `npm run build` plus production bundle audit of `build/index.html` and `build/assets/`
