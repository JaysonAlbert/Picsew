import {
  createAbortError,
  throwIfAborted,
  type ProcessingFailureReason,
} from "./picsew-utils";
import type {
  MainToWorkerMessage,
  ProcessImagesResult,
  ProcessVideoResult,
  StitchAlgorithm,
  VideoInfo,
  WorkerToMainMessage,
} from "./picsew-worker-protocol";
import { StitchingError } from "./stitching-errors";

export interface WorkerRunResult {
  status: ProcessVideoResult;
  failureReason?: ProcessingFailureReason;
  width?: number;
  height?: number;
  rgbaBuffer?: ArrayBuffer;
  pngDataUrl?: string;
}

export interface WorkerImagesRunResult {
  status: ProcessImagesResult;
  width?: number;
  height?: number;
  rgbaBuffer?: ArrayBuffer;
  pngDataUrl?: string;
}

export type WorkerFactory = () => Worker;

interface BaseActiveRun {
  id: number;
  addLog: (message: string) => void;
  updateProgress: (progress: number) => void;
  reject: (error: Error) => void;
  cleanup?: () => void;
}

type ActiveRun =
  | (BaseActiveRun & {
      kind: "video";
      readFrame: (
        time: number,
        width: number,
        height: number,
      ) => Promise<{ width: number; height: number; buffer: ArrayBuffer }>;
      resolve: (result: WorkerRunResult) => void;
    })
  | (BaseActiveRun & {
      kind: "images";
      readImageFrame: (
        index: number,
      ) => Promise<{ width: number; height: number; buffer: ArrayBuffer }>;
      resolve: (result: WorkerImagesRunResult) => void;
    });

const defaultWorkerFactory: WorkerFactory = () =>
  new Worker(new URL("./picsew.worker.ts", import.meta.url), {
    type: "module",
  });

let workerFactory: WorkerFactory = defaultWorkerFactory;
let workerInstance: Worker | null = null;
let initPromise: Promise<void> | null = null;
let nextMessageId = 1;

const pendingInits = new Map<
  number,
  { resolve: () => void; reject: (error: Error) => void }
>();
let activeRun: ActiveRun | null = null;

function resetWorker(reason?: string) {
  if (workerInstance) {
    try {
      workerInstance.terminate();
    } catch {
      // Ignore termination errors
    }
    workerInstance = null;
  }
  initPromise = null;

  const error = new Error(reason ?? "OpenCV worker terminated unexpectedly.");
  for (const pending of pendingInits.values()) {
    pending.reject(error);
  }
  pendingInits.clear();

  if (activeRun) {
    const run = activeRun;
    activeRun = null;
    run.cleanup?.();
    if (run.kind === "video") {
      run.addLog(`Error processing video: ${error.message}`);
      run.resolve({ status: "unexpected_stitching_failure" });
    } else {
      run.addLog(`Error processing screenshots: ${error.message}`);
      run.resolve({ status: "processing_failed" });
    }
  }
}

function postToWorker(
  worker: Worker,
  message: MainToWorkerMessage,
  transfer?: Transferable[],
) {
  if (transfer && transfer.length > 0) {
    worker.postMessage(message, transfer);
  } else {
    worker.postMessage(message);
  }
}

