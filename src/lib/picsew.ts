import {
  summarize,
  trajectory,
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
  getErrorMessage,
  getFullResDecodeScale,
  scaleRect,
} from "./picsew-utils";

const FRAME_RATE = 6; // frames per second
/** Avoid thousands of video seeks on long recordings (file size does not imply short duration). */
const MAX_EXTRACT_FRAMES = 480;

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

const createAbortError = (): Error => {
  if (typeof DOMException !== "undefined") {
    return new DOMException("Processing cancelled", "AbortError");
  }
  const error = new Error("Processing cancelled");
  error.name = "AbortError";
  return error;
};

const isAbortError = (error: unknown): boolean =>
  error instanceof Error && error.name === "AbortError";

const throwIfAborted = (signal?: AbortSignal): void => {
  if (signal?.aborted) {
    throw createAbortError();
  }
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
      reject(new Error(`Video seek to ${time}s timed out.`));
    }, 5000); // 5-second timeout per seek

    const onSeeked = () => {
      cleanup();
      resolve();
    };

    const onError = (e: Event) => {
      cleanup();
      reject(new Error(`Failed to seek video. Error: ${e.type}`));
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
      await new Promise((resolve) => setTimeout(resolve, 25 * attempt));
      throwIfAborted(signal);
      if (attempt === 2) await seekTo(video, time, signal);
    }
    context.clearRect(0, 0, width, height);
    context.drawImage(video, 0, 0, width, height);
    const pixels = context.getImageData(0, 0, width, height);
    for (let i = 3; i < pixels.data.length; i += 4)
      if (pixels.data[i]) return pixels;
  }
  throw new Error(`Could not decode video pixels at ${time}s.`);
}

