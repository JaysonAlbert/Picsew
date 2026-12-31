import { clearPreEncodedPng, setPreEncodedPng } from "./canvas-export";
import type { FrameSource, StitchedFrame } from "./frame-source";
import { getOpenCV } from "./opencv";
import { runOpenCVPipeline, stitchStaticImageFrames } from "./picsew-engine";
import {
  ProcessingError,
  createAbortError,
  getErrorMessage,
  getFullResDecodeScale,
  isAbortError,
  throwIfAborted,
  type ProcessingFailureReason,
} from "./picsew-utils";
import {
  initWorkerOpenCV,
  runWorkerImagePipeline,
  runWorkerPipeline,
} from "./picsew-worker-client";
import type {
  ProcessImagesResult,
  StitchAlgorithm,
} from "./picsew-worker-protocol";
import {
  StitchingError,
  mapProcessingFailureReasonToCode,
  type ProcessVideoResult,
  type StitchingFailureCode,
} from "./stitching-errors";

export type { ProcessImagesResult, ProcessVideoResult, StitchingFailureCode };
export { createAbortError, isAbortError, stitchStaticImageFrames };

const waitWithSignal = (ms: number, signal?: AbortSignal): Promise<void> => {
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timeoutId);
      reject(createAbortError());
    };
    const timeoutId = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
};

/** iOS Safari has strict per-tab memory limits; large full-res frame buffers add up quickly. */
const isLikelyIOS =
  typeof navigator !== "undefined" &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

const isNoScrollingAreaCode = (code: StitchingFailureCode): boolean =>
  code === "insufficient_frames" ||
  code === "no_scrolling_motion" ||
  code === "no_usable_keyframes";

/**
 * Helper function to seek the video to a specific time and wait for
 * the 'seeked' event to ensure the frame is ready.
 */
const seekTo = (
  video: HTMLVideoElement,
  time: number,
  signal?: AbortSignal,
): Promise<void> => {
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timeoutId);
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("error", onError);
      signal?.removeEventListener("abort", onAbort);
    };

    // Set a timeout in case 'seeked' never fires
    const timeoutId = setTimeout(() => {
      cleanup();
      reject(
        new StitchingError(
          "media_decode_failed",
          `Video seek to ${time}s timed out.`,
        ),
      );
    }, 5000); // 5-second timeout per seek

    const onSeeked = () => {
      cleanup();
      resolve();
    };

    const onError = (e: Event) => {
      cleanup();
      reject(
        new StitchingError(
          "media_decode_failed",
          `Failed to seek video. Error: ${e.type}`,
        ),
      );
    };

    const onAbort = () => {
      cleanup();
      reject(createAbortError());
    };

    // Add event listeners *before* setting currentTime
    video.addEventListener("seeked", onSeeked, { once: true });
    video.addEventListener("error", onError, { once: true });
    signal?.addEventListener("abort", onAbort, { once: true });

    video.currentTime = time;
  });
};

// WebKit can fire seeked before the first frame can be painted. Clear the
// old canvas so an unsuccessful draw cannot masquerade as a stationary frame.
async function readVideoFrame(
  video: HTMLVideoElement,
  time: number,
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  signal?: AbortSignal,
): Promise<ImageData> {
  throwIfAborted(signal);
  await seekTo(video, time, signal);
  for (let attempt = 0; attempt < 4; attempt++) {
    throwIfAborted(signal);
    if (attempt) {
      await waitWithSignal(25 * attempt, signal);
      if (attempt === 2) await seekTo(video, time, signal);
    }
    throwIfAborted(signal);
    context.clearRect(0, 0, width, height);
    context.drawImage(video, 0, 0, width, height);
    const pixels = context.getImageData(0, 0, width, height);
    for (let i = 3; i < pixels.data.length; i += 4)
      if (pixels.data[i]) return pixels;
  }
  throw new StitchingError(
    "media_decode_failed",
    `Could not decode video pixels at ${time}s.`,
  );
}

