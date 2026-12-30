# Unified Export Sheet (PNG, JPG, PDF, and Slices)

## Problem

Both the web app (`src/App.tsx`, `src/components/PreviewView.tsx`, `src/lib/native-media.ts`) and the native iOS app (`apps/ios-native/PicsewApp/`) currently export only a single full-height PNG file with hardcoded filenames (`long-screenshot.png` / `picsew-<uuid>.png`). Users sharing tall stitched screenshots to messaging apps encounter heavy compression or unreadable downscaling, and users archiving long articles or receipts cannot export paginated PDFs.

## Scope

- Preserve the existing one-tap lossless PNG save path on both Web (`Save image` / `Save to Photos`) and native iOS (`Save`).
- Add an `Export options` entry point in the preview action bar on both platforms that opens a unified export sheet.
- Support local, on-device export for:
  - **Formats**: `PNG`, `JPG`, `PDF`
  - **JPG quality**: slider from `60%` to `95%` (default `85%`) with live estimated output size
  - **Image layout (PNG / JPG)**: `Single image` or `Split into slices` with aspect ratio presets (`9:16`, `4:5`, `1:1`) and live slice count preview
  - **PDF layout**: `Single page` or `Paginated A4` with clean vertical pagination and live page count preview
- Retain the stitched `<canvas>` on Web while in Preview so custom exports encode on demand without re-running video stitching.
- Bundle multi-slice Web downloads into a single `.zip` archive (uncompressed STORE ZIP with CRC-32) and pass multiple `File` objects to `navigator.share` when supported.
- Replace the PNG-only iOS extension with a native exporter using `ImageIO` (PNG/JPG), `CGPDFContext` (PDF), and `CGImage.cropping(to:)` (slices), saving all slices in a single `PHPhotoLibrary.performChanges` batch and sharing multiple URLs via `ShareLink`.
- Localize all new Web labels and toast messages in English (`src/locales/en.json`) and Chinese (`src/locales/zh.json`).

## Out of Scope

- Interactive manual drag-to-adjust cutline editing.
- Post-stitch privacy redaction or annotations.
- Server-side transcoding or cloud uploads.

## Design Choices

1. **Zero new runtime dependencies**:
   - Web ZIP generation uses a minimal spec-compliant STORE (method 0) ZIP builder with CRC-32 (`src/lib/export-zip.ts`) because PNG and JPG payloads are already compressed.
   - Web PDF generation uses a minimal PDF 1.4 writer embedding JPEG (`/DCTDecode`) XObjects (`src/lib/export-pdf.ts`) so pages render natively in all PDF viewers without bundling heavy third-party libraries.
   - Native iOS uses only Apple system frameworks (`CoreGraphics`, `ImageIO`, `UniformTypeIdentifiers`, `Photos`, `SwiftUI`).
2. **Bounded memory**:
   - Slices and PDF pages are encoded sequentially; each temporary canvas buffer on Web is zeroed (`width = 0; height = 0`) immediately after encoding.
3. **Format-matched filenames**:
   - Single PNG: `long-screenshot.png` / `picsew-<uuid>.png`
   - Single JPG: `long-screenshot.jpg` / `picsew-<uuid>.jpg`
   - PDF: `long-screenshot.pdf` / `picsew-<uuid>.pdf`
   - Sliced Web ZIP: `long-screenshot-slices.zip` containing `long-screenshot-01.<ext>`, `long-screenshot-02.<ext>`, ...
   - Sliced iOS share files: `picsew-<uuid>-01.<ext>`, `picsew-<uuid>-02.<ext>`, ...
4. **Error resilience**:
   - Encoding, download, share, or photo-save failures surface a clear error message while keeping the preview screen intact for retry.

## Acceptance Criteria

- Web users can download and share PNG, JPG (with 60%–95% quality), PDF (single-page or paginated A4), and sliced ZIP archives from `PreviewView`.
- Native iOS users can save PNG, JPG, or sliced images to Photos in one batch and share PNG, JPG, PDF, or sliced image sets via `ShareLink`.
- Output filenames match the chosen format (`.png`, `.jpg`, `.pdf`, or `.zip`).
- One-tap PNG save remains unchanged and completes in one tap; custom export completes in 3 taps or fewer.
- Automated unit tests cover JPG quality encoding/estimation, PDF header and page generation, ZIP structure, and slice boundary calculation on both platforms.

## Planned Tests

- Web unit tests (`vitest`): `src/lib/export-engine.test.ts`, `src/lib/native-media.test.ts`, `src/components/PreviewView.test.tsx`.
- Web E2E tests (`playwright`): `e2e/web-ui.spec.ts` covering export sheet interactions, JPG quality + slices ZIP download, PDF Paginated A4 download, and visual layout checks.
- Native iOS unit tests (`Swift Testing`): `apps/ios-native/PicsewApp/Tests/PicsewAppTests/PicsewAppTests.swift` covering JPG quality encoding, PDF header & page count, slice boundaries, and shell model custom export/error handling.