const extractFrames = async (
  videoElement: HTMLVideoElement,
  addLog: (message: string) => void,
  updateProgress: (progress: number) => void,
  signal?: AbortSignal,
): Promise<{ lowResGray: any[] }> => {
  addLog("Extracting frames using seek method...");
  throwIfAborted(signal);
  const cv = await getOpenCV();
  throwIfAborted(signal);
  const lowResGrayFrames: any[] = [];

  try {
    // Ensure video metadata is loaded before we do anything
    if (videoElement.readyState < HTMLMediaElement.HAVE_METADATA) {
      addLog("Waiting for video metadata...");
      await new Promise<void>((resolve, reject) => {
        const cleanup = () => {
          clearTimeout(timeout);
          videoElement.removeEventListener("loadedmetadata", onLoaded);
          videoElement.removeEventListener("error", onError);
          signal?.removeEventListener("abort", onAbort);
        };
        const timeout = setTimeout(() => {
          cleanup();
          reject(new Error("Video metadata load timeout"));
        }, 30000); // 30 second timeout

        const onLoaded = () => {
          cleanup();
          resolve();
        };
        const onError = () => {
          cleanup();
          reject(new Error("Failed to load video metadata"));
        };
        const onAbort = () => {
          cleanup();
          reject(createAbortError());
        };

        videoElement.addEventListener("loadedmetadata", onLoaded, {
          once: true,
        });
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

    // Create the off-screen canvas
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) {
      throw new Error("Could not get 2D context");
    }

    // Set canvas dimensions *after* metadata is loaded
    canvas.width = videoElement.videoWidth;
    canvas.height = videoElement.videoHeight;

    // We must mute and pause the video, as we are controlling it manually
    videoElement.muted = true;
    videoElement.pause();

    const frameInterval = 1 / FRAME_RATE; // Time in seconds
    const targetFrameCount = Math.min(
      Math.floor(videoElement.duration * FRAME_RATE),
      MAX_EXTRACT_FRAMES,
    );
    addLog(`Targeting ${targetFrameCount} frames...`);

    for (let i = 0; i < targetFrameCount; i++) {
      throwIfAborted(signal);
      const currentTime = i * frameInterval;

      const imageData = await readVideoFrame(
        videoElement,
        currentTime,
        context,
        canvas.width,
        canvas.height,
        signal,
      );
      throwIfAborted(signal);

      // Do not retain full-res ImageData for every frame — only low-res Mats are kept
      // until keyframes are chosen; full-res keyframes are extracted in a second pass.

      // --- OpenCV processing ---
      // Convert to Mat ONLY for processing, then delete immediately
      const fullResFrame = cv.matFromImageData(imageData);

      // Create low-resolution grayscale image
      const lowResFrame = new cv.Mat();
      const scaleFactor = 0.5;
      cv.resize(
        fullResFrame,
        lowResFrame,
        new cv.Size(0, 0),
        scaleFactor,
        scaleFactor,
        cv.INTER_AREA,
      );

      const grayFrame = new cv.Mat();
      cv.cvtColor(lowResFrame, grayFrame, cv.COLOR_RGBA2GRAY);
      lowResGrayFrames.push(grayFrame);

      // CLEANUP: Delete the full resolution Mat immediately to free WASM memory
      fullResFrame.delete();
      lowResFrame.delete();
      // --- End of OpenCV processing ---

      // Update progress
      const progress = ((i + 1) / targetFrameCount) * 100;
      updateProgress(Math.min(progress, 100));
    }

    addLog(`Successfully extracted ${lowResGrayFrames.length} low-res frames.`);
    return { lowResGray: lowResGrayFrames };
  } catch (error: any) {
    lowResGrayFrames.forEach((frame: any) => {
      try {
        frame?.delete();
      } catch {
        // Ignore deletion errors
      }
    });
    if (isAbortError(error) || signal?.aborted) {
      throw createAbortError();
    }
    const errorMessage = getErrorMessage(error, cv);
    addLog(`Frame extraction failed: ${errorMessage}`);
    console.error("Frame extraction error:", error);
    // Return empty arrays to prevent downstream errors
    throw new Error(errorMessage);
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
) => {
  addLog("Finding refined scrolling window...");
  const cv = await getOpenCV();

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
  for (let i = 1; i < lowResGrayFrames.length; i++)
    addMotion(
      cv,
      motionAccumulator,
      lowResGrayFrames[i - 1],
      lowResGrayFrames[i],
    );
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

  addLog(
    `Detected refined window: { x: ${refinedWindow.x}, y: ${refinedWindow.y}, width: ${refinedWindow.width}, height: ${refinedWindow.height} }`,
  );

  contours.delete();
  motionMask.delete();

  return { refinedWindow, originalFullWidthWindow, outsideMask };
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
): Promise<number[]> => {
  addLog("Selecting keyframes...");
  const cv = await getOpenCV();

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
): Promise<number[]> => {
  addLog("Filtering keyframes...");
  const cv = await getOpenCV();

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
  videoElement: HTMLVideoElement,
  keyframeIndices: number[],
  refinedWindow: any,
  lowResGray: any[],
  candidateKeyframeIndices: number[],
  addLog: (message: string) => void,
  updateProgress: (progress: number) => void,
  plan?: Position[],
  signal?: AbortSignal,
): Promise<any> => {
  throwIfAborted(signal);
  addLog("Extracting full-resolution keyframes only...");
  const cv = await getOpenCV();
  const orderedKeyframeIndices = [...new Set(keyframeIndices)].sort(
    (a, b) => a - b,
  );

  if (orderedKeyframeIndices.length === 0) {
    addLog("Error: No keyframes to stitch");
    return null;
  }

  const vw = videoElement.videoWidth;
  const vh = videoElement.videoHeight;
  const decodeScale = getFullResDecodeScale(vw, vh, isLikelyIOS);

  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) {
    throw new Error("Could not get 2D context for keyframe extraction");
  }
  canvas.width = Math.max(1, Math.floor(vw * decodeScale));
  canvas.height = Math.max(1, Math.floor(vh * decodeScale));

  if (decodeScale < 1) {
    addLog(
      `Decoding keyframes at ${canvas.width}x${canvas.height} (scale ${decodeScale.toFixed(3)}) to reduce memory.`,
    );
  }

  const refinedWindowForStitch = clampRectToFrame(
    decodeScale === 1 ? refinedWindow : scaleRect(refinedWindow, decodeScale),
    canvas.width,
    canvas.height,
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
      canvas.width,
      canvas.height,
    ),
  );
  addLog(
    `Detected ${overlays.length} stationary floating control region(s): ${JSON.stringify(overlays)}`,
  );

  videoElement.muted = true;
  videoElement.pause();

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
    return cv.matFromImageData(
      await readVideoFrame(
        videoElement,
        plan?.[frameIndex]?.time ?? frameIndex * frameInterval,
        context,
        canvas.width,
        canvas.height,
        signal,
      ),
    );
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
    const measureSeam = (
      previousFrame: Mat,
      currentFrame: Mat,
      expected?: number,
    ) => {
      const align = (templateHeight: number) => {
        const original = {
          x,
          y: y + height - templateHeight,
          width,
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
      let alignment = align(Math.max(1, Math.floor(height / 3)));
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
          addLog(`Seam ${frameIndex} at ${time}: ${vOffset} (${score})`);
          if (
            score < 0.7 ||
            vOffset <= 0 ||
            vOffset > height ||
            Math.abs(vOffset - expected) > tolerance(expected)
          ) {
            throw new Error(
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
  video: HTMLVideoElement,
  log: (s: string) => void,
  progress: (p: number) => void,
  signal?: AbortSignal,
) {
  throwIfAborted(signal);
  const { videoWidth: w, videoHeight: h, duration } = video;
  if (!Number.isFinite(duration) || duration <= 0 || !w || !h)
    throw new Error("Missing video metadata");
  video.pause();
  video.muted = true;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("No analysis canvas");
  const samples: Sample[] = [],
    all: Sample[] = [],
    controls: Mat[] = [];
  let previous: Mat | undefined, accumulator: Mat | undefined;
  const read = async (time: number, base = false, save = false) => {
    throwIfAborted(signal);
    const rgba = cv.matFromImageData(
      await readVideoFrame(video, time, ctx, w, h, signal),
    );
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
          if (save) controls.push(gray.clone());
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
    const keep = new Set(
      Array.from({ length: 8 }, (_, i) =>
        Math.round((i * (times.length - 1)) / 7),
      ),
    );
    for (const [i, time] of times.entries()) {
      throwIfAborted(signal);
      samples.push(await read(time, true, keep.has(i)));
      progress(10 + (45 * (i + 1)) / times.length);
    }
    throwIfAborted(signal);
    if (!accumulator) return null;
    const votes = accumulator;
    accumulator = undefined;
    const region = motionWindow(cv, votes, log);
    if (!region) return null;
    region.outsideMask.delete();
    const body = clampRectToFrame(region.refinedWindow, w, h);
    const plan = await trajectory(cv, samples, body, read, log);
    throwIfAborted(signal);
    previous?.delete();
    previous = undefined;
    all.splice(0).forEach((s) => s.rows.delete());
    log(`V2 document positions: ${JSON.stringify(plan)}`);
    progress(75);
    return await stitchKeyframes(
      video,
      plan.map((_, i) => i),
      body,
      controls,
      [],
      log,
      (p) => progress(75 + p * 0.2),
      plan,
      signal,
    );
  } finally {
    accumulator?.delete();
    previous?.delete();
    controls.forEach((m) => m.delete());
    all.forEach((s) => s.rows.delete());
  }
}

export const processVideo = async (
  videoElement: HTMLVideoElement,
  addLog: (message: string) => void,
  outputCanvas: HTMLCanvasElement,
  updateProgress: (progress: number) => void,
  algorithm: "v1" | "v2" = "v1",
  signal?: AbortSignal,
): Promise<"success" | "empty_output" | "processing_failed" | "cancelled"> => {
  const reportProgress = (progress: number) => {
    if (!signal?.aborted) {
      updateProgress(progress);
    }
  };

  if (signal?.aborted) {
    return "cancelled";
  }

  addLog("Processing video with OpenCV.js");
  reportProgress(5);

  let lowResGray: any[] = [];
  let outsideMask: any = null;
  let stitchedImage: any = null;

  try {
    throwIfAborted(signal);
    const cv = await getOpenCV();
    throwIfAborted(signal);
    addLog(
      `OpenCV.js runtime ready${isLikelyIOS ? " (iOS memory mode)" : ""}.`,
    );
    reportProgress(10);
    if (algorithm === "v2") {
      addLog("Web algorithm V2");
      stitchedImage = await processTrajectory(
        cv,
        videoElement,
        addLog,
        reportProgress,
        signal,
      );
      throwIfAborted(signal);
      if (!stitchedImage) return "empty_output";
      cv.imshow(outputCanvas, stitchedImage);
      reportProgress(100);
      return "success";
    }

    const frameResult = await extractFrames(
      videoElement,
      addLog,
      (p) => reportProgress(10 + p * 0.2),
      signal,
    ); // 10-30%
    lowResGray = frameResult.lowResGray;
    throwIfAborted(signal);

    if (lowResGray.length < 2) {
      addLog("Not enough frames to process.");
      return "empty_output";
    }
    reportProgress(30);

    const windowInfo = await findRefinedScrollingWindow(lowResGray, addLog);
    throwIfAborted(signal);
    if (!windowInfo) {
      return "empty_output";
    }
    reportProgress(50);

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
    );
    throwIfAborted(signal);
    reportProgress(70);

    const cleanKeyframeIndices = await filterKeyframes(
      candidateKeyframeIndices,
      lowResGray,
      originalFullWidthWindow,
      outsideMask,
      addLog,
    );
    throwIfAborted(signal);
    reportProgress(80);

    if (cleanKeyframeIndices.length === 0) {
      addLog("No keyframes after filtering.");
      return "empty_output";
    }

    stitchedImage = await stitchKeyframes(
      videoElement,
      cleanKeyframeIndices,
      refinedWindow,
      lowResGray,
      candidateKeyframeIndices,
      addLog,
      (p) => reportProgress(80 + p * 0.15),
      undefined,
      signal,
    );
    throwIfAborted(signal);
    reportProgress(95);

    if (!stitchedImage) return "empty_output";
    cv.imshow(outputCanvas, stitchedImage);
    reportProgress(100);
    return "success";
  } catch (error) {
    if (signal?.aborted || isAbortError(error)) {
      addLog("Processing cancelled.");
      return "cancelled";
    }
    const cv = await getOpenCV().catch(() => null);
    const errorMessage = getErrorMessage(error, cv);
    addLog(`Error processing video: ${errorMessage}`);
    console.error("Video processing error:", error);
    return "processing_failed";
  } finally {
    // Ensure all resources are cleaned up
    try {
      if (outsideMask) {
        outsideMask.delete();
      }
      if (stitchedImage) {
        stitchedImage.delete();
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
};
