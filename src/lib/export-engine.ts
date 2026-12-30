import { buildPdfDocument, type PdfJpegPage } from "./export-pdf";
import { buildZipArchive } from "./export-zip";

export type ExportFormat = "png" | "jpg" | "pdf";
export type ImageLayoutMode = "single" | "slices";
export type PdfLayoutMode = "single-page" | "paginated-a4";
export type SliceAspectRatio = "9:16" | "4:5" | "1:1";

export interface ExportOptions {
  format: ExportFormat;
  /** Integer quality percentage from 60 to 95 (used when format === "jpg"). */
  jpgQuality: number;
  imageLayout: ImageLayoutMode;
  sliceAspectRatio: SliceAspectRatio;
  pdfLayout: PdfLayoutMode;
}

export interface SliceRange {
  index: number;
  y: number;
  height: number;
}

export interface PdfPageLayout {
  index: number;
  sourceY: number;
  sourceHeight: number;
  pageWidthPt: number;
  pageHeightPt: number;
  drawXPt: number;
  drawYPt: number;
  drawWidthPt: number;
  drawHeightPt: number;
}

export interface ExportFile {
  fileName: string;
  mimeType: string;
  blob: Blob;
}

export interface ExportBundle {
  files: ExportFile[];
  downloadBlob: Blob;
  downloadFileName: string;
  mimeType: string;
}

export const MIN_JPG_QUALITY = 60;
export const MAX_JPG_QUALITY = 95;
export const DEFAULT_JPG_QUALITY = 85;
export const PDF_JPEG_QUALITY = 0.9;

export const A4_WIDTH_PT = 595.28;
export const A4_HEIGHT_PT = 841.89;
export const A4_MARGIN_PT = 24;
const MAX_PDF_SINGLE_PAGE_PT = 14400;

export const SLICE_ASPECT_RATIOS: readonly SliceAspectRatio[] = [
  "9:16",
  "4:5",
  "1:1",
] as const;

export const DEFAULT_EXPORT_OPTIONS: ExportOptions = {
  format: "png",
  jpgQuality: DEFAULT_JPG_QUALITY,
  imageLayout: "single",
  sliceAspectRatio: "9:16",
  pdfLayout: "paginated-a4",
};

export function clampJpgQuality(quality: number): number {
  if (!Number.isFinite(quality)) return DEFAULT_JPG_QUALITY;
  return Math.min(
    MAX_JPG_QUALITY,
    Math.max(MIN_JPG_QUALITY, Math.round(quality)),
  );
}

export function getSliceHeightForRatio(
  imageWidth: number,
  aspectRatio: SliceAspectRatio,
): number {
  const safeWidth = Math.max(1, Math.round(imageWidth));
  switch (aspectRatio) {
    case "9:16":
      return Math.max(1, Math.round((safeWidth * 16) / 9));
    case "4:5":
      return Math.max(1, Math.round((safeWidth * 5) / 4));
    case "1:1":
      return safeWidth;
  }
}

export function calculateSliceRanges(
  imageWidth: number,
  imageHeight: number,
  aspectRatio: SliceAspectRatio,
): SliceRange[] {
  const width = Math.max(1, Math.round(imageWidth));
  const height = Math.max(1, Math.round(imageHeight));
  const sliceHeight = getSliceHeightForRatio(width, aspectRatio);

  if (height <= sliceHeight) {
    return [{ index: 0, y: 0, height }];
  }

  const ranges: SliceRange[] = [];
  let y = 0;
  let index = 0;
  while (y < height) {
    const chunkHeight = Math.min(sliceHeight, height - y);
    ranges.push({ index, y, height: chunkHeight });
    y += chunkHeight;
    index += 1;
  }
  return ranges;
}