export async function createBrowserVideoFrameSource(
  videoElement: HTMLVideoElement,
  addLog: (message: string) => void,
  signal?: AbortSignal,
): Promise<FrameSource> {
  throwIfAborted(signal);
  // Ensure video metadata is loaded before we do anything
  const haveMetadataState =
    typeof HTMLMediaElement !== "undefined"
      ? HTMLMediaElement.HAVE_METADATA
      : 1;
  if (
    typeof videoElement.readyState === "number" &&
    videoElement.readyState < haveMetadataState
  ) {
    addLog("Waiting for video metadata...");
    await new Promise<void>((resolve, reject) => {
      if (signal?.aborted) {
        reject(createAbortError());
        return;
      }
      const cleanup = () => {
        clearTimeout(timeout);
        videoElement.removeEventListener("loadedmetadata", onLoaded);
        videoElement.removeEventListener("error", onError);
        signal?.removeEventListener("abort", onAbort);
      };
      const timeout = setTimeout(() => {
        cleanup();
        reject(
          new StitchingError(
            "media_decode_failed",
            "Video metadata load timeout",
          ),
        );
      }, 30000); // 30 second timeout
      const onLoaded = () => {
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        reject(
          new StitchingError(
            "media_decode_failed",
            "Failed to load video metadata",
          ),
        );
      };
      const onAbort = () => {
        cleanup();
        reject(createAbortError());
      };

      videoElement.addEventListener("loadedmetadata", onLoaded, { once: true });
      videoElement.addEventListener("error", onError, { once: true });
      signal?.addEventListener("abort", onAbort, { once: true });
      // Trigger load if needed
      videoElement.load();
    });
    addLog("Metadata loaded.");
  } else {
    addLog(
      `Video already has metadata: ${videoElement.videoWidth}x${videoElement.videoHeight}`,
    );
  }

  throwIfAborted(signal);

  // Create the off-screen canvas once and resize per requested dimensions.
  let canvas: HTMLCanvasElement | null = null;
  let context: CanvasRenderingContext2D | null = null;
  const ensureContext = () => {
    if (canvas && context) return { canvas, context };
    if (typeof document === "undefined") {
      throw new StitchingError(
        "media_decode_failed",
        "Could not get 2D context",
      );
    }
    canvas = document.createElement("canvas");
    context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) {
      throw new StitchingError(
        "media_decode_failed",
        "Could not get 2D context",
      );
    }
    canvas.width = videoElement.videoWidth;
    canvas.height = videoElement.videoHeight;
    return { canvas, context };
  };
  if (typeof document !== "undefined") {
    ensureContext();
  }

  // We must mute and pause the video, as we are controlling it manually
  videoElement.muted = true;
  videoElement.pause();

  return {
    width: videoElement.videoWidth,
    height: videoElement.videoHeight,
    duration: videoElement.duration,
    async readFrameRgba(timeSeconds: number, width: number, height: number) {
      throwIfAborted(signal);
      const target = ensureContext();
      if (target.canvas.width !== width) target.canvas.width = width;
      if (target.canvas.height !== height) target.canvas.height = height;
      videoElement.muted = true;
      videoElement.pause();
      return readVideoFrame(
        videoElement,
        timeSeconds,
        target.context,
        width,
        height,
        signal,
      );
    },
  };
}

export interface ProcessFrameSourceOptions {
  algorithm?: StitchAlgorithm;
  useIosMemoryMode?: boolean;
  addLog?: (message: string) => void;
  updateProgress?: (progress: number) => void;
  signal?: AbortSignal;
}

export interface ProcessFrameSourceResult {
  status: ProcessVideoResult;
  failureReason?: ProcessingFailureReason;
  frame?: StitchedFrame;
}