function handleWorkerMessage(event: MessageEvent<WorkerToMainMessage>) {
  const message = event.data;
  switch (message.type) {
    case "init-ok": {
      const pending = pendingInits.get(message.id);
      if (pending) {
        pendingInits.delete(message.id);
        pending.resolve();
      }
      break;
    }
    case "init-error": {
      const pending = pendingInits.get(message.id);
      if (pending) {
        pendingInits.delete(message.id);
        pending.reject(new Error(message.message));
      }
      break;
    }
    case "log": {
      if (activeRun && activeRun.id === message.id) {
        activeRun.addLog(message.message);
      }
      break;
    }
    case "progress": {
      if (activeRun && activeRun.id === message.id) {
        activeRun.updateProgress(message.progress);
      }
      break;
    }
    case "request-frame": {
      const run = activeRun;
      const worker = workerInstance;
      if (!run || run.id !== message.id || run.kind !== "video" || !worker) {
        if (worker) {
          postToWorker(worker, {
            type: "frame-error",
            requestId: message.requestId,
            message: "No active processing run.",
          });
        }
        return;
      }
      void run
        .readFrame(message.time, message.width, message.height)
        .then(({ width, height, buffer }) => {
          if (workerInstance !== worker) return;
          postToWorker(
            worker,
            {
              type: "frame-response",
              requestId: message.requestId,
              width,
              height,
              buffer,
            },
            [buffer],
          );
        })
        .catch((error: unknown) => {
          if (workerInstance !== worker) return;
          postToWorker(worker, {
            type: "frame-error",
            requestId: message.requestId,
            message: error instanceof Error ? error.message : String(error),
            failureCode:
              error instanceof StitchingError ? error.code : undefined,
          });
        });
      break;
    }
    case "request-image-frame": {
      const run = activeRun;
      const worker = workerInstance;
      if (!run || run.id !== message.id || run.kind !== "images" || !worker) {
        if (worker) {
          postToWorker(worker, {
            type: "frame-error",
            requestId: message.requestId,
            message: "No active image processing run.",
          });
        }
        return;
      }
      void run
        .readImageFrame(message.index)
        .then(({ width, height, buffer }) => {
          if (workerInstance !== worker) return;
          postToWorker(
            worker,
            {
              type: "frame-response",
              requestId: message.requestId,
              width,
              height,
              buffer,
            },
            [buffer],
          );
        })
        .catch((error: unknown) => {
          if (workerInstance !== worker) return;
          postToWorker(worker, {
            type: "frame-error",
            requestId: message.requestId,
            message: error instanceof Error ? error.message : String(error),
            failureCode:
              error instanceof StitchingError ? error.code : undefined,
          });
        });
      break;
    }
    case "done": {
      if (
        activeRun &&
        activeRun.id === message.id &&
        activeRun.kind === "video"
      ) {
        const run = activeRun;
        activeRun = null;
        run.cleanup?.();
        run.resolve({
          status: message.status,
          failureReason: message.failureReason,
          width: message.width,
          height: message.height,
          rgbaBuffer: message.rgbaBuffer,
          pngDataUrl: message.pngDataUrl,
        });
      }
      break;
    }
    case "done-images": {
      if (
        activeRun &&
        activeRun.id === message.id &&
        activeRun.kind === "images"
      ) {
        const run = activeRun;
        activeRun = null;
        run.cleanup?.();
        run.resolve({
          status: message.status,
          width: message.width,
          height: message.height,
          rgbaBuffer: message.rgbaBuffer,
          pngDataUrl: message.pngDataUrl,
        });
      }
      break;
    }
  }
}

function getOrCreateWorker(): Worker {
  if (!workerInstance) {
    const worker = workerFactory();
    worker.onmessage = handleWorkerMessage;
    worker.onerror = (event) => {
      const msg =
        typeof event?.message === "string" && event.message
          ? event.message
          : "OpenCV worker error.";
      resetWorker(msg);
    };
    worker.onmessageerror = () => {
      resetWorker("Failed to deserialize OpenCV worker message.");
    };
    workerInstance = worker;
  }
  return workerInstance;
}

export function initWorkerOpenCV(): Promise<void> {
  if (initPromise) {
    return initPromise;
  }
  const worker = getOrCreateWorker();
  const id = nextMessageId++;
  initPromise = new Promise<void>((resolve, reject) => {
    pendingInits.set(id, { resolve, reject });
    postToWorker(worker, { type: "init", id });
  }).catch((error) => {
    initPromise = null;
    throw error;
  });
  return initPromise;
}

