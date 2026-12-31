import { loadOpenCVRuntime, type Cv } from "./opencv-runtime";
import {
  runOpenCVPipeline,
  runStaticImagesPipeline,
  type FramePixels,
} from "./picsew-engine";
import {
  ProcessingError,
  createAbortError,
  getErrorMessage,
  isAbortError,
  type ProcessingFailureReason,
} from "./picsew-utils";
import type {
  MainToWorkerMessage,
  WorkerToMainMessage,
} from "./picsew-worker-protocol";
import {
  StitchingError,
  mapProcessingFailureReasonToCode,
} from "./stitching-errors";

interface WorkerScope {
  postMessage(message: WorkerToMainMessage, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent<MainToWorkerMessage>) => void) | null;
}

const workerSelf = self as unknown as WorkerScope;

let cvPromise: Promise<Cv> | null = null;
let nextRequestId = 1;
const pendingFrameRequests = new Map<
  number,
  {
    runId: number;
    resolve: (frame: FramePixels) => void;
    reject: (error: Error) => void;
  }
>();
const cancelledRuns = new Set<number>();
const runAbortControllers = new Map<number, AbortController>();

function getCv(): Promise<Cv> {
  if (!cvPromise) {
    cvPromise = loadOpenCVRuntime().catch((error) => {
      cvPromise = null;
      throw error;
    });
  }
  return cvPromise;
}

function post(message: WorkerToMainMessage, transfer?: Transferable[]) {
  if (transfer && transfer.length > 0) {
    workerSelf.postMessage(message, transfer);
  } else {
    workerSelf.postMessage(message);
  }
}

async function blobToPngDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)));
  }
  return `data:image/png;base64,${btoa(parts.join(""))}`;
}

async function tryEncodePngOffscreen(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): Promise<string | null> {
  if (typeof OffscreenCanvas === "undefined") {
    return null;
  }
  try {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return null;
    }
    const imageData = new ImageData(
      new Uint8ClampedArray(
        rgba.buffer as ArrayBuffer,
        rgba.byteOffset,
        rgba.byteLength,
      ),
      width,
      height,
    );
    ctx.putImageData(imageData, 0, 0);
    const blob = await canvas.convertToBlob({ type: "image/png" });
    if (!blob || blob.size === 0) {
      return null;
    }
    return await blobToPngDataUrl(blob);
  } catch {
    return null;
  }
}

function requestFrameFromMain(
  runId: number,
  time: number,
  width: number,
  height: number,
): Promise<FramePixels> {
  if (cancelledRuns.has(runId)) {
    return Promise.reject(createAbortError());
  }
  const requestId = nextRequestId++;
  return new Promise<FramePixels>((resolve, reject) => {
    pendingFrameRequests.set(requestId, { runId, resolve, reject });
    post({
      type: "request-frame",
      id: runId,
      requestId,
      time,
      width,
      height,
    });
  });
}

async function handleInit(id: number) {
  try {
    await getCv();
    post({ type: "init-ok", id });
  } catch (error) {
    post({
      type: "init-error",
      id,
      message: getErrorMessage(error),
    });
  }
}

async function handleStart(
  message: Extract<MainToWorkerMessage, { type: "start" }>,
) {
  const { id, videoInfo, algorithm, isLikelyIOS, encodePngInWorker } = message;
  cancelledRuns.delete(id);
  const controller = new AbortController();
  runAbortControllers.set(id, controller);

  let stitchedPayload: {
    rgba: Uint8ClampedArray;
    width: number;
    height: number;
  } | null = null;
  let failureReason: ProcessingFailureReason | undefined;

  try {
    const cv = await getCv();
    const status = await runOpenCVPipeline({
      cv,
      videoInfo,
      readFrame: (time, width, height) =>
        requestFrameFromMain(id, time, width, height),
      addLog: (logMessage) => post({ type: "log", id, message: logMessage }),
      updateProgress: (progress) => post({ type: "progress", id, progress }),
      algorithm,
      isLikelyIOS,
      onFailureReason: (reason) => {
        failureReason = reason;
      },
      onStitched: (stitchedImage) => {
        const width = stitchedImage.cols;
        const height = stitchedImage.rows;
        const rgba = new Uint8ClampedArray(stitchedImage.data);
        stitchedPayload = { rgba, width, height };
      },
      signal: controller.signal,
    });

    if (cancelledRuns.has(id)) {
      post({ type: "done", id, status: "unexpected_stitching_failure" });
      return;
    }

    if (status !== "success" || !stitchedPayload) {
      const resolvedStatus =
        status === "success" ? "no_usable_keyframes" : status;
      post({
        type: "done",
        id,
        status: resolvedStatus,
        failureReason:
          failureReason ??
          (resolvedStatus === "no_scrolling_motion" ||
          resolvedStatus === "insufficient_frames" ||
          resolvedStatus === "no_usable_keyframes"
            ? "no_scrolling_area"
            : "unknown"),
      });
      return;
    }

    const { rgba, width, height } = stitchedPayload as {
      rgba: Uint8ClampedArray;
      width: number;
      height: number;
    };

    if (encodePngInWorker) {
      const pngDataUrl = await tryEncodePngOffscreen(rgba, width, height);
      if (pngDataUrl) {
        post({
          type: "done",
          id,
          status: "success",
          width,
          height,
          pngDataUrl,
        });
        return;
      }
    }

    const buffer =
      rgba.byteOffset === 0 && rgba.byteLength === rgba.buffer.byteLength
        ? (rgba.buffer as ArrayBuffer)
        : (rgba.slice().buffer as ArrayBuffer);

    post(
      {
        type: "done",
        id,
        status: "success",
        width,
        height,
        rgbaBuffer: buffer,
      },
      [buffer],
    );
  } catch (error) {
    if (
      isAbortError(error) ||
      cancelledRuns.has(id) ||
      controller.signal.aborted
    ) {
      post({ type: "done", id, status: "unexpected_stitching_failure" });
      return;
    }
    post({
      type: "log",
      id,
      message: `Error processing video: ${getErrorMessage(error)}`,
    });
    if (error instanceof StitchingError) {
      post({
        type: "done",
        id,
        status: error.code,
        failureReason:
          error.code === "no_scrolling_motion"
            ? "no_scrolling_area"
            : "unknown",
      });
    } else if (error instanceof ProcessingError) {
      post({
        type: "done",
        id,
        status: mapProcessingFailureReasonToCode(error.reason),
        failureReason: error.reason,
      });
    } else {
      post({
        type: "done",
        id,
        status: "unexpected_stitching_failure",
        failureReason: "unknown",
      });
    }
  } finally {
    runAbortControllers.delete(id);
    cancelledRuns.delete(id);
  }
}