export const processFrameSource = async (
  source: FrameSource,
  options: ProcessFrameSourceOptions = {},
): Promise<ProcessFrameSourceResult> => {
  const {
    algorithm = "v1",
    useIosMemoryMode = isLikelyIOS,
    addLog = () => {},
    updateProgress = () => {},
    signal,
  } = options;
  throwIfAborted(signal);
  addLog("Processing video with OpenCV.js");
  updateProgress(5);

  let failureReason: ProcessingFailureReason | undefined;
  let frame: StitchedFrame | undefined;

  try {
    const cv = await getOpenCV();
    throwIfAborted(signal);
    const status = await runOpenCVPipeline({
      cv,
      videoInfo: {
        width: source.width,
        height: source.height,
        duration: source.duration,
      },
      readFrame: (time, width, height) =>
        source.readFrameRgba(time, width, height),
      addLog,
      updateProgress,
      algorithm,
      isLikelyIOS: useIosMemoryMode,
      onFailureReason: (reason) => {
        failureReason = reason;
      },
      onStitched: (stitchedImage) => {
        frame = {
          data: new Uint8Array(stitchedImage.data),
          width: stitchedImage.cols,
          height: stitchedImage.rows,
        };
      },
      signal,
    });
    throwIfAborted(signal);
    if (status !== "success" || !frame) {
      const resolvedStatus: StitchingFailureCode =
        status === "success" ? "no_usable_keyframes" : status;
      return {
        status: resolvedStatus,
        failureReason:
          failureReason ??
          (isNoScrollingAreaCode(resolvedStatus)
            ? "no_scrolling_area"
            : "unknown"),
      };
    }
    return { status: "success", frame };
  } catch (error) {
    if (isAbortError(error) || signal?.aborted) {
      addLog("Video processing cancelled.");
      throw isAbortError(error) ? error : createAbortError();
    }
    const cv = await getOpenCV().catch(() => null);
    const errorMessage = getErrorMessage(error, cv);
    addLog(`Error processing video: ${errorMessage}`);
    console.error("Video processing error:", error);
    if (error instanceof StitchingError) {
      return {
        status: error.code,
        failureReason:
          error.code === "no_scrolling_motion"
            ? "no_scrolling_area"
            : "unknown",
      };
    }
    if (error instanceof ProcessingError) {
      return {
        status: mapProcessingFailureReasonToCode(error.reason),
        failureReason: error.reason,
      };
    }
    return {
      status: "unexpected_stitching_failure",
      failureReason: "unknown",
    };
  }
};

