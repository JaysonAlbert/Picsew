import {
  SUMMARY_COLS,
  summarize,
  trajectory,
  type ColumnSpan,
  type Position,
  type Sample,
} from "./scroll-trajectory";
import { getOpenCV } from "./opencv";
import {
  findFloatingOverlays,
  cleanTemplateColumn,
  intersect,
  subtract,
  type Rect,
} from "./floating-overlays";
import {
  ProcessingError,
  checkCanvasLimits,
  getErrorMessage,
  getFullResDecodeScale,
  scaleRect,
  type ProcessingFailureReason,
} from "./picsew-utils";
import {
  StitchingError,
  mapProcessingFailureReasonToCode,
  type ProcessVideoResult,
  type StitchingFailureCode,
} from "./stitching-errors";
import type { FrameSource, StitchedFrame } from "./frame-source";

export type { ProcessVideoResult, StitchingFailureCode };

const FRAME_RATE = 6; // frames per second
/** Avoid thousands of video seeks on long recordings (file size does not imply short duration). */
const MAX_EXTRACT_FRAMES = 480;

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

const throwIfAborted = (signal?: AbortSignal): void => {
  if (signal?.aborted) {
    throw createAbortError();
  }
};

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

const clampRectToFrame = (
  rect: { x: number; y: number; width: number; height: number },
  frameWidth: number,
  frameHeight: number,
) => {
  const safeX = Math.max(
    0,
    Math.min(Math.round(rect.x), Math.max(0, frameWidth - 1)),
  );
  const safeY = Math.max(
    0,
    Math.min(Math.round(rect.y), Math.max(0, frameHeight - 1)),
  );
  const safeWidth = Math.max(
    1,
    Math.min(Math.round(rect.width), Math.max(1, frameWidth - safeX)),
  );
  const safeHeight = Math.max(
    1,
    Math.min(Math.round(rect.height), Math.max(1, frameHeight - safeY)),
  );

  return { x: safeX, y: safeY, width: safeWidth, height: safeHeight };
};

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
) {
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

const extractFrames = async (
  source: FrameSource,
  addLog: (message: string) => void,
  updateProgress: (progress: number) => void,
  signal?: AbortSignal,
): Promise<{ lowResGray: any[] }> => {
  throwIfAborted(signal);
  addLog("Extracting frames using seek method...");
  const cv = await getOpenCV();
  throwIfAborted(signal);
  const lowResGrayFrames: any[] = [];

  try {
    const frameInterval = 1 / FRAME_RATE; // Time in seconds
    const targetFrameCount = Math.min(
      Math.floor(source.duration * FRAME_RATE),
      MAX_EXTRACT_FRAMES,
    );
    addLog(`Targeting ${targetFrameCount} frames...`);

    for (let i = 0; i < targetFrameCount; i++) {
      throwIfAborted(signal);
      const currentTime = i * frameInterval;

      const imageData = await source.readFrameRgba(
        currentTime,
        source.width,
        source.height,
      );
      throwIfAborted(signal);

      // Do not retain full-res ImageData for every frame — only low-res Mats are kept
      // until keyframes are chosen; full-res keyframes are extracted in a second pass.

      // --- OpenCV processing ---
      // Convert to Mat ONLY for processing, then delete immediately
      const fullResFrame = cv.matFromImageData(imageData);
      const lowResFrame = new cv.Mat();
      const grayFrame = new cv.Mat();
      try {
        // Create low-resolution grayscale image
        const scaleFactor = 0.5;
        cv.resize(
          fullResFrame,
          lowResFrame,
          new cv.Size(0, 0),
          scaleFactor,
          scaleFactor,
          cv.INTER_AREA,
        );

        cv.cvtColor(lowResFrame, grayFrame, cv.COLOR_RGBA2GRAY);
        lowResGrayFrames.push(grayFrame);
      } catch (matError) {
        grayFrame.delete();
        throw matError;
      } finally {
        // CLEANUP: Delete the full resolution Mat immediately to free WASM memory
        fullResFrame.delete();
        lowResFrame.delete();
      }
      // --- End of OpenCV processing ---

      // Update progress
      const progress = ((i + 1) / targetFrameCount) * 100;
      updateProgress(Math.min(progress, 100));
    }

    addLog(`Successfully extracted ${lowResGrayFrames.length} low-res frames.`);
    return { lowResGray: lowResGrayFrames };
  } catch (error: any) {
    lowResGrayFrames.splice(0).forEach((frame) => {
      try {
        frame?.delete();
      } catch {
        // Ignore deletion errors
      }
    });
    if (isAbortError(error) || signal?.aborted) {
      throw isAbortError(error) ? error : createAbortError();
    }
    const errorMessage = getErrorMessage(error, cv);
    addLog(`Frame extraction failed: ${errorMessage}`);
    console.error("Frame extraction error:", error);
    if (error instanceof StitchingError) {
      throw error;
    }
    throw new StitchingError("media_decode_failed", errorMessage);
  }
};

type Cv = Awaited<ReturnType<typeof getOpenCV>>;
type Mat = InstanceType<Cv["Mat"]>;

function addMotion(cv: Cv, accumulator: Mat, a: Mat, b: Mat) {
  const diff = new cv.Mat();
  const votes = new cv.Mat();
  try {
    cv.absdiff(a, b, diff);
    cv.threshold(diff, diff, 30, 255, cv.THRESH_BINARY);
    diff.convertTo(votes, cv.CV_32F);
    cv.add(accumulator, votes, accumulator);
  } finally {
    diff.delete();
    votes.delete();
  }
}

const findRefinedScrollingWindow = async (
  lowResGrayFrames: any[],
  addLog: (message: string) => void,
  signal?: AbortSignal,
) => {
  throwIfAborted(signal);
  addLog("Finding refined scrolling window...");
  const cv = await getOpenCV();
  throwIfAborted(signal);

  // 检查输入帧是否有效
  if (lowResGrayFrames.length === 0 || !lowResGrayFrames[0]) {
    addLog("Error: No valid frames to process");
    return null;
  }

  const motionAccumulator = cv.Mat.zeros(
    lowResGrayFrames[0].rows,
    lowResGrayFrames[0].cols,
    cv.CV_32F,
  );
  try {
    for (let i = 1; i < lowResGrayFrames.length; i++) {
      throwIfAborted(signal);
      addMotion(
        cv,
        motionAccumulator,
        lowResGrayFrames[i - 1],
        lowResGrayFrames[i],
      );
    }
    throwIfAborted(signal);
  } catch (error) {
    motionAccumulator.delete();
    throw error;
  }
  return motionWindow(cv, motionAccumulator, addLog);
};
function motionWindow(
  cv: Cv,
  motionAccumulator: Mat,
  addLog: (s: string) => void,
) {
  cv.normalize(motionAccumulator, motionAccumulator, 0, 255, cv.NORM_MINMAX);
  const motionMask = new cv.Mat();
  cv.threshold(motionAccumulator, motionMask, 50, 255, cv.THRESH_BINARY);
  motionAccumulator.delete();
  motionMask.convertTo(motionMask, cv.CV_8U);

  const contours = new cv.MatVector();
  const hierarchy = new cv.Mat();
  cv.findContours(
    motionMask,
    contours,
    hierarchy,
    cv.RETR_EXTERNAL,
    cv.CHAIN_APPROX_SIMPLE,
  );
  hierarchy.delete();

  let boundingRect: Rect | undefined;
  let maxArea = -1;
  for (let i = 0; i < contours.size(); i++) {
    const contour = contours.get(i);
    const area = cv.contourArea(contour);
    if (area > maxArea) {
      maxArea = area;
      boundingRect = cv.boundingRect(contour);
    }
    contour.delete();
  }
  if (!boundingRect) {
    addLog("No consistent motion detected.");
    contours.delete();
    motionMask.delete();
    return null;
  }
  const frameWidth = motionMask.cols;

  // Paragraph gaps can split a scrolling page into separate contours.
  // Extend a short contour only across nearby rows with widespread motion.
  if (boundingRect.height < motionMask.rows / 2) {
    const mask = motionMask.data;
    const maxGap = Math.ceil(motionMask.rows * 0.015);
    const extend = (start: number, direction: number) => {
      let edge = start;
      for (
        let row = start + direction;
        row >= 0 && row < motionMask.rows && Math.abs(row - edge) <= maxGap;
        row += direction
      ) {
        let moving = 0;
        for (let col = 0; col < frameWidth; col++)
          if (mask[row * frameWidth + col]) moving++;
        if (moving > frameWidth * 0.15) edge = row;
      }
      return edge;
    };
    const top = extend(boundingRect.y, -1);
    const bottom = extend(boundingRect.y + boundingRect.height - 1, 1);
    boundingRect.y = top;
    boundingRect.height = bottom - top + 1;
  }

  // 由于是低分辨率，需要将坐标和尺寸缩放到全分辨率
  const scaleFactor = 2; // 因为下采样比例是0.5
  const originalFullWidthWindow = {
    x: 0,
    y: boundingRect.y * scaleFactor,
    width: frameWidth * scaleFactor,
    height: boundingRect.height * scaleFactor,
  };

  const outsideMask = cv.Mat.ones(motionMask.rows, motionMask.cols, cv.CV_8U);
  outsideMask.setTo(new cv.Scalar(255));
  const roi = new cv.Rect(0, boundingRect.y, frameWidth, boundingRect.height);
  const outsideMaskRoi = outsideMask.roi(roi);
  outsideMaskRoi.setTo(new cv.Scalar(0));
  outsideMaskRoi.delete();

  const insetPixels = Math.floor(boundingRect.height * 0.1);
  const refinedWindow = {
    x: 0,
    y: (boundingRect.y + insetPixels) * scaleFactor,
    width: frameWidth * scaleFactor,
    height: (boundingRect.height - insetPixels * 2) * scaleFactor,
  };

  // Compute active horizontal motion bins to exclude static desktop sidebars
  // from V2 trajectory voting and seam matching while keeping full-width output.
  const maskData = motionMask.data;
  const rowStart = boundingRect.y + insetPixels;
  const rowEnd = boundingRect.y + boundingRect.height - insetPixels;
  const bins = new Float32Array(SUMMARY_COLS);
  let maxFrac = 0;
  for (let b = 0; b < SUMMARY_COLS; b++) {
    const xStart = Math.floor((b * frameWidth) / SUMMARY_COLS);
    const xEnd = Math.max(
      xStart + 1,
      Math.floor(((b + 1) * frameWidth) / SUMMARY_COLS),
    );
    let moving = 0;
    let total = 0;
    for (let row = rowStart; row < rowEnd; row++) {
      const rowOffset = row * frameWidth;
      for (let col = xStart; col < xEnd; col++) {
        if (maskData[rowOffset + col]) moving++;
        total++;
      }
    }
    const frac = total > 0 ? moving / total : 0;
    bins[b] = frac;
    if (frac > maxFrac) maxFrac = frac;
  }
  const activeThreshold = Math.max(0.15, maxFrac * 0.35);
  let bestStart = 0;
  let bestEnd = -1;
  let curStart = -1;
  let curEnd = -1;
  let gap = 0;
  for (let b = 0; b < SUMMARY_COLS; b++) {
    if (bins[b]! >= activeThreshold) {
      if (curStart === -1) curStart = b;
      curEnd = b;
      gap = 0;
      if (curEnd - curStart > bestEnd - bestStart) {
        bestStart = curStart;
        bestEnd = curEnd;
      }
    } else if (curStart !== -1) {
      gap++;
      if (gap > 2) {
        curStart = -1;
        curEnd = -1;
        gap = 0;
      }
    }
  }
  const runWidth = bestEnd >= bestStart ? bestEnd - bestStart + 1 : 0;
  let activeCols: ColumnSpan = {
    start: Math.round(SUMMARY_COLS * 0.08),
    width: SUMMARY_COLS - Math.round(SUMMARY_COLS * 0.08) * 2,
  };
  let activeHorizontalRange: { x: number; width: number } | null = null;
  if (runWidth >= 12) {
    const colInset = Math.max(2, Math.round(runWidth * 0.08));
    activeCols = {
      start: bestStart + colInset,
      width: Math.max(4, runWidth - colInset * 2),
    };
    if (runWidth < SUMMARY_COLS * 0.85) {
      const fullLeft = Math.floor(
        (bestStart * frameWidth * scaleFactor) / SUMMARY_COLS,
      );
      const fullRight = Math.ceil(
        ((bestEnd + 1) * frameWidth * scaleFactor) / SUMMARY_COLS,
      );
      activeHorizontalRange = {
        x: fullLeft,
        width: Math.max(1, fullRight - fullLeft),
      };
    }
  }

  addLog(
    `Detected refined window: { x: ${refinedWindow.x}, y: ${refinedWindow.y}, width: ${refinedWindow.width}, height: ${refinedWindow.height} }`,
  );

  contours.delete();
  motionMask.delete();

  return {
    refinedWindow,
    originalFullWidthWindow,
    outsideMask,
    activeCols,
    activeHorizontalRange,
  };
}

// Match a strip against the same columns in the next frame. All coordinates
// are in the supplied frames' resolution, including the returned displacement.
function matchStrip(
  cv: Awaited<ReturnType<typeof getOpenCV>>,
  previous: any,
  current: any,
  window: Rect,
  strip: Rect,
) {
  const template = previous.roi(
    new cv.Rect(strip.x, strip.y, strip.width, strip.height),
  );
  const search = current.roi(
    new cv.Rect(strip.x, window.y, strip.width, window.height),
  );
  const result = new cv.Mat();
  try {
    cv.matchTemplate(search, template, result, cv.TM_CCOEFF_NORMED);
    const match = (cv.minMaxLoc as any)(result);
    // A constant template can score 1 at every position.
    const flat = match.minVal === match.maxVal;
    return {
      score: flat ? 0 : match.maxVal,
      offset: flat ? 0 : strip.y - window.y - match.maxLoc.y,
      horizontal: match.maxLoc.x,
    };
  } finally {
    template.delete();
    search.delete();
    result.delete();
  }
}

const selectKeyframes = async (
  lowResGrayFrames: any[],
  refinedWindow: any,
  addLog: (message: string) => void,
  signal?: AbortSignal,
): Promise<number[]> => {
  throwIfAborted(signal);
  addLog("Selecting keyframes...");
  const cv = await getOpenCV();
  throwIfAborted(signal);

  // 检查输入帧是否有效
  if (lowResGrayFrames.length === 0) {
    addLog("Error: No frames to process");
    return [0];
  }

  // 将全分辨率窗口坐标转换为低分辨率坐标
  const scaleFactor = 0.5; // 因为下采样比例是0.5
  const x = refinedWindow.x * scaleFactor;
  const y = refinedWindow.y * scaleFactor;
  const width = refinedWindow.width * scaleFactor;
  const height = refinedWindow.height * scaleFactor;

  const candidateKeyframeIndices = [0];
  const positions = [0];
  const end = lowResGrayFrames.length - 1;
  // The full-resolution bottom-third template needs at least a third of
  // the window to overlap. Leave a small margin for half-resolution rounding.
  const maxStep = height * 0.65;
  for (let i = 1; i <= end; i++) {
    throwIfAborted(signal);
    const measure = (stripHeight: number, top: number) =>
      matchStrip(
        cv,
        lowResGrayFrames[i - 1],
        lowResGrayFrames[i],
        { x, y, width, height },
        { x, y: y + top, width, height: stripHeight },
      );
    const middle = Math.max(1, Math.floor(height / 4));
    let match = measure(
      middle,
      Math.floor(height / 2) - Math.floor(middle / 2),
    );
    // A fast flick can move the center strip entirely out of view.
    if (match.score <= 0.7) {
      const bottom = Math.max(1, Math.floor(height / 5));
      const retry = measure(bottom, height - bottom);
      if (retry.score >= 0.85) match = retry;
    }
    const previous = positions[i - 1]!;
    const last = candidateKeyframeIndices.at(-1)!;
    const distance = previous - positions[last]!;
    const step = match.score > 0.7 ? match.offset : 0;
    positions.push(previous + step);
    // Preserve a clean endpoint before an unrelated screen appears.
    if (distance > 0 && (distance + step > maxStep || match.score <= 0.7))
      candidateKeyframeIndices.push(i - 1);
    if (
      positions[i]! - positions[candidateKeyframeIndices.at(-1)!]! >
      height / 2
    )
      candidateKeyframeIndices.push(i);
  }

  // A short rubber-band bounce at the bottom can put the last sample
  // behind the last selected frame. Prefer the settled footer.
  if (candidateKeyframeIndices.at(-1) !== end) {
    if (
      candidateKeyframeIndices.length > 1 &&
      positions[end]! <= positions[candidateKeyframeIndices.at(-1)!]! &&
      positions[end]! - positions[candidateKeyframeIndices.at(-2)!]! <= maxStep
    )
      candidateKeyframeIndices.pop();
    candidateKeyframeIndices.push(end);
  }

  addLog(`Selected ${candidateKeyframeIndices.length} candidate keyframes.`);
  return candidateKeyframeIndices;
};

const filterKeyframes = async (
  candidateKeyframeIndices: number[],
  lowResGrayFrames: any[],
  originalFullWidthWindow: any,
  outsideMask: any,
  addLog: (message: string) => void,
  signal?: AbortSignal,
): Promise<number[]> => {
  throwIfAborted(signal);
  addLog("Filtering keyframes...");
  const cv = await getOpenCV();
  throwIfAborted(signal);

  if (candidateKeyframeIndices.length === 0) {
    return [];
  }

  const firstIndex = candidateKeyframeIndices[0];
  if (firstIndex === undefined) {
    return [];
  }

  // 检查 outsideMask 是否有效
  if (!outsideMask || outsideMask.rows === 0 || outsideMask.cols === 0) {
    addLog("Warning: outsideMask is invalid, skipping filtering");
    return candidateKeyframeIndices;
  }

  const cleanKeyframeIndices: number[] = [firstIndex];

  for (let i = 1; i < candidateKeyframeIndices.length; i++) {
    throwIfAborted(signal);
    const prevIndex = candidateKeyframeIndices[i - 1];
    const currIndex = candidateKeyframeIndices[i];

    if (prevIndex === undefined || currIndex === undefined) {
      continue;
    }

    const gray1 = lowResGrayFrames[prevIndex];
    const gray2 = lowResGrayFrames[currIndex];

    // 检查帧是否有效
    if (!gray1 || !gray2) {
      addLog("Warning: Invalid frame detected, skipping comparison");
      continue;
    }

    const diff = new cv.Mat();
    cv.absdiff(gray1, gray2, diff);

    const thresh = new cv.Mat();
    cv.threshold(diff, thresh, 30, 255, cv.THRESH_BINARY);

    const changesOutside = new cv.Mat();

    try {
      // 检查掩码和阈值图像的尺寸是否匹配
      if (
        thresh.rows === outsideMask.rows &&
        thresh.cols === outsideMask.cols
      ) {
        cv.bitwise_and(thresh, thresh, changesOutside, outsideMask);
      } else {
        addLog(
          "Warning: Mask and threshold image size mismatch, skipping bitwise operation",
        );
        // 如果尺寸不匹配，直接跳过这个关键帧
        diff.delete();
        thresh.delete();
        changesOutside.delete();
        continue;
      }
    } catch (e: any) {
      addLog(`Error in cv.bitwise_and: ${e.message}`);
      diff.delete();
      thresh.delete();
      changesOutside.delete();
      continue; // 继续处理下一个关键帧而不是停止执行
    }

    const totalOutsidePixels = cv.countNonZero(outsideMask);
    const changedOutsidePixels = cv.countNonZero(changesOutside);
    const changePercentage =
      totalOutsidePixels > 0
        ? (changedOutsidePixels / totalOutsidePixels) * 100
        : 0;

    diff.delete();
    thresh.delete();
    changesOutside.delete();

    if (changePercentage < 1) {
      cleanKeyframeIndices.push(currIndex);
    }
  }

  addLog(
    `Selected ${cleanKeyframeIndices.length} final keyframes after filtering.`,
  );
  return cleanKeyframeIndices;
};

const stitchKeyframes = async (
  source: FrameSource,
  keyframeIndices: number[],
  refinedWindow: any,
  lowResGray: any[],
  candidateKeyframeIndices: number[],
  addLog: (message: string) => void,
  updateProgress: (progress: number) => void,
  useIosMemoryMode: boolean,
  plan?: Position[],
  activeHorizontalRange?: { x: number; width: number } | null,
  signal?: AbortSignal,
): Promise<any> => {
  throwIfAborted(signal);
  addLog("Extracting full-resolution keyframes only...");
  const cv = await getOpenCV();
  throwIfAborted(signal);
  const orderedKeyframeIndices = [...new Set(keyframeIndices)].sort(
    (a, b) => a - b,
  );

  if (orderedKeyframeIndices.length === 0) {
    addLog("Error: No keyframes to stitch");
    return null;
  }

  const vw = source.width;
  const vh = source.height;
  const decodeScale = getFullResDecodeScale(vw, vh, useIosMemoryMode);
  const frameTargetWidth = Math.max(1, Math.floor(vw * decodeScale));
  const frameTargetHeight = Math.max(1, Math.floor(vh * decodeScale));

  if (decodeScale < 1) {
    addLog(
      `Decoding keyframes at ${frameTargetWidth}x${frameTargetHeight} (scale ${decodeScale.toFixed(3)}) to reduce memory.`,
    );
  }

  const refinedWindowForStitch = clampRectToFrame(
    decodeScale === 1 ? refinedWindow : scaleRect(refinedWindow, decodeScale),
    frameTargetWidth,
    frameTargetHeight,
  );
  const { x, y, width, height } = refinedWindowForStitch;
  // Glass UI can change outside the body while the document scrolls normally.
  // Restore filtered candidates only to bridge a failed/inconsistent match, when
  // every link has independent, confident document overlap.
  const bridgeDisplacement = (indices: number[], occlusions: Rect[]) => {
    const lowWindow = clampRectToFrame(
      scaleRect(refinedWindow, 0.5),
      lowResGray[0].cols,
      lowResGray[0].rows,
    );
    const templateHeight = Math.floor(lowWindow.height / 3);
    if (!templateHeight) return null;
    const templateRect = cleanTemplateColumn(
      {
        ...lowWindow,
        y: lowWindow.y + lowWindow.height - templateHeight,
        height: templateHeight,
      },
      occlusions.map((rect) => scaleRect(rect, 1 / (decodeScale * 2))),
    );
    if (!templateRect) return null;
    let totalOffset = 0;
    for (let i = 1; i < indices.length; i++) {
      const { score, offset } = matchStrip(
        cv,
        lowResGray[indices[i - 1]!],
        lowResGray[indices[i]!],
        lowWindow,
        templateRect,
      );
      if (score < 0.85 || offset <= 0) return null;
      totalOffset += offset;
    }
    return totalOffset;
  };

  // A filtered suffix has no retained endpoint to trigger the gap check.
  // Require the entire chain to match across the full body before including
  // those frames in overlay detection or choosing the output footer.
  const lastRetained = orderedKeyframeIndices.at(-1)!;
  const tail = candidateKeyframeIndices.filter((index) => index > lastRetained);
  if (tail.length && bridgeDisplacement([lastRetained, ...tail], []) !== null) {
    orderedKeyframeIndices.push(...tail);
    addLog(
      `Restored ${tail.length} trailing keyframe(s) with continuous scrolling overlap.`,
    );
  }

  const overlays = findFloatingOverlays(
    plan
      ? lowResGray
      : lowResGray.slice(
          orderedKeyframeIndices[0],
          orderedKeyframeIndices[orderedKeyframeIndices.length - 1]! + 1,
        ),
    scaleRect(refinedWindow, 0.5),
  ).map((rect) =>
    clampRectToFrame(
      scaleRect(rect, decodeScale * 2),
      frameTargetWidth,
      frameTargetHeight,
    ),
  );
  addLog(
    `Detected ${overlays.length} stationary floating control region(s): ${JSON.stringify(overlays)}`,
  );

  const frameInterval = 1 / FRAME_RATE;
  const totalPasses = plan ? 1 : 2;
  const updateDecodeProgress = (
    passIndex: number,
    itemIndex: number,
    total: number,
  ) => {
    const safeTotal = Math.max(1, total);
    const completed = passIndex + itemIndex / safeTotal;
    updateProgress(Math.min((completed / totalPasses) * 100, 100));
  };

  const decodeMatAtIndex = async (frameIndex: number) => {
    throwIfAborted(signal);
    const frame = await source.readFrameRgba(
      plan?.[frameIndex]?.time ?? frameIndex * frameInterval,
      frameTargetWidth,
      frameTargetHeight,
    );
    throwIfAborted(signal);
    return cv.matFromImageData(frame);
  };

  addLog(
    `Streaming ${orderedKeyframeIndices.length} full-res keyframe(s) to reduce memory.`,
  );
  addLog("Stitching keyframes...");

  let stitchedImage: any = null;
  let recoveryFrame: any = null;
  let pending: Rect[] = [];
  let recoveredPixels = 0;
  const trackCopiedOverlays = (source: Rect, bodyStart: number) => {
    for (const overlay of overlays) {
      const copied = intersect(source, overlay);
      if (copied) pending.push({ ...copied, y: bodyStart + copied.y - y });
    }
  };
  const recoverFrom = (frame: any, bodyStart: number) => {
    if (!pending.length) return;
    const coverage = { x, y: bodyStart, width, height };
    const occlusions = overlays.map((rect) => ({
      ...rect,
      y: bodyStart + rect.y - y,
    }));
    const remaining: Rect[] = [];
    for (const target of pending) {
      const covered = intersect(target, coverage);
      let clean = covered ? [covered] : [];
      for (const occlusion of occlusions)
        clean = clean.flatMap((rect) => subtract(rect, occlusion));
      let unrecovered = [target];
      for (const rect of clean) {
        // Glass shading is tied to viewport rows. Copy a whole clean source band
        // to avoid an isolated bright rectangle against the old shaded row.
        const band = { ...rect, x, width };
        const copyRect = occlusions.some((occlusion) =>
          intersect(band, occlusion),
        )
          ? rect
          : band;
        const source = frame.roi(
          new cv.Rect(
            copyRect.x,
            copyRect.y - bodyStart + y,
            copyRect.width,
            copyRect.height,
          ),
        );
        const destination = stitchedImage.roi(
          new cv.Rect(copyRect.x, copyRect.y, copyRect.width, copyRect.height),
        );
        try {
          source.copyTo(destination);
        } finally {
          source.delete();
          destination.delete();
        }
        recoveredPixels += rect.width * rect.height;
        unrecovered = unrecovered.flatMap((piece) => subtract(piece, rect));
      }
      remaining.push(...unrecovered);
    }
    pending = remaining;
  };
  try {
    const firstIndex = orderedKeyframeIndices[0];
    if (firstIndex === undefined) {
      addLog("Error: Invalid first keyframe index");
      return null;
    }

    recoveryFrame = await decodeMatAtIndex(firstIndex);
    const frameWidth = recoveryFrame.cols;
    const frameHeight = recoveryFrame.rows;
    const frameType = recoveryFrame.type();
    const footerHeight = frameHeight - (y + height);
    const tolerance = (delta: number) => Math.max(3, delta * 0.01);
    const seamBaseX =
      plan && activeHorizontalRange
        ? Math.max(
            x,
            Math.min(
              x + width - 1,
              Math.round(activeHorizontalRange.x * decodeScale),
            ),
          )
        : x;
    const seamBaseWidth =
      plan && activeHorizontalRange
        ? Math.max(
            1,
            Math.min(
              x + width - seamBaseX,
              Math.round(activeHorizontalRange.width * decodeScale),
            ),
          )
        : width;
    const measureSeam = (
      previousFrame: Mat,
      currentFrame: Mat,
      expected?: number,
    ) => {
      const align = (templateHeight: number) => {
        const original = {
          x: seamBaseX,
          y: y + height - templateHeight,
          width: seamBaseWidth,
          height: templateHeight,
        };
        const clear = cleanTemplateColumn(original, overlays);
        const strip = clear ?? original;
        let search = refinedWindowForStitch;
        if (expected !== undefined) {
          // Only these original-resolution candidates can satisfy the trajectory.
          const pad = tolerance(expected);
          const top = Math.max(y, Math.floor(strip.y - expected - pad));
          const bottom = Math.min(
            y + height,
            Math.ceil(strip.y - expected + pad) + strip.height,
          );
          if (bottom - top <= strip.height)
            return { score: 0, offset: 0, horizontal: 0, clearTemplate: clear };
          search = { ...search, y: top, height: bottom - top };
        }
        return {
          ...matchStrip(cv, previousFrame, currentFrame, search, strip),
          clearTemplate: clear,
        };
      };
      let primaryHeight = Math.max(1, Math.floor(height / 3));
      if (expected !== undefined) {
        const pad = tolerance(expected);
        const maxPrimary = Math.max(
          Math.floor(height / 6),
          Math.floor(height - expected - pad - 2),
        );
        primaryHeight = Math.max(1, Math.min(primaryHeight, maxPrimary));
      }
      let alignment = align(primaryHeight);
      if (alignment.score < 0.7) {
        const retry = align(Math.max(1, Math.floor(height / 5)));
        if (retry.score >= 0.85) alignment = retry;
      }
      const {
        score,
        clearTemplate,
        offset: vOffset,
        horizontal: hOffset,
      } = alignment;
      return {
        score,
        vOffset,
        hOffset,
        recoverySafe:
          clearTemplate !== null &&
          score >= 0.7 &&
          hOffset === 0 &&
          vOffset >= 0 &&
          vOffset <= height,
      };
    };

    let totalHeight = frameHeight;
    const offsets: ReturnType<typeof measureSeam>[] = [];
    const predictions: number[] = [];
    if (plan) {
      // Reserve an upper bound. A verified offset can never exceed this budget.
      for (let i = 1; i < plan.length; i++) {
        const delta = (plan[i]!.y - plan[i - 1]!.y) * decodeScale;
        predictions.push(delta);
        totalHeight += Math.ceil(delta + tolerance(delta));
      }
    } else {
      // V1 needs a separate pass to discover offsets and restore filtered frames.
      for (let i = 1; i < orderedKeyframeIndices.length; i++) {
        throwIfAborted(signal);
        const frameIndex = orderedKeyframeIndices[i]!;
        const previousIndex = orderedKeyframeIndices[i - 1]!;
        let currentFrame: Mat | null = await decodeMatAtIndex(frameIndex);
        try {
          const offset = measureSeam(recoveryFrame, currentFrame);
          const { score, vOffset } = offset;
          // Translucent bars can trigger filtering even without a floating control.
          if (frameIndex > previousIndex + 1) {
            const bridge = candidateKeyframeIndices.filter(
              (index) => index > previousIndex && index < frameIndex,
            );
            const bridgeOffset = bridge.length
              ? bridgeDisplacement(
                  [previousIndex, ...bridge, frameIndex],
                  overlays,
                )
              : null;
            if (
              bridgeOffset !== null &&
              (score < 0.7 ||
                Math.abs(bridgeOffset * decodeScale * 2 - vOffset) >
                  Math.max(3, height * 0.01))
            ) {
              orderedKeyframeIndices.splice(i, 0, ...bridge);
              addLog(
                `Restored ${bridge.length} filtered keyframe(s) to bridge confident scrolling overlap.`,
              );
              i--;
              continue;
            }
          }

          offsets.push(offset);
          totalHeight += Math.max(0, vOffset);
          recoveryFrame.delete();
          recoveryFrame = currentFrame;
          currentFrame = null;
          updateDecodeProgress(0, i, orderedKeyframeIndices.length - 1);
        } finally {
          currentFrame?.delete();
        }
      }
      recoveryFrame.delete();
      recoveryFrame = null;
      recoveryFrame = await decodeMatAtIndex(firstIndex);
    }
    const predictedHeight = plan
      ? frameHeight +
        predictions.reduce((sum, delta) => sum + Math.round(delta), 0)
      : totalHeight;
    if (!checkCanvasLimits(frameWidth, predictedHeight, useIosMemoryMode)) {
      throw new ProcessingError(
        "output_too_large",
        `Output dimensions ${frameWidth}x${predictedHeight} exceed safe browser canvas limits.`,
      );
    }
    stitchedImage = new cv.Mat(
      totalHeight,
      frameWidth,
      frameType,
      new cv.Scalar(0, 0, 0, 0),
    );
    const copyPixels = (
      frame: Mat,
      source: Rect,
      left: number,
      top: number,
    ) => {
      const pixels = frame.roi(
        new cv.Rect(source.x, source.y, source.width, source.height),
      );
      const destination = stitchedImage.roi(
        new cv.Rect(left, top, source.width, source.height),
      );
      try {
        pixels.copyTo(destination);
      } finally {
        destination.delete();
        pixels.delete();
      }
    };
    let previousBodyStart = y;
    let currentY = y + height;
    copyPixels(
      recoveryFrame,
      { x: 0, y: 0, width: frameWidth, height: currentY },
      0,
      0,
    );
    trackCopiedOverlays({ x, y, width, height }, y);
    updateDecodeProgress(totalPasses - 1, 0, orderedKeyframeIndices.length);

    for (let i = 1; i < orderedKeyframeIndices.length; i++) {
      throwIfAborted(signal);
      const frameIndex = orderedKeyframeIndices[i]!;
      let keyframe: Mat | null = await decodeMatAtIndex(frameIndex);
      try {
        const expected = predictions[i - 1];
        const offset = plan
          ? measureSeam(recoveryFrame, keyframe, expected)
          : offsets[i - 1]!;
        const { score, vOffset, hOffset, recoverySafe } = offset;
        if (plan && expected !== undefined) {
          const time = plan[frameIndex]!.time;
          const tol = tolerance(expected);
          const allowZero = expected <= tol;
          addLog(`Seam ${frameIndex} at ${time}: ${vOffset} (${score})`);
          if (
            score < 0.7 ||
            (allowZero ? vOffset < 0 : vOffset <= 0) ||
            vOffset > height ||
            Math.abs(vOffset - expected) > tol
          ) {
            throw new ProcessingError(
              "seam_verification_failed",
              `Unverified full-resolution seam at ${time}s: expected ${expected}, got ${vOffset}, score ${score}`,
            );
          }
        }
        const rows = Math.max(0, Math.min(vOffset, height));
        const bodyStart = currentY - height + rows;
        if (!recoverySafe) pending = [];
        else recoverFrom(keyframe, bodyStart);

        if (rows > 0) {
          const source = { x, y: y + height - rows, width, height: rows };
          // The output is zero-initialized, including any horizontal padding.
          const copyWidth = width - Math.abs(hOffset);
          if (copyWidth > 0)
            copyPixels(
              keyframe,
              { ...source, x: x + Math.max(0, -hOffset), width: copyWidth },
              Math.max(0, hOffset),
              currentY,
            );
          if (recoverySafe) {
            trackCopiedOverlays(source, bodyStart);
            recoverFrom(recoveryFrame, previousBodyStart);
          }
          currentY += rows;
        }
        recoveryFrame.delete();
        recoveryFrame = keyframe;
        keyframe = null;
        previousBodyStart = bodyStart;
        updateDecodeProgress(totalPasses - 1, i, orderedKeyframeIndices.length);
      } finally {
        keyframe?.delete();
      }
    }
    if (footerHeight > 0) {
      copyPixels(
        recoveryFrame,
        { x: 0, y: y + height, width: frameWidth, height: footerHeight },
        0,
        currentY,
      );
      currentY += footerHeight;
    }
    if (!checkCanvasLimits(frameWidth, currentY, useIosMemoryMode)) {
      throw new ProcessingError(
        "output_too_large",
        `Output dimensions ${frameWidth}x${currentY} exceed safe browser canvas limits.`,
      );
    }
    if (plan && currentY < totalHeight) {
      const verified = stitchedImage.roi(
        new cv.Rect(0, 0, frameWidth, currentY),
      );
      stitchedImage.delete();
      stitchedImage = verified;
    }

    addLog(
      `Recovered ${recoveredPixels} floating-control pixel(s) from aligned frames; ${pending.reduce((sum, rect) => sum + rect.width * rect.height, 0)} pixel(s) remain without a clean source.`,
    );
    addLog(`Streamed ${orderedKeyframeIndices.length} full-res keyframe(s).`);
    return stitchedImage;
  } catch (error) {
    if (stitchedImage) {
      stitchedImage.delete();
    }
    throw error;
  } finally {
    recoveryFrame?.delete();
  }
};

async function processTrajectory(
  cv: Cv,
  source: FrameSource,
  log: (s: string) => void,
  progress: (p: number) => void,
  useIosMemoryMode: boolean,
  signal?: AbortSignal,
) {
  throwIfAborted(signal);
  const { width: w, height: h, duration } = source;
  if (!Number.isFinite(duration) || duration <= 0 || !w || !h)
    throw new StitchingError("media_decode_failed", "Missing video metadata");
  const samples: Sample[] = [],
    all: Sample[] = [],
    rawControls: { time: number; mat: Mat }[] = [];
  let previous: Mat | undefined, accumulator: Mat | undefined;
  const read = async (time: number, base = false, save = false) => {
    throwIfAborted(signal);
    const frame = await source.readFrameRgba(time, w, h);
    throwIfAborted(signal);
    const rgba = cv.matFromImageData(frame);
    try {
      const sample = summarize(cv, rgba, time);
      all.push(sample);
      if (base) {
        const gray = new cv.Mat(),
          scaled = new cv.Mat();
        try {
          cv.resize(rgba, scaled, new cv.Size(0, 0), 0.5, 0.5, cv.INTER_AREA);
          cv.cvtColor(scaled, gray, cv.COLOR_RGBA2GRAY);
          accumulator ??= cv.Mat.zeros(gray.rows, gray.cols, cv.CV_32F);
          if (previous) addMotion(cv, accumulator, previous, gray);
          if (save) rawControls.push({ time, mat: gray.clone() });
        } catch (error) {
          gray.delete();
          throw error;
        } finally {
          scaled.delete();
        }
        previous?.delete();
        previous = gray;
      }
      return sample;
    } finally {
      rgba.delete();
    }
  };
  try {
    const count = Math.max(
      1,
      Math.min(MAX_EXTRACT_FRAMES, Math.ceil(duration * FRAME_RATE)),
    );
    const stride = Math.max(1 / FRAME_RATE, duration / count);
    const times = Array.from({ length: count }, (_, i) => i * stride);
    const end = Math.max(0, duration - 0.001);
    if (end > times.at(-1)! + 0.001) times.push(end);
    const keepCount = Math.min(16, times.length);
    const keep = new Set(
      Array.from({ length: keepCount }, (_, i) =>
        keepCount === 1
          ? 0
          : Math.round((i * (times.length - 1)) / (keepCount - 1)),
      ),
    );
    for (const [i, time] of times.entries()) {
      throwIfAborted(signal);
      samples.push(await read(time, true, keep.has(i)));
      progress(10 + (45 * (i + 1)) / times.length);
    }
    throwIfAborted(signal);
    if (!accumulator || samples.length < 2)
      throw new StitchingError(
        "insufficient_frames",
        "Not enough frames to process.",
      );
    const votes = accumulator;
    accumulator = undefined;
    const region = motionWindow(cv, votes, log);
    if (!region)
      throw new StitchingError(
        "no_scrolling_motion",
        "No scrolling motion detected.",
      );
    region.outsideMask.delete();
    throwIfAborted(signal);
    const body = clampRectToFrame(region.refinedWindow, w, h);
    const { plan, cleanStartTime, cleanEndTime } = await trajectory(
      cv,
      samples,
      body,
      read,
      log,
      region.activeCols,
    );
    throwIfAborted(signal);
    previous?.delete();
    previous = undefined;
    all.splice(0).forEach((s) => s.rows.delete());
    const initialControlCount = rawControls.length;
    const controls: Mat[] = [];
    try {
      for (const entry of rawControls.splice(0)) {
        if (
          entry.time >= cleanStartTime - 1e-4 &&
          entry.time <= cleanEndTime + 1e-4
        ) {
          controls.push(entry.mat);
        } else {
          entry.mat.delete();
        }
      }
      const trimmedControls = controls.length < initialControlCount;
      if (trimmedControls && controls.length < 6 && plan.length >= 3) {
        controls.splice(0).forEach((m) => m.delete());
        const backfillCount = Math.min(8, plan.length);
        for (let i = 0; i < backfillCount; i++) {
          throwIfAborted(signal);
          const idx = Math.round((i * (plan.length - 1)) / (backfillCount - 1));
          const frame = await source.readFrameRgba(plan[idx]!.time, w, h);
          throwIfAborted(signal);
          const rgba = cv.matFromImageData(frame);
          const scaled = new cv.Mat();
          const gray = new cv.Mat();
          try {
            cv.resize(rgba, scaled, new cv.Size(0, 0), 0.5, 0.5, cv.INTER_AREA);
            cv.cvtColor(scaled, gray, cv.COLOR_RGBA2GRAY);
            controls.push(gray);
          } catch (error) {
            gray.delete();
            throw error;
          } finally {
            scaled.delete();
            rgba.delete();
          }
        }
      }
      throwIfAborted(signal);
      log(`V2 document positions: ${JSON.stringify(plan)}`);
      progress(75);
      return await stitchKeyframes(
        source,
        plan.map((_, i) => i),
        body,
        controls,
        [],
        log,
        (p) => progress(75 + p * 0.2),
        useIosMemoryMode,
        plan,
        region.activeHorizontalRange,
        signal,
      );
    } finally {
      controls.forEach((m) => m.delete());
    }
  } finally {
    accumulator?.delete();
    previous?.delete();
    rawControls.forEach((entry) => entry.mat.delete());
    all.forEach((s) => s.rows.delete());
  }
}

async function stitchFrameSourceToMat(
  cv: Cv,
  source: FrameSource,
  options: {
    algorithm: "v1" | "v2";
    useIosMemoryMode: boolean;
    addLog: (message: string) => void;
    updateProgress: (progress: number) => void;
    onFailureReason?: (reason: ProcessingFailureReason) => void;
    onFailureCode?: (code: StitchingFailureCode) => void;
    signal?: AbortSignal;
  },
): Promise<Mat | null> {
  const {
    algorithm,
    useIosMemoryMode,
    addLog,
    updateProgress,
    onFailureReason,
    onFailureCode,
    signal,
  } = options;
  throwIfAborted(signal);
  let lowResGray: any[] = [];
  let outsideMask: any = null;

  try {
    if (algorithm === "v2") {
      addLog("Web algorithm V2");
      const stitchedImage = await processTrajectory(
        cv,
        source,
        addLog,
        updateProgress,
        useIosMemoryMode,
        signal,
      );
      throwIfAborted(signal);
      if (!stitchedImage) {
        onFailureCode?.("no_usable_keyframes");
        onFailureReason?.("no_scrolling_area");
        return null;
      }
      return stitchedImage;
    }

    const frameResult = await extractFrames(
      source,
      addLog,
      (p) => updateProgress(10 + p * 0.2),
      signal,
    ); // 10-30%
    lowResGray = frameResult.lowResGray;
    throwIfAborted(signal);

    if (lowResGray.length < 2) {
      addLog("Not enough frames to process.");
      onFailureCode?.("insufficient_frames");
      onFailureReason?.("no_scrolling_area");
      return null;
    }
    updateProgress(30);

    const windowInfo = await findRefinedScrollingWindow(
      lowResGray,
      addLog,
      signal,
    );
    throwIfAborted(signal);
    if (!windowInfo) {
      onFailureCode?.("no_scrolling_motion");
      onFailureReason?.("no_scrolling_area");
      return null;
    }
    updateProgress(50);

    const {
      refinedWindow,
      originalFullWidthWindow,
      outsideMask: mask,
    } = windowInfo;
    outsideMask = mask;

    const candidateKeyframeIndices = await selectKeyframes(
      lowResGray,
      refinedWindow,
      addLog,
      signal,
    );
    throwIfAborted(signal);
    updateProgress(70);

    const cleanKeyframeIndices = await filterKeyframes(
      candidateKeyframeIndices,
      lowResGray,
      originalFullWidthWindow,
      outsideMask,
      addLog,
      signal,
    );
    throwIfAborted(signal);
    updateProgress(80);

    if (cleanKeyframeIndices.length === 0) {
      addLog("No keyframes after filtering.");
      onFailureCode?.("no_usable_keyframes");
      onFailureReason?.("no_scrolling_area");
      return null;
    }

    const stitchedImage = await stitchKeyframes(
      source,
      cleanKeyframeIndices,
      refinedWindow,
      lowResGray,
      candidateKeyframeIndices,
      addLog,
      (p) => updateProgress(80 + p * 0.15),
      useIosMemoryMode,
      undefined,
      undefined,
      signal,
    );
    throwIfAborted(signal);
    updateProgress(95);

    if (!stitchedImage) {
      onFailureCode?.("no_usable_keyframes");
      onFailureReason?.("no_scrolling_area");
      return null;
    }
    return stitchedImage;
  } finally {
    try {
      if (outsideMask) {
        outsideMask.delete();
      }
      lowResGray.forEach((frame: any) => {
        if (frame) {
          try {
            frame.delete();
          } catch {
            // Ignore deletion errors
          }
        }
      });
    } catch (cleanupError) {
      console.error("Error during cleanup:", cleanupError);
    }
  }
}

export interface ProcessFrameSourceOptions {
  algorithm?: "v1" | "v2";
  useIosMemoryMode?: boolean;
  addLog?: (message: string) => void;
  updateProgress?: (progress: number) => void;
  signal?: AbortSignal;
}

export interface ProcessFrameSourceResult {
  status: "success" | "empty_output" | "processing_failed";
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
  let stitchedImage: any = null;

  try {
    const cv = await getOpenCV();
    throwIfAborted(signal);
    addLog(
      `OpenCV.js runtime ready${useIosMemoryMode ? " (iOS memory mode)" : ""}.`,
    );
    updateProgress(10);
    stitchedImage = await stitchFrameSourceToMat(cv, source, {
      algorithm,
      useIosMemoryMode,
      addLog,
      updateProgress,
      onFailureReason: (reason) => {
        failureReason = reason;
      },
      signal,
    });
    throwIfAborted(signal);
    if (!stitchedImage) {
      return {
        status: "empty_output",
        failureReason: failureReason ?? "no_scrolling_area",
      };
    }
    const frame: StitchedFrame = {
      data: new Uint8Array(stitchedImage.data),
      width: stitchedImage.cols,
      height: stitchedImage.rows,
    };
    updateProgress(100);
    return { status: "success", frame };
  } catch (error) {
    if (isAbortError(error) || signal?.aborted) {
      addLog("Video processing cancelled.");
      throw isAbortError(error) ? error : createAbortError();
    }
    const cv = await getOpenCV().catch(() => null);
    const errorMessage = getErrorMessage(error, cv);
    const reason: ProcessingFailureReason =
      error instanceof ProcessingError ? error.reason : "unknown";
    addLog(`Error processing video: ${errorMessage}`);
    console.error("Video processing error:", error);
    return { status: "processing_failed", failureReason: reason };
  } finally {
    try {
      if (stitchedImage) {
        stitchedImage.delete();
      }
    } catch (cleanupError) {
      console.error("Error during cleanup:", cleanupError);
    }
  }
};

export const processVideo = async (
  videoElement: HTMLVideoElement,
  addLog: (message: string) => void,
  outputCanvas: HTMLCanvasElement,
  updateProgress: (progress: number) => void,
  algorithm: "v1" | "v2" = "v1",
  onFailureReason?: (reason: ProcessingFailureReason) => void,
  signal?: AbortSignal,
): Promise<ProcessVideoResult> => {
  throwIfAborted(signal);
  addLog("Processing video with OpenCV.js");
  updateProgress(5);

  let stitchedImage: any = null;
  let source: FrameSource | null = null;
  let failureCode: StitchingFailureCode | null = null;

  try {
    const cv = await getOpenCV();
    throwIfAborted(signal);
    addLog(
      `OpenCV.js runtime ready${isLikelyIOS ? " (iOS memory mode)" : ""}.`,
    );
    updateProgress(10);
    source = await createBrowserVideoFrameSource(videoElement, addLog, signal);
    throwIfAborted(signal);
    stitchedImage = await stitchFrameSourceToMat(cv, source, {
      algorithm,
      useIosMemoryMode: isLikelyIOS,
      addLog,
      updateProgress,
      onFailureReason,
      onFailureCode: (code) => {
        failureCode = code;
      },
      signal,
    });
    throwIfAborted(signal);
    if (!stitchedImage) {
      return failureCode ?? "no_usable_keyframes";
    }
    cv.imshow(outputCanvas, stitchedImage);
    updateProgress(100);
    return "success";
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
    // Ensure all resources are cleaned up
    try {
      source?.close?.();
      if (stitchedImage) {
        stitchedImage.delete();
      }
    } catch (cleanupError) {
      console.error("Error during cleanup:", cleanupError);
    }
  }
};

export type ProcessImagesResult =
  | "success"
  | "too_few_images"
  | "mismatched_dimensions"
  | "unreliable_overlap"
  | "empty_output"
  | "processing_failed";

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

export const stitchStaticImageFrames = async (
  cv: Awaited<ReturnType<typeof getOpenCV>>,
  decodeFrame: (index: number) => Promise<any>,
  frameCount: number,
  addLog: (message: string) => void,
  updateProgress: (progress: number) => void,
): Promise<
  | { status: "success"; stitchedImage: any }
  | { status: Exclude<ProcessImagesResult, "success">; stitchedImage: null }
> => {
  if (frameCount < 2) {
    addLog("At least 2 screenshots are required to stitch.");
    return { status: "too_few_images", stitchedImage: null };
  }

  const rawLowResGray: any[] = [];
  const lowResGray: any[] = [];
  let outsideMask: any = null;
  let prevFrame: any = null;
  let stitchedImage: any = null;

  try {
    let expectedWidth: number | null = null;
    const heights: number[] = [];

    for (let i = 0; i < frameCount; i++) {
      const frame = await decodeFrame(i);
      try {
        if (!frame || frame.cols <= 0 || frame.rows <= 0) {
          return { status: "empty_output", stitchedImage: null };
        }
        if (expectedWidth === null) {
          expectedWidth = frame.cols;
        } else if (frame.cols !== expectedWidth) {
          addLog(
            `Mismatched screenshot width at index ${i}: expected ${expectedWidth}, got ${frame.cols}.`,
          );
          return { status: "mismatched_dimensions", stitchedImage: null };
        }
        heights.push(frame.rows);

        const gray = new cv.Mat();
        const scaled = new cv.Mat();
        try {
          if (frame.channels() === 1) {
            frame.copyTo(gray);
          } else {
            cv.cvtColor(frame, gray, cv.COLOR_RGBA2GRAY);
          }
          cv.resize(gray, scaled, new cv.Size(0, 0), 0.5, 0.5, cv.INTER_AREA);
          rawLowResGray.push(scaled);
        } catch (error) {
          scaled.delete();
          throw error;
        } finally {
          gray.delete();
        }
      } finally {
        frame?.delete();
      }
      updateProgress(10 + ((i + 1) / frameCount) * 20);
    }

    if (expectedWidth === null || heights.length < 2) {
      return { status: "empty_output", stitchedImage: null };
    }

    const minHeight = Math.min(...heights);
    const lowMinHeight = Math.min(...rawLowResGray.map((m) => m.rows));
    const lowWidth = rawLowResGray[0].cols;
    for (const mat of rawLowResGray) {
      if (mat.rows === lowMinHeight) {
        lowResGray.push(mat);
      } else {
        const cropped = mat
          .roi(new cv.Rect(0, 0, lowWidth, lowMinHeight))
          .clone();
        mat.delete();
        lowResGray.push(cropped);
      }
    }
    rawLowResGray.length = 0;

    let refinedWindow: Rect | null = null;
    if (frameCount >= 3) {
      const windowInfo = await findRefinedScrollingWindow(lowResGray, addLog);
      if (windowInfo) {
        outsideMask = windowInfo.outsideMask;
        const candidate = clampRectToFrame(
          windowInfo.refinedWindow,
          expectedWidth,
          minHeight,
        );
        if (candidate.height >= Math.max(24, Math.floor(minHeight * 0.2))) {
          refinedWindow = candidate;
        }
      }
    }

    if (!refinedWindow) {
      const topInset = Math.floor(minHeight * 0.12);
      const bottomInset = Math.floor(minHeight * 0.12);
      refinedWindow = clampRectToFrame(
        {
          x: 0,
          y: topInset,
          width: expectedWidth,
          height: Math.max(1, minHeight - topInset - bottomInset),
        },
        expectedWidth,
        minHeight,
      );
      addLog(
        `Using safe fallback scrollable band for ${frameCount} static screenshots: ${JSON.stringify(refinedWindow)}`,
      );
    }

    if (outsideMask) {
      outsideMask.delete();
      outsideMask = null;
    }
    for (const mat of lowResGray.splice(0)) {
      mat.delete();
    }
    updateProgress(40);

    const { x, y, width, height } = refinedWindow;
    const measurePair = (previous: any, current: any) => {
      const align = (stripY: number, stripHeight: number) =>
        matchStrip(cv, previous, current, refinedWindow!, {
          x,
          y: stripY,
          width,
          height: stripHeight,
        });

      const bottomThird = Math.max(1, Math.floor(height / 3));
      let best = align(y + height - bottomThird, bottomThird);

      if (best.score < 0.7 || best.offset <= 0) {
        const bottomFifth = Math.max(1, Math.floor(height / 5));
        const retryBottom = align(y + height - bottomFifth, bottomFifth);
        if (
          retryBottom.offset > 0 &&
          (best.offset <= 0 || retryBottom.score > best.score)
        ) {
          best = retryBottom;
        }
      }

      if (best.score < 0.7 || best.offset <= 0) {
        const middleQuarter = Math.max(1, Math.floor(height / 4));
        const middleY =
          y + Math.floor(height / 2) - Math.floor(middleQuarter / 2);
        const retryMiddle = align(middleY, middleQuarter);
        if (
          retryMiddle.offset > 0 &&
          (best.offset <= 0 || retryMiddle.score > best.score)
        ) {
          best = retryMiddle;
        }
      }

      return best;
    };

    const offsets: Array<{ vOffset: number; hOffset: number; score: number }> =
      [];
    prevFrame = await decodeFrame(0);
    for (let i = 1; i < frameCount; i++) {
      let currFrame: any = await decodeFrame(i);
      try {
        const match = measurePair(prevFrame, currFrame);
        addLog(
          `Static seam ${i - 1}->${i}: vOffset=${match.offset}, hOffset=${match.horizontal}, score=${match.score.toFixed(3)}`,
        );
        if (match.score < 0.7 || match.offset <= 0 || match.offset > height) {
          return { status: "unreliable_overlap", stitchedImage: null };
        }
        offsets.push({
          vOffset: match.offset,
          hOffset: match.horizontal,
          score: match.score,
        });
        prevFrame.delete();
        prevFrame = currFrame;
        currFrame = null;
      } finally {
        currFrame?.delete();
      }
      updateProgress(40 + (i / (frameCount - 1)) * 30);
    }
    prevFrame.delete();
    prevFrame = null;

    const firstFrame = await decodeFrame(0);
    let frameType: number;
    const footerHeight = Math.max(0, heights[frameCount - 1]! - (y + height));
    const totalHeight =
      y +
      height +
      footerHeight +
      offsets.reduce((sum, item) => sum + item.vOffset, 0);

    try {
      frameType = firstFrame.type();
      stitchedImage = new cv.Mat(
        totalHeight,
        expectedWidth,
        frameType,
        new cv.Scalar(0, 0, 0, 0),
      );
      const copyPixels = (
        frame: any,
        source: Rect,
        left: number,
        top: number,
      ) => {
        const src = frame.roi(
          new cv.Rect(source.x, source.y, source.width, source.height),
        );
        const dst = stitchedImage.roi(
          new cv.Rect(left, top, source.width, source.height),
        );
        try {
          src.copyTo(dst);
        } finally {
          dst.delete();
          src.delete();
        }
      };

      let currentY = y + height;
      copyPixels(
        firstFrame,
        { x: 0, y: 0, width: expectedWidth, height: currentY },
        0,
        0,
      );
      firstFrame.delete();

      for (let i = 1; i < frameCount; i++) {
        const frame = await decodeFrame(i);
        try {
          const { vOffset, hOffset } = offsets[i - 1]!;
          const rows = Math.max(0, Math.min(vOffset, height));
          if (rows > 0) {
            const copyWidth = width - Math.abs(hOffset);
            if (copyWidth > 0) {
              copyPixels(
                frame,
                {
                  x: x + Math.max(0, -hOffset),
                  y: y + height - rows,
                  width: copyWidth,
                  height: rows,
                },
                Math.max(0, hOffset),
                currentY,
              );
            }
            currentY += rows;
          }
          if (i === frameCount - 1 && footerHeight > 0) {
            copyPixels(
              frame,
              {
                x: 0,
                y: y + height,
                width: expectedWidth,
                height: footerHeight,
              },
              0,
              currentY,
            );
            currentY += footerHeight;
          }
        } finally {
          frame.delete();
        }
        updateProgress(70 + (i / (frameCount - 1)) * 25);
      }
    } catch (error) {
      try {
        firstFrame.delete();
      } catch {
        // Already deleted
      }
      throw error;
    }

    const resultMat = stitchedImage;
    stitchedImage = null;
    return { status: "success", stitchedImage: resultMat };
  } catch (error) {
    if (stitchedImage) {
      stitchedImage.delete();
      stitchedImage = null;
    }
    throw error;
  } finally {
    prevFrame?.delete();
    outsideMask?.delete();
    for (const mat of rawLowResGray) {
      try {
        mat.delete();
      } catch {
        // Ignore deletion errors
      }
    }
    for (const mat of lowResGray) {
      try {
        mat.delete();
      } catch {
        // Ignore deletion errors
      }
    }
  }
};

export const processImages = async (
  files: File[],
  addLog: (message: string) => void,
  outputCanvas: HTMLCanvasElement,
  updateProgress: (progress: number) => void,
  signal?: AbortSignal,
): Promise<ProcessImagesResult> => {
  throwIfAborted(signal);
  addLog(`Processing ${files.length} static screenshot(s) with OpenCV.js`);
  updateProgress(5);

  if (files.length < 2) {
    addLog("At least 2 screenshots are required.");
    return "too_few_images";
  }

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
