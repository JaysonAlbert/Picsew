/**
 * When decoding keyframes to ImageData, cap the long edge on iOS so each frame
 * uses less RAM. Analysis still uses native resolution via low-res Mats.
 */
export function getFullResDecodeScale(
  videoWidth: number,
  videoHeight: number,
  isLikelyIOS: boolean,
): number {
  const maxEdge = Math.max(videoWidth, videoHeight);
  if (maxEdge <= 1) return 1;
  // iOS WebKit tabs are much more memory-constrained than desktop browsers.
  const cap = isLikelyIOS ? 1536 : 8192;
  if (maxEdge <= cap) return 1;
  return cap / maxEdge;
}

export const scaleRect = (
  r: { x: number; y: number; width: number; height: number },
  scale: number,
) => ({
  x: Math.round(r.x * scale),
  y: Math.round(r.y * scale),
  width: Math.round(r.width * scale),
  height: Math.round(r.height * scale),
});

export function getErrorMessage(error: unknown, cv?: any): string {
  let errorMessage = "Unknown error";
  if (typeof error === "number" && cv) {
    try {
      const exception = cv.exceptionFromPtr(error);
      errorMessage = `OpenCV Exception: ${exception.msg}`;
    } catch {
      errorMessage = `OpenCV Exception Pointer: ${error}`;
    }
  } else if (error instanceof Error) {
    errorMessage = error.message;
  } else if ((error as any)?.message) {
    errorMessage = (error as any).message;
  } else if ((error as any)?.msg) {
    errorMessage = (error as any).msg;
  } else {
    errorMessage = String(error);
  }
  return errorMessage;
}

export type ProcessingFailureReason =
  | "no_scrolling_area"
  | "unverified_overlap"
  | "ambiguous_periodic_content"
  | "conflicting_trajectory"
  | "seam_verification_failed"
  | "output_too_large"
  | "unknown";

export class ProcessingError extends Error {
  constructor(
    public readonly reason: ProcessingFailureReason,
    message: string,
  ) {
    super(message);
    this.name = "ProcessingError";
  }
}

export function checkCanvasLimits(
  width: number,
  height: number,
  isLikelyIOS: boolean,
): boolean {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return false;
  }
  const maxEdge = 32_767;
  const maxArea = isLikelyIOS ? 16_000_000 : 250_000_000;
  return width <= maxEdge && height <= maxEdge && width * height <= maxArea;
}

export const createAbortError = (message = "Processing cancelled"): Error => {
  if (typeof DOMException !== "undefined") {
    return new DOMException(message, "AbortError");
  }
  const error = new Error(message);
  error.name = "AbortError";
  return error;
};

export const isAbortError = (error: unknown): boolean =>
  error instanceof Error && error.name === "AbortError";

export const throwIfAborted = (signal?: AbortSignal): void => {
  if (signal?.aborted) {
    throw createAbortError();
  }
};