export const processVideo = async (
  videoElement: HTMLVideoElement,
  addLog: (message: string) => void,
  outputCanvas: HTMLCanvasElement,
  updateProgress: (progress: number) => void,
  algorithm: StitchAlgorithm = "v1",
  onFailureReason?: (reason: ProcessingFailureReason) => void,
  signal?: AbortSignal,
): Promise<ProcessVideoResult> => {
  throwIfAborted(signal);
  addLog("Processing video with OpenCV.js");
  updateProgress(5);
  clearPreEncodedPng(outputCanvas);

  let source: FrameSource | null = null;

  if (typeof Worker !== "undefined") {
    try {
      await initWorkerOpenCV();
      throwIfAborted(signal);
      source = await createBrowserVideoFrameSource(
        videoElement,
        addLog,
        signal,
      );
      throwIfAborted(signal);

      const result = await runWorkerPipeline({
        videoInfo: {
          duration: source.duration,
          width: source.width,
          height: source.height,
        },
        algorithm,
        isLikelyIOS,
        encodePngInWorker: true,
        readFrame: async (time, width, height) => {
          throwIfAborted(signal);
          const frame = await source!.readFrameRgba(time, width, height);
          throwIfAborted(signal);
          const data = frame.data;
          const buffer =
            data.byteOffset === 0 && data.byteLength === data.buffer.byteLength
              ? (data.buffer as ArrayBuffer)
              : (data.slice().buffer as ArrayBuffer);
          return {
            width: frame.width,
            height: frame.height,
            buffer,
          };
        },
        addLog,
        updateProgress,
        signal,
      });

      throwIfAborted(signal);

      if (result.status !== "success") {
        if (result.failureReason) {
          onFailureReason?.(result.failureReason);
        } else if (isNoScrollingAreaCode(result.status)) {
          onFailureReason?.("no_scrolling_area");
        } else {
          onFailureReason?.("unknown");
        }
        return result.status;
      }

      if (result.pngDataUrl) {
        setPreEncodedPng(
          outputCanvas,
          result.pngDataUrl,
          result.width && result.height
            ? { width: result.width, height: result.height }
            : undefined,
        );
        return "success";
      }

      if (result.rgbaBuffer && result.width && result.height) {
        outputCanvas.width = result.width;
        outputCanvas.height = result.height;
        const outputCtx = outputCanvas.getContext("2d");
        if (!outputCtx) {
          throw new Error("Could not get 2D context for output canvas");
        }
        const imageData = new ImageData(
          new Uint8ClampedArray(result.rgbaBuffer),
          result.width,
          result.height,
        );
        outputCtx.putImageData(imageData, 0, 0);
        return "success";
      }

      onFailureReason?.("no_scrolling_area");
      return "no_usable_keyframes";
    } catch (error) {
      if (isAbortError(error) || signal?.aborted) {
        addLog("Video processing cancelled.");
        throw isAbortError(error) ? error : createAbortError();
      }
      const errorMessage = getErrorMessage(error);
      addLog(`Error processing video: ${errorMessage}`);
      console.error("Video processing error:", error);
      if (error instanceof StitchingError) {
        onFailureReason?.(
          error.code === "no_scrolling_motion"
            ? "no_scrolling_area"
            : "unknown",
        );
        return error.code;
      }
      if (error instanceof ProcessingError) {
        onFailureReason?.(error.reason);
        return mapProcessingFailureReasonToCode(error.reason);
      }
      onFailureReason?.("unknown");
      return "unexpected_stitching_failure";
    } finally {
      source?.close?.();
    }
  }

  // Fallback for non-Worker environments (e.g. Node/Vitest unit tests).
  try {
    const cv = await getOpenCV();
    throwIfAborted(signal);
    source = await createBrowserVideoFrameSource(videoElement, addLog, signal);
    throwIfAborted(signal);
    return await runOpenCVPipeline({
      cv,
      videoInfo: {
        duration: source.duration,
        width: source.width,
        height: source.height,
      },
      readFrame: (time, width, height) =>
        source!.readFrameRgba(time, width, height),
      addLog,
      updateProgress,
      algorithm,
      isLikelyIOS,
      onFailureReason,
      onStitched: (stitchedImage) => {
        cv.imshow(outputCanvas, stitchedImage);
      },
      signal,
    });
  } catch (error) {
    if (isAbortError(error) || signal?.aborted) {
      addLog("Video processing cancelled.");
      throw isAbortError(error) ? error : createAbortError();
    }
    const cv = await getOpenCV().catch(() => null);
    const errorMessage = getErrorMessage(error, cv);
    addLog(`Error processing video: ${errorMessage}`);
    console.error("Video processing error:", error);
    if (error instanceof StitchingError) {
      onFailureReason?.(
        error.code === "no_scrolling_motion" ? "no_scrolling_area" : "unknown",
      );
      return error.code;
    }
    if (error instanceof ProcessingError) {
      onFailureReason?.(error.reason);
      return mapProcessingFailureReasonToCode(error.reason);
    }
    onFailureReason?.("unknown");
    return "unexpected_stitching_failure";
  } finally {
    source?.close?.();
  }
};

const decodeImageFileToImageData = async (file: File): Promise<ImageData> => {
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file);
    try {
      const decodeScale = getFullResDecodeScale(
        bitmap.width,
        bitmap.height,
        isLikelyIOS,
      );
      const width = Math.max(1, Math.floor(bitmap.width * decodeScale));
      const height = Math.max(1, Math.floor(bitmap.height * decodeScale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) {
        throw new Error("Could not get 2D context for image decoding.");
      }
      context.drawImage(bitmap, 0, 0, width, height);
      return context.getImageData(0, 0, width, height);
    } finally {
      bitmap.close();
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`Failed to decode ${file.name}.`));
      img.src = objectUrl;
    });
    const decodeScale = getFullResDecodeScale(
      image.naturalWidth,
      image.naturalHeight,
      isLikelyIOS,
    );
    const width = Math.max(1, Math.floor(image.naturalWidth * decodeScale));
    const height = Math.max(1, Math.floor(image.naturalHeight * decodeScale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) {
      throw new Error("Could not get 2D context for image decoding.");
    }
    context.drawImage(image, 0, 0, width, height);
    return context.getImageData(0, 0, width, height);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
};