function requestImageFrameFromMain(
  runId: number,
  index: number,
): Promise<FramePixels> {
  if (cancelledRuns.has(runId)) {
    return Promise.reject(createAbortError());
  }
  const requestId = nextRequestId++;
  return new Promise<FramePixels>((resolve, reject) => {
    pendingFrameRequests.set(requestId, { runId, resolve, reject });
    post({
      type: "request-image-frame",
      id: runId,
      requestId,
      index,
    });
  });
}

async function handleStartImages(
  message: Extract<MainToWorkerMessage, { type: "start-images" }>,
) {
  const { id, frameCount, isLikelyIOS, encodePngInWorker } = message;
  cancelledRuns.delete(id);
  const controller = new AbortController();
  runAbortControllers.set(id, controller);

  let stitchedPayload: {
    rgba: Uint8ClampedArray;
    width: number;
    height: number;
  } | null = null;

  try {
    const cv = await getCv();
    post({
      type: "log",
      id,
      message: `OpenCV.js runtime ready${isLikelyIOS ? " (iOS memory mode)" : ""}.`,
    });
    post({ type: "progress", id, progress: 10 });

    const status = await runStaticImagesPipeline({
      cv,
      frameCount,
      readImageFrame: (index) => requestImageFrameFromMain(id, index),
      addLog: (logMessage) => post({ type: "log", id, message: logMessage }),
      updateProgress: (progress) => post({ type: "progress", id, progress }),
      onStitched: (stitchedImage) => {
        const width = stitchedImage.cols;
        const height = stitchedImage.rows;
        const rgba = new Uint8ClampedArray(stitchedImage.data);
        stitchedPayload = { rgba, width, height };
      },
      signal: controller.signal,
    });

    if (cancelledRuns.has(id)) {
      post({ type: "done-images", id, status: "processing_failed" });
      return;
    }

    if (status !== "success" || !stitchedPayload) {
      post({
        type: "done-images",
        id,
        status: status === "success" ? "empty_output" : status,
      });
      return;
    }

    const { rgba, width, height } = stitchedPayload as {
      rgba: Uint8ClampedArray;
      width: number;
      height: number;
    };

    if (encodePngInWorker) {
      const pngDataUrl = await tryEncodePngOffscreen(rgba, width, height);
      if (pngDataUrl) {
        post({
          type: "done-images",
          id,
          status: "success",
          width,
          height,
          pngDataUrl,
        });
        return;
      }
    }

    const buffer =
      rgba.byteOffset === 0 && rgba.byteLength === rgba.buffer.byteLength
        ? (rgba.buffer as ArrayBuffer)
        : (rgba.slice().buffer as ArrayBuffer);

    post(
      {
        type: "done-images",
        id,
        status: "success",
        width,
        height,
        rgbaBuffer: buffer,
      },
      [buffer],
    );
  } catch (error) {
    if (
      isAbortError(error) ||
      cancelledRuns.has(id) ||
      controller.signal.aborted
    ) {
      post({ type: "done-images", id, status: "processing_failed" });
      return;
    }
    post({
      type: "log",
      id,
      message: `Error processing screenshots: ${getErrorMessage(error)}`,
    });
    post({ type: "done-images", id, status: "processing_failed" });
  } finally {
    runAbortControllers.delete(id);
    cancelledRuns.delete(id);
  }
}

workerSelf.onmessage = (event: MessageEvent<MainToWorkerMessage>) => {
  const message = event.data;
  switch (message.type) {
    case "init":
      void handleInit(message.id);
      break;
    case "start":
      void handleStart(message);
      break;
    case "start-images":
      void handleStartImages(message);
      break;
    case "frame-response": {
      const pending = pendingFrameRequests.get(message.requestId);
      if (pending) {
        pendingFrameRequests.delete(message.requestId);
        pending.resolve({
          width: message.width,
          height: message.height,
          data: new Uint8ClampedArray(message.buffer),
        });
      }
      break;
    }
    case "frame-error": {
      const pending = pendingFrameRequests.get(message.requestId);
      if (pending) {
        pendingFrameRequests.delete(message.requestId);
        pending.reject(
          message.failureCode
            ? new StitchingError(message.failureCode, message.message)
            : new Error(message.message),
        );
      }
      break;
    }
    case "cancel": {
      cancelledRuns.add(message.id);
      runAbortControllers.get(message.id)?.abort();
      for (const [requestId, pending] of pendingFrameRequests.entries()) {
        if (pending.runId === message.id) {
          pendingFrameRequests.delete(requestId);
          pending.reject(createAbortError());
        }
      }
      break;
    }
  }
};