export function calculatePdfPages(
  imageWidth: number,
  imageHeight: number,
  mode: PdfLayoutMode,
): PdfPageLayout[] {
  const width = Math.max(1, Math.round(imageWidth));
  const height = Math.max(1, Math.round(imageHeight));

  if (mode === "single-page") {
    let pageWidthPt = A4_WIDTH_PT;
    let pageHeightPt = (pageWidthPt * height) / width;
    if (pageHeightPt > MAX_PDF_SINGLE_PAGE_PT) {
      const shrink = MAX_PDF_SINGLE_PAGE_PT / pageHeightPt;
      pageWidthPt *= shrink;
      pageHeightPt = MAX_PDF_SINGLE_PAGE_PT;
    }
    return [
      {
        index: 0,
        sourceY: 0,
        sourceHeight: height,
        pageWidthPt,
        pageHeightPt,
        drawXPt: 0,
        drawYPt: 0,
        drawWidthPt: pageWidthPt,
        drawHeightPt: pageHeightPt,
      },
    ];
  }

  const printableWidth = A4_WIDTH_PT - A4_MARGIN_PT * 2;
  const printableHeight = A4_HEIGHT_PT - A4_MARGIN_PT * 2;
  const scale = printableWidth / width;
  const maxSourceHeightPerPage = Math.max(
    1,
    Math.floor(printableHeight / scale),
  );

  const pages: PdfPageLayout[] = [];
  let sourceY = 0;
  let index = 0;
  while (sourceY < height) {
    const sourceHeight = Math.min(maxSourceHeightPerPage, height - sourceY);
    const drawWidthPt = printableWidth;
    const drawHeightPt = sourceHeight * scale;
    // PDF origin is bottom-left; align each slice to the top margin.
    const drawXPt = A4_MARGIN_PT;
    const drawYPt = A4_HEIGHT_PT - A4_MARGIN_PT - drawHeightPt;

    pages.push({
      index,
      sourceY,
      sourceHeight,
      pageWidthPt: A4_WIDTH_PT,
      pageHeightPt: A4_HEIGHT_PT,
      drawXPt,
      drawYPt,
      drawWidthPt,
      drawHeightPt,
    });
    sourceY += sourceHeight;
    index += 1;
  }

  return pages;
}

/**
 * Estimates JPG output byte size from pixel count and quality (60-95%).
 * Deterministic and instant so dragging the slider never allocates canvases.
 */