export const processImages = async (
  files: File[],
  addLog: (message: string) => void,
  outputCanvas: HTMLCanvasElement,
  updateProgress: (progress: number) => void,
  signal?: AbortSignal,
): Promise<ProcessImagesResult> => {
  clearPreEncodedPng(outputCanvas);
  throwIfAborted(signal);
  addLog(`Processing ${files.length} static screenshot(s) with OpenCV.js`);
  updateProgress(5);

  if (files.length < 2) {
    addLog("At least 2 screenshots are required.");
    return "too_few_images";
  }

  if (typeof Worker !== "undefined") {
    try {
      await initWorkerOpenCV();
      throwIfAborted(signal);
      addLog(
        `OpenCV.js worker ready${isLikelyIOS ? " (iOS memory mode)" : ""}.`,
      );
      updateProgress(10);

      const result = await runWorkerImagePipeline({
        frameCount: files.length,
        encodePngInWorker: true,
        readImageFrame: async (index) => {
          throwIfAborted(signal);
          const imageData = await decodeImageFileToImageData(files[index]!);
          throwIfAborted(signal);
          const data = imageData.data;
          const buffer =
            data.byteOffset === 0 && data.byteLength === data.buffer.byteLength
              ? (data.buffer as ArrayBuffer)
              : (data.slice().buffer as ArrayBuffer);
          return {
            width: imageData.width,
            height: imageData.height,
            buffer,
          };
        },
        addLog,
        updateProgress,
        signal,
      });

      throwIfAborted(signal);
      if (result.status !== "success") {
        return result.status;
      }

      if (result.pngDataUrl) {
        setPreEncodedPng(
          outputCanvas,
          result.pngDataUrl,
          result.width && result.height
            ? { width: result.width, height: result.height }
            : undefined,
        );
        updateProgress(100);
        return "success";
      }

      if (result.rgbaBuffer && result.width && result.height) {
        outputCanvas.width = result.width;
        outputCanvas.height = result.height;
        const outputCtx = outputCanvas.getContext("2d");
        if (!outputCtx) {
          throw new Error("Could not get 2D context for output canvas");
        }
        const imageData = new ImageData(
          new Uint8ClampedArray(result.rgbaBuffer),
          result.width,
          result.height,
        );
        outputCtx.putImageData(imageData, 0, 0);
        updateProgress(100);
        return "success";
      }

      return "empty_output";
    } catch (error) {
      if (isAbortError(error) || signal?.aborted) {
        throw createAbortError();
      }
      const errorMessage = getErrorMessage(error);
      addLog(`Error processing screenshots: ${errorMessage}`);
      console.error("Static screenshot processing error:", error);
      return "processing_failed";
    }
  }

  // Fallback for non-Worker environments (e.g. Node/Vitest unit tests).
  let stitchedImage: any = null;
  try {
    const cv = await getOpenCV();
    throwIfAborted(signal);
    addLog(
      `OpenCV.js runtime ready${isLikelyIOS ? " (iOS memory mode)" : ""}.`,
    );
    updateProgress(10);

    const outcome = await stitchStaticImageFrames(
      cv,
      async (index) => {
        throwIfAborted(signal);
        const imageData = await decodeImageFileToImageData(files[index]!);
        throwIfAborted(signal);
        return cv.matFromImageData(imageData);
      },
      files.length,
      addLog,
      updateProgress,
      signal,
    );

    throwIfAborted(signal);
    if (outcome.status !== "success") {
      return outcome.status;
    }

    stitchedImage = outcome.stitchedImage;
    cv.imshow(outputCanvas, stitchedImage);
    updateProgress(100);
    return "success";
  } catch (error) {
    if (isAbortError(error) || signal?.aborted) {
      throw createAbortError();
    }
    const cv = await getOpenCV().catch(() => null);
    const errorMessage = getErrorMessage(error, cv);
    addLog(`Error processing screenshots: ${errorMessage}`);
    console.error("Static screenshot processing error:", error);
    return "processing_failed";
  } finally {
    if (stitchedImage) {
      try {
        stitchedImage.delete();
      } catch {
        // Ignore deletion errors
      }
    }
  }
};
