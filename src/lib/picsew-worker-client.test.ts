import { afterEach, describe, expect, it, vi } from "vitest";
import {
  __setWorkerFactoryForTests,
  cancelWorkerRun,
  initWorkerOpenCV,
  runWorkerImagesPipeline,
  runWorkerPipeline,
} from "./picsew-worker-client";
import type {
  MainToWorkerMessage,
  WorkerToMainMessage,
} from "./picsew-worker-protocol";
import { StitchingError } from "./stitching-errors";

class MockWorker {
  onmessage: ((event: MessageEvent<WorkerToMainMessage>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;
  terminated = false;
  posted: Array<{ message: MainToWorkerMessage; transfer?: Transferable[] }> =
    [];
  onPostMessage?: (
    message: MainToWorkerMessage,
    transfer?: Transferable[],
  ) => void;

  postMessage(message: MainToWorkerMessage, transfer?: Transferable[]) {
    this.posted.push({ message, transfer });
    this.onPostMessage?.(message, transfer);
  }

  emit(message: WorkerToMainMessage) {
    this.onmessage?.({ data: message } as MessageEvent<WorkerToMainMessage>);
  }

  emitError(message: string) {
    this.onerror?.({ message } as ErrorEvent);
  }

  terminate() {
    this.terminated = true;
  }
}

afterEach(() => {
  __setWorkerFactoryForTests(undefined);
  vi.restoreAllMocks();
});

describe("picsew-worker-client", () => {
  it("initializes OpenCV inside the worker and caches readiness", async () => {
    const mockWorker = new MockWorker();
    mockWorker.onPostMessage = (msg) => {
      if (msg.type === "init") {
        queueMicrotask(() => mockWorker.emit({ type: "init-ok", id: msg.id }));
      }
    };
    const factory = vi.fn(() => mockWorker as unknown as Worker);
    __setWorkerFactoryForTests(factory);

    await initWorkerOpenCV();
    await initWorkerOpenCV();

    expect(factory).toHaveBeenCalledTimes(1);
    expect(
      mockWorker.posted.filter((p) => p.message.type === "init"),
    ).toHaveLength(1);
  });

  it("retries initialization after an init-error failure", async () => {
    const mockWorker = new MockWorker();
    let attempts = 0;
    mockWorker.onPostMessage = (msg) => {
      if (msg.type === "init") {
        attempts++;
        queueMicrotask(() => {
          if (attempts === 1) {
            mockWorker.emit({
              type: "init-error",
              id: msg.id,
              message: "WASM failed",
            });
          } else {
            mockWorker.emit({ type: "init-ok", id: msg.id });
          }
        });
      }
    };
    __setWorkerFactoryForTests(() => mockWorker as unknown as Worker);

    await expect(initWorkerOpenCV()).rejects.toThrow("WASM failed");
    await expect(initWorkerOpenCV()).resolves.toBeUndefined();
    expect(attempts).toBe(2);
  });

  it("streams logs/progress and transfers frame ArrayBuffers to the worker", async () => {
    const mockWorker = new MockWorker();
    const frameBuffer = new Uint8ClampedArray([1, 2, 3, 255]).buffer;
    const logs: string[] = [];
    const progresses: number[] = [];

    mockWorker.onPostMessage = (msg) => {
      if (msg.type === "init") {
        queueMicrotask(() => mockWorker.emit({ type: "init-ok", id: msg.id }));
      } else if (msg.type === "start") {
        queueMicrotask(() => {
          mockWorker.emit({
            type: "log",
            id: msg.id,
            message: "OpenCV.js runtime ready.",
          });
          mockWorker.emit({ type: "progress", id: msg.id, progress: 10 });
          mockWorker.emit({
            type: "request-frame",
            id: msg.id,
            requestId: 99,
            time: 0.5,
            width: 1,
            height: 1,
          });
        });
      } else if (msg.type === "frame-response") {
        const startMsg = mockWorker.posted.find(
          (
            p,
          ): p is {
            message: Extract<MainToWorkerMessage, { type: "start" }>;
            transfer?: Transferable[];
          } => p.message.type === "start",
        )!;
        const startId = startMsg.message.id;
        queueMicrotask(() => {
          mockWorker.emit({ type: "progress", id: startId, progress: 100 });
          mockWorker.emit({
            type: "done",
            id: startId,
            status: "success",
            width: 1,
            height: 1,
            pngDataUrl: "data:image/png;base64,AAAA",
          });
        });
      }
    };

    __setWorkerFactoryForTests(() => mockWorker as unknown as Worker);

    const result = await runWorkerPipeline({
      videoInfo: { duration: 1, width: 1, height: 1 },
      algorithm: "v1",
      isLikelyIOS: false,
      readFrame: async () => ({ width: 1, height: 1, buffer: frameBuffer }),
      addLog: (m) => logs.push(m),
      updateProgress: (p) => progresses.push(p),
    });

    expect(result).toEqual({
      status: "success",
      width: 1,
      height: 1,
      rgbaBuffer: undefined,
      pngDataUrl: "data:image/png;base64,AAAA",
    });
    expect(logs).toEqual(["OpenCV.js runtime ready."]);
    expect(progresses).toEqual([10, 100]);

    const frameMsg = mockWorker.posted.find(
      (p) => p.message.type === "frame-response",
    );
    expect(frameMsg).toBeDefined();
    expect(frameMsg?.transfer).toEqual([frameBuffer]);
  });

  it("cancels an active run cleanly and stays ready for the next run", async () => {
    const mockWorker = new MockWorker();
    let runCount = 0;

    mockWorker.onPostMessage = (msg) => {
      if (msg.type === "init") {
        queueMicrotask(() => mockWorker.emit({ type: "init-ok", id: msg.id }));
      } else if (msg.type === "start") {
        runCount++;
        if (runCount === 1) {
          queueMicrotask(() => cancelWorkerRun());
        } else if (runCount === 2) {
          queueMicrotask(() => {
            mockWorker.emit({
              type: "done",
              id: msg.id,
              status: "insufficient_frames",
            });
          });
        }
      }
    };

    __setWorkerFactoryForTests(() => mockWorker as unknown as Worker);

    const firstRun = await runWorkerPipeline({
      videoInfo: { duration: 2, width: 10, height: 10 },
      algorithm: "v1",
      isLikelyIOS: false,
      readFrame: async () => ({
        width: 10,
        height: 10,
        buffer: new ArrayBuffer(400),
      }),
      addLog: () => {},
      updateProgress: () => {},
    });

    expect(firstRun).toEqual({ status: "unexpected_stitching_failure" });
    expect(mockWorker.posted.some((p) => p.message.type === "cancel")).toBe(
      true,
    );

    const secondRun = await runWorkerPipeline({
      videoInfo: { duration: 0, width: 10, height: 10 },
      algorithm: "v1",
      isLikelyIOS: false,
      readFrame: async () => ({
        width: 10,
        height: 10,
        buffer: new ArrayBuffer(400),
      }),
      addLog: () => {},
      updateProgress: () => {},
    });
    expect(secondRun.status).toBe("insufficient_frames");
  });

  it("recovers from a worker crash by terminating and recreating the worker on retry", async () => {
    const workers: MockWorker[] = [];
    __setWorkerFactoryForTests(() => {
      const w = new MockWorker();
      const index = workers.length;
      workers.push(w);
      w.onPostMessage = (msg) => {
        if (msg.type === "init") {
          queueMicrotask(() => w.emit({ type: "init-ok", id: msg.id }));
        } else if (msg.type === "start") {
          queueMicrotask(() => {
            if (index === 0) {
              w.emitError("OOM crash");
            } else {
              w.emit({
                type: "done",
                id: msg.id,
                status: "success",
                width: 2,
                height: 2,
                pngDataUrl: "data:image/png;base64,BBBB",
              });
            }
          });
        }
      };
      return w as unknown as Worker;
    });

    const first = await runWorkerPipeline({
      videoInfo: { duration: 2, width: 2, height: 2 },
      algorithm: "v1",
      isLikelyIOS: false,
      readFrame: async () => ({
        width: 2,
        height: 2,
        buffer: new ArrayBuffer(16),
      }),
      addLog: () => {},
      updateProgress: () => {},
    });
    expect(first.status).toBe("unexpected_stitching_failure");
    expect(workers[0]?.terminated).toBe(true);

    const retry = await runWorkerPipeline({
      videoInfo: { duration: 2, width: 2, height: 2 },
      algorithm: "v1",
      isLikelyIOS: false,
      readFrame: async () => ({
        width: 2,
        height: 2,
        buffer: new ArrayBuffer(16),
      }),
      addLog: () => {},
      updateProgress: () => {},
    });
    expect(retry.status).toBe("success");
    expect(retry.pngDataUrl).toBe("data:image/png;base64,BBBB");
    expect(workers).toHaveLength(2);
  });

  it("forwards StitchingError failureCode when readFrame rejects", async () => {
    const mockWorker = new MockWorker();
    mockWorker.onPostMessage = (msg) => {
      if (msg.type === "init") {
        queueMicrotask(() => mockWorker.emit({ type: "init-ok", id: msg.id }));
      } else if (msg.type === "start") {
        queueMicrotask(() => {
          mockWorker.emit({
            type: "request-frame",
            id: msg.id,
            requestId: 7,
            time: 0,
            width: 10,
            height: 10,
          });
        });
      } else if (msg.type === "frame-error") {
        const startMsg = mockWorker.posted.find(
          (
            p,
          ): p is {
            message: Extract<MainToWorkerMessage, { type: "start" }>;
          } => p.message.type === "start",
        )!;
        queueMicrotask(() => {
          mockWorker.emit({
            type: "done",
            id: startMsg.message.id,
            status: msg.failureCode ?? "unexpected_stitching_failure",
          });
        });
      }
    };
    __setWorkerFactoryForTests(() => mockWorker as unknown as Worker);

    const result = await runWorkerPipeline({
      videoInfo: { duration: 1, width: 10, height: 10 },
      algorithm: "v1",
      isLikelyIOS: false,
      readFrame: async () => {
        throw new StitchingError("media_decode_failed", "Seek timed out");
      },
      addLog: () => {},
      updateProgress: () => {},
    });

    expect(result.status).toBe("media_decode_failed");
    const frameError = mockWorker.posted.find(
      (p) => p.message.type === "frame-error",
    );
    expect(frameError?.message).toMatchObject({
      type: "frame-error",
      requestId: 7,
      message: "Seek timed out",
      failureCode: "media_decode_failed",
    });
  });

  it("aborts an active worker run with AbortError when signal aborts", async () => {
    const mockWorker = new MockWorker();
    const controller = new AbortController();

    mockWorker.onPostMessage = (msg) => {
      if (msg.type === "init") {
        queueMicrotask(() => mockWorker.emit({ type: "init-ok", id: msg.id }));
      } else if (msg.type === "start") {
        queueMicrotask(() => controller.abort());
      }
    };
    __setWorkerFactoryForTests(() => mockWorker as unknown as Worker);

    await expect(
      runWorkerPipeline({
        videoInfo: { duration: 2, width: 10, height: 10 },
        algorithm: "v1",
        isLikelyIOS: false,
        readFrame: async () => ({
          width: 10,
          height: 10,
          buffer: new ArrayBuffer(400),
        }),
        addLog: () => {},
        updateProgress: () => {},
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });

    expect(mockWorker.posted.some((p) => p.message.type === "cancel")).toBe(
      true,
    );
  });

  it("streams image frames for static screenshot stitching and returns encoded PNG dimensions", async () => {
    const mockWorker = new MockWorker();
    const logs: string[] = [];
    const progress: number[] = [];
    const requestedIndices: number[] = [];

    mockWorker.onPostMessage = (msg) => {
      if (msg.type === "init") {
        queueMicrotask(() => mockWorker.emit({ type: "init-ok", id: msg.id }));
      } else if (msg.type === "start-images") {
        queueMicrotask(() => {
          mockWorker.emit({ type: "log", id: msg.id, message: "ready" });
          mockWorker.emit({ type: "progress", id: msg.id, progress: 25 });
          mockWorker.emit({
            type: "request-image-frame",
            id: msg.id,
            requestId: 11,
            index: 0,
          });
        });
      } else if (msg.type === "frame-response") {
        const startMsg = mockWorker.posted.find(
          (
            p,
          ): p is {
            message: Extract<MainToWorkerMessage, { type: "start-images" }>;
          } => p.message.type === "start-images",
        )!;
        queueMicrotask(() => {
          mockWorker.emit({
            type: "done-images",
            id: startMsg.message.id,
            status: "success",
            width: 320,
            height: 960,
            pngDataUrl: "data:image/png;base64,ZmFrZQ==",
          });
        });
      }
    };
    __setWorkerFactoryForTests(() => mockWorker as unknown as Worker);

    const result = await runWorkerImagesPipeline({
      frameCount: 2,
      isLikelyIOS: false,
      readImageFrame: async (index) => {
        requestedIndices.push(index);
        return {
          width: 320,
          height: 600,
          buffer: new ArrayBuffer(320 * 600 * 4),
        };
      },
      addLog: (msg) => logs.push(msg),
      updateProgress: (value) => progress.push(value),
    });

    expect(requestedIndices).toEqual([0]);
    expect(logs).toEqual(["ready"]);
    expect(progress).toEqual([25]);
    expect(result).toEqual({
      status: "success",
      width: 320,
      height: 960,
      pngDataUrl: "data:image/png;base64,ZmFrZQ==",
    });
  });

  it("propagates non-success static image stitching statuses such as unreliable_overlap", async () => {
    const mockWorker = new MockWorker();
    mockWorker.onPostMessage = (msg) => {
      if (msg.type === "init") {
        queueMicrotask(() => mockWorker.emit({ type: "init-ok", id: msg.id }));
      } else if (msg.type === "start-images") {
        queueMicrotask(() => {
          mockWorker.emit({
            type: "done-images",
            id: msg.id,
            status: "unreliable_overlap",
          });
        });
      }
    };
    __setWorkerFactoryForTests(() => mockWorker as unknown as Worker);

    const result = await runWorkerImagesPipeline({
      frameCount: 2,
      isLikelyIOS: false,
      readImageFrame: async () => ({
        width: 100,
        height: 100,
        buffer: new ArrayBuffer(100 * 100 * 4),
      }),
      addLog: () => {},
      updateProgress: () => {},
    });

    expect(result).toEqual({ status: "unreliable_overlap" });
  });

  it("aborts an active static image worker run with AbortError when signal aborts", async () => {
    const mockWorker = new MockWorker();
    const controller = new AbortController();

    mockWorker.onPostMessage = (msg) => {
      if (msg.type === "init") {
        queueMicrotask(() => mockWorker.emit({ type: "init-ok", id: msg.id }));
      } else if (msg.type === "start-images") {
        queueMicrotask(() => controller.abort());
      }
    };
    __setWorkerFactoryForTests(() => mockWorker as unknown as Worker);

    await expect(
      runWorkerImagesPipeline({
        frameCount: 3,
        isLikelyIOS: false,
        readImageFrame: async () => ({
          width: 10,
          height: 10,
          buffer: new ArrayBuffer(400),
        }),
        addLog: () => {},
        updateProgress: () => {},
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });

    expect(mockWorker.posted.some((p) => p.message.type === "cancel")).toBe(
      true,
    );
  });
});