export function estimateJpgSizeBytes(
  imageWidth: number,
  imageHeight: number,
  qualityPercent: number,
): number {
  const pixels = Math.max(1, imageWidth) * Math.max(1, imageHeight);
  const clamped = clampJpgQuality(qualityPercent);
  // Typical UI screenshot JPEG density ranges from ~0.18 B/px at 60% to ~0.78 B/px at 95%.
  const normalized =
    (clamped - MIN_JPG_QUALITY) / (MAX_JPG_QUALITY - MIN_JPG_QUALITY);
  const bytesPerPixel = 0.18 + Math.pow(normalized, 1.6) * 0.6;
  return Math.max(4 * 1024, Math.round(pixels * bytesPerPixel));
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${Math.max(1, Math.round(kb))} KB`;
  }
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}

export function getExportFileExtension(format: ExportFormat): string {
  switch (format) {
    case "png":
      return "png";
    case "jpg":
      return "jpg";
    case "pdf":
      return "pdf";
  }
}

export function getExportMimeType(format: ExportFormat): string {
  switch (format) {
    case "png":
      return "image/png";
    case "jpg":
      return "image/jpeg";
    case "pdf":
      return "application/pdf";
  }
}

export function getExportFileName(
  options: ExportOptions,
  sliceCount = 1,
  sliceIndex?: number,
): string {
  const ext = getExportFileExtension(options.format);
  if (options.format === "pdf") {
    return "long-screenshot.pdf";
  }
  if (typeof sliceIndex === "number") {
    const padded = String(sliceIndex + 1).padStart(2, "0");
    return `long-screenshot-${padded}.${ext}`;
  }
  if (options.imageLayout === "slices" && sliceCount > 1) {
    return "long-screenshot-slices.zip";
  }
  return `long-screenshot.${ext}`;
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality?: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error(`Failed to encode ${mimeType} image.`));
          return;
        }
        resolve(blob);
      },
      mimeType,
      quality,
    );
  });
}

function renderRegionToCanvas(
  source: HTMLCanvasElement,
  sourceY: number,
  sourceHeight: number,
  fillWhiteBackground: boolean,
): HTMLCanvasElement {
  const temp = document.createElement("canvas");
  temp.width = source.width;
  temp.height = sourceHeight;
  const ctx = temp.getContext("2d");
  if (!ctx) {
    temp.width = 0;
    temp.height = 0;
    throw new Error("Could not initialize 2D canvas context for export.");
  }
  if (fillWhiteBackground) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, temp.width, temp.height);
  }
  ctx.drawImage(
    source,
    0,
    sourceY,
    source.width,
    sourceHeight,
    0,
    0,
    source.width,
    sourceHeight,
  );
  return temp;
}

function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

export async function loadCanvasFromImageUrl(
  imageUrl: string,
): Promise<HTMLCanvasElement> {
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("Could not load stitched image."));
    img.src = imageUrl;
  });

  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth || img.width;
  canvas.height = img.naturalHeight || img.height;
  const ctx = canvas.getContext("2d");
  if (!ctx || !canvas.width || !canvas.height) {
    releaseCanvas(canvas);
    throw new Error("Stitched image is empty.");
  }
  ctx.drawImage(img, 0, 0);
  return canvas;
}

/**
 * Encodes a stitched canvas locally according to ExportOptions.
 * Encodes slices and PDF pages sequentially and releases each temporary canvas
 * immediately so memory usage stays bounded.
 */
export async function exportCanvas(
  sourceCanvas: HTMLCanvasElement,
  options: ExportOptions,
): Promise<ExportBundle> {
  if (!sourceCanvas.width || !sourceCanvas.height) {
    throw new Error("No stitched screenshot is available to export.");
  }

  if (options.format === "pdf") {
    const layouts = calculatePdfPages(
      sourceCanvas.width,
      sourceCanvas.height,
      options.pdfLayout,
    );
    const pdfPages: PdfJpegPage[] = [];

    for (const layout of layouts) {
      const tempCanvas = renderRegionToCanvas(
        sourceCanvas,
        layout.sourceY,
        layout.sourceHeight,
        true,
      );
      try {
        const jpegBlob = await canvasToBlob(
          tempCanvas,
          "image/jpeg",
          PDF_JPEG_QUALITY,
        );
        const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());
        pdfPages.push({
          jpegBytes,
          pixelWidth: sourceCanvas.width,
          pixelHeight: layout.sourceHeight,
          pageWidthPt: layout.pageWidthPt,
          pageHeightPt: layout.pageHeightPt,
          drawXPt: layout.drawXPt,
          drawYPt: layout.drawYPt,
          drawWidthPt: layout.drawWidthPt,
          drawHeightPt: layout.drawHeightPt,
        });
      } finally {
        releaseCanvas(tempCanvas);
      }
    }

    const pdfBytes = buildPdfDocument(pdfPages);
    const pdfBlob = new Blob([pdfBytes], { type: "application/pdf" });
    const fileName = getExportFileName(options);
    return {
      files: [{ fileName, mimeType: "application/pdf", blob: pdfBlob }],
      downloadBlob: pdfBlob,
      downloadFileName: fileName,
      mimeType: "application/pdf",
    };
  }

  const mimeType = getExportMimeType(options.format);
  const quality =
    options.format === "jpg"
      ? clampJpgQuality(options.jpgQuality) / 100
      : undefined;
  const fillWhite = options.format === "jpg";

  if (options.imageLayout === "single") {
    let blob: Blob;
    if (fillWhite) {
      const tempCanvas = renderRegionToCanvas(
        sourceCanvas,
        0,
        sourceCanvas.height,
        true,
      );
      try {
        blob = await canvasToBlob(tempCanvas, mimeType, quality);
      } finally {
        releaseCanvas(tempCanvas);
      }
    } else {
      blob = await canvasToBlob(sourceCanvas, mimeType);
    }

    const fileName = getExportFileName(options, 1);
    return {
      files: [{ fileName, mimeType, blob }],
      downloadBlob: blob,
      downloadFileName: fileName,
      mimeType,
    };
  }

  // Sliced PNG / JPG export
  const ranges = calculateSliceRanges(
    sourceCanvas.width,
    sourceCanvas.height,
    options.sliceAspectRatio,
  );
  const files: ExportFile[] = [];

  for (const range of ranges) {
    const tempCanvas = renderRegionToCanvas(
      sourceCanvas,
      range.y,
      range.height,
      fillWhite,
    );
    try {
      const blob = await canvasToBlob(tempCanvas, mimeType, quality);
      const fileName = getExportFileName(options, ranges.length, range.index);
      files.push({ fileName, mimeType, blob });
    } finally {
      releaseCanvas(tempCanvas);
    }
  }

  if (files.length === 1) {
    const single = files[0]!;
    const singleName = getExportFileName(options, 1);
    return {
      files: [{ ...single, fileName: singleName }],
      downloadBlob: single.blob,
      downloadFileName: singleName,
      mimeType,
    };
  }

  const zipEntries = await Promise.all(
    files.map(async (file) => ({
      name: file.fileName,
      data: new Uint8Array(await file.blob.arrayBuffer()),
    })),
  );
  const zipBytes = buildZipArchive(zipEntries);
  const zipBlob = new Blob([zipBytes], { type: "application/zip" });
  const zipFileName = getExportFileName(options, files.length);

  return {
    files,
    downloadBlob: zipBlob,
    downloadFileName: zipFileName,
    mimeType: "application/zip",
  };
}