export async function runWorkerPipeline(options: {
  videoInfo: VideoInfo;
  algorithm: StitchAlgorithm;
  isLikelyIOS: boolean;
  encodePngInWorker?: boolean;
  readFrame: (
    time: number,
    width: number,
    height: number,
  ) => Promise<{ width: number; height: number; buffer: ArrayBuffer }>;
  addLog: (message: string) => void;
  updateProgress: (progress: number) => void;
  signal?: AbortSignal;
}): Promise<WorkerRunResult> {
  throwIfAborted(options.signal);
  await initWorkerOpenCV();
  throwIfAborted(options.signal);
  const worker = getOrCreateWorker();

  if (activeRun) {
    cancelWorkerRun();
  }

  const id = nextMessageId++;
  return new Promise<WorkerRunResult>((resolve, reject) => {
    const signal = options.signal;
    const onAbort = () => {
      if (activeRun && activeRun.id === id) {
        activeRun = null;
        cleanup();
        if (workerInstance) {
          postToWorker(workerInstance, { type: "cancel", id });
        }
        reject(createAbortError());
      }
    };
    const cleanup = () => {
      signal?.removeEventListener("abort", onAbort);
    };
    if (signal?.aborted) {
      reject(createAbortError());
      return;
    }
    signal?.addEventListener("abort", onAbort, { once: true });

    activeRun = {
      kind: "video",
      id,
      readFrame: options.readFrame,
      addLog: options.addLog,
      updateProgress: options.updateProgress,
      resolve,
      reject,
      cleanup,
    };
    postToWorker(worker, {
      type: "start",
      id,
      videoInfo: options.videoInfo,
      algorithm: options.algorithm,
      isLikelyIOS: options.isLikelyIOS,
      encodePngInWorker: options.encodePngInWorker ?? true,
    });
  });
}

export async function runWorkerImagesPipeline(options: {
  frameCount: number;
  isLikelyIOS: boolean;
  encodePngInWorker?: boolean;
  readImageFrame: (
    index: number,
  ) => Promise<{ width: number; height: number; buffer: ArrayBuffer }>;
  addLog: (message: string) => void;
  updateProgress: (progress: number) => void;
  signal?: AbortSignal;
}): Promise<WorkerImagesRunResult> {
  throwIfAborted(options.signal);
  await initWorkerOpenCV();
  throwIfAborted(options.signal);
  const worker = getOrCreateWorker();

  if (activeRun) {
    cancelWorkerRun();
  }

  const id = nextMessageId++;
  return new Promise<WorkerImagesRunResult>((resolve, reject) => {
    const signal = options.signal;
    const onAbort = () => {
      if (activeRun && activeRun.id === id) {
        activeRun = null;
        cleanup();
        if (workerInstance) {
          postToWorker(workerInstance, { type: "cancel", id });
        }
        reject(createAbortError());
      }
    };
    const cleanup = () => {
      signal?.removeEventListener("abort", onAbort);
    };
    if (signal?.aborted) {
      reject(createAbortError());
      return;
    }
    signal?.addEventListener("abort", onAbort, { once: true });

    activeRun = {
      kind: "images",
      id,
      readImageFrame: options.readImageFrame,
      addLog: options.addLog,
      updateProgress: options.updateProgress,
      resolve,
      reject,
      cleanup,
    };
    postToWorker(worker, {
      type: "start-images",
      id,
      frameCount: options.frameCount,
      isLikelyIOS: options.isLikelyIOS,
      encodePngInWorker: options.encodePngInWorker ?? true,
    });
  });
}

export function cancelWorkerRun(): void {
  if (!activeRun) return;
  const run = activeRun;
  activeRun = null;
  run.cleanup?.();
  if (workerInstance) {
    postToWorker(workerInstance, { type: "cancel", id: run.id });
  }
  if (run.kind === "video") {
    run.resolve({ status: "unexpected_stitching_failure" });
  } else {
    run.resolve({ status: "processing_failed" });
  }
}

/** Test-only hooks for injecting mock Workers and resetting singleton state. */
export function __setWorkerFactoryForTests(factory?: WorkerFactory): void {
  resetWorker("Worker factory reset for tests.");
  workerFactory = factory ?? defaultWorkerFactory;
}
