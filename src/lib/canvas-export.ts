export interface CanvasDimensions {
  width: number;
  height: number;
}

interface PreEncodedPngEntry {
  dataUrl: string;
  dimensions?: CanvasDimensions;
}

const preEncodedPngByCanvas = new WeakMap<
  HTMLCanvasElement,
  PreEncodedPngEntry
>();

export function setPreEncodedPng(
  canvas: HTMLCanvasElement,
  pngDataUrl: string,
  dimensions?: CanvasDimensions,
): void {
  preEncodedPngByCanvas.set(canvas, { dataUrl: pngDataUrl, dimensions });
}

export function clearPreEncodedPng(canvas: HTMLCanvasElement): void {
  preEncodedPngByCanvas.delete(canvas);
}

function consumePreEncodedEntry(
  canvas: HTMLCanvasElement,
): PreEncodedPngEntry | undefined {
  const existing = preEncodedPngByCanvas.get(canvas);
  if (existing !== undefined) {
    preEncodedPngByCanvas.delete(canvas);
  }
  return existing;
}

export function consumePreEncodedPng(
  canvas: HTMLCanvasElement,
): string | undefined {
  return consumePreEncodedEntry(canvas)?.dataUrl;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Failed to encode PNG blob to data URL."));
      }
    };
    reader.onerror = () => {
      reject(reader.error ?? new Error("Failed to read PNG blob."));
    };
    reader.readAsDataURL(blob);
  });
}

/**
 * Returns a worker-encoded PNG data URL if available for `canvas`, otherwise
 * encodes the canvas asynchronously via `canvas.toBlob` (avoiding synchronous
 * `canvas.toDataURL("image/png")` main-thread stalls).
 */
export async function encodeOutputCanvasToPng(
  canvas: HTMLCanvasElement,
): Promise<string | null> {
  const preEncoded = consumePreEncodedPng(canvas);
  if (preEncoded && preEncoded !== "data:,") {
    return preEncoded;
  }

  if (!canvas.width || !canvas.height) {
    return null;
  }

  if (typeof canvas.toBlob === "function") {
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((result) => resolve(result), "image/png");
    });
    if (!blob) {
      return null;
    }
    const dataUrl = await blobToDataUrl(blob);
    return dataUrl === "data:," ? null : dataUrl;
  }

  const fallback = canvas.toDataURL("image/png");
  return fallback === "data:," ? null : fallback;
}

/**
 * Returns a worker-encoded PNG data URL if available for `canvas`, otherwise
 * exports via async `canvas.toBlob` + `URL.createObjectURL` (avoiding extra
 * base64 JS heap overhead and synchronous `canvas.toDataURL` stalls).
 */
export async function exportOutputCanvasToImageUrl(
  canvas: HTMLCanvasElement,
): Promise<{
  url: string;
  objectUrl: string | null;
  dimensions: CanvasDimensions | null;
} | null> {
  const preEncoded = consumePreEncodedEntry(canvas);
  if (preEncoded && preEncoded.dataUrl && preEncoded.dataUrl !== "data:,") {
    const dimensions =
      preEncoded.dimensions &&
      preEncoded.dimensions.width > 0 &&
      preEncoded.dimensions.height > 0
        ? preEncoded.dimensions
        : canvas.width > 0 && canvas.height > 0
          ? { width: canvas.width, height: canvas.height }
          : null;
    return { url: preEncoded.dataUrl, objectUrl: null, dimensions };
  }

  if (!canvas.width || !canvas.height) {
    return null;
  }

  const dimensions: CanvasDimensions = {
    width: canvas.width,
    height: canvas.height,
  };

  if (typeof canvas.toBlob === "function") {
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/png"),
    );
    if (!blob) {
      return null;
    }
    const objectUrl = URL.createObjectURL(blob);
    return { url: objectUrl, objectUrl, dimensions };
  }

  const dataUrl = canvas.toDataURL("image/png");
  if (!dataUrl || dataUrl === "data:,") {
    return null;
  }
  return { url: dataUrl, objectUrl: null, dimensions };
}
