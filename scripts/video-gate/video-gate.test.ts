import { existsSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  checkScrollSampleBand,
  compareDocumentStrip,
  detectArrowRows,
  documentSizes,
  evaluateOverlayRgba,
  scrollSamples,
  tracks,
  verifyOrientationFrame,
} from "../../e2e/document-tracks";
import { recordingPath, retainedVideos } from "../../e2e/video-fixtures";
import type { FrameRgba, FrameSource } from "../../src/lib/frame-source";
import { processFrameSource } from "../../src/lib/picsew";
import {
  assertFfmpegAvailable,
  createFfmpegFrameSource,
  decodeImageRgba,
  probeVideo,
} from "./ffmpeg-frame-source";

vi.mock("../../src/lib/opencv", async () => {
  const { createRequire } = await import("node:module");
  const ready = createRequire(import.meta.url)("@techstark/opencv-js");
  return { getOpenCV: () => ready };
});

type AlgorithmVersion = "v1" | "v2";
const versions: readonly AlgorithmVersion[] =
  process.env.PICSEW_VIDEO_REVERSE === "1" ? ["v2", "v1"] : ["v1", "v2"];

const OVERLAY_KINDS = ["fixed", "white", "dark", "clean", "glass"] as const;
const OVERLAY_CODECS = ["webm", "mp4"] as const;
const ORIENTATION_FILE = "fixtures/media-orientation/red-top-blue-bottom.mp4";
const FRAME_RATE = 6;
const MAX_EXTRACT_FRAMES = 480;

// demo3.mp4 uniquely has dts_shift=1160 across 2 GOPs and a RASL_R leading frame
// at pts=4791 (7.9850s) containing a real 1px iOS @3x sub-pixel layout snap.
// Under strict pts <= t FFmpeg decoding both V1 and V2 select pts=4791 and stitch
// exact height 7569 (tail offset 4947, MAE ~0.01). Keep browser E2E oracles in
// e2e/document-tracks.ts untouched at [1206, 7568] / 4946.
const FFMPEG_DOCUMENT_SIZE_OVERRIDES: Readonly<
  Record<string, [number, number]>
> = {
  "demo3.mp4": [1206, 7569],
};
const FFMPEG_TRACK_TAIL_OFFSET_OVERRIDES: Readonly<
  Record<string, { tick: number; offset: number }>
> = {
  "demo3.mp4": { tick: 117, offset: 4947 },
};

const retained = retainedVideos();
const verified = new Set<string>();
const timings: Array<{
  version: string;
  file: string;
  ms: number;
  rssMiB: number;
}> = [];

function recordTiming(version: string, file: string, startMs: number) {
  const ms = Math.round(performance.now() - startMs);
  const rssMiB = Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1));
  timings.push({ version, file, ms, rssMiB });
  console.log(`[video-gate] ${version} ${file}: ${ms}ms (RSS ${rssMiB} MiB)`);
}

function computePreloadTimes(fileName: string, duration: number): number[] {
  const times: number[] = [];
  const v1Count = Math.min(
    Math.floor(duration * FRAME_RATE),
    MAX_EXTRACT_FRAMES,
  );
  for (let i = 0; i < v1Count; i++) {
    times.push(i / FRAME_RATE);
  }
  const v2Count = Math.max(
    1,
    Math.min(MAX_EXTRACT_FRAMES, Math.ceil(duration * FRAME_RATE)),
  );
  const stride = Math.max(1 / FRAME_RATE, duration / v2Count);
  for (let i = 0; i < v2Count; i++) {
    times.push(i * stride);
  }
  times.push(Math.max(0, duration - 0.001));

  const track = tracks[fileName];
  if (track) {
    for (const [tick] of track.samples) {
      times.push(tick / 12);
    }
  }
  const samples = scrollSamples[fileName];
  if (samples) {
    for (const [t] of samples) {
      times.push(t);
    }
  }
  if (fileName.endsWith("floating-arrow-2026-10-01.mp4")) {
    times.push(0.5);
  }
  return times;
}

async function verifyDocumentHeadless(
  source: FrameSource,
  actual: FrameRgba,
  fileName: string,
) {
  const track = tracks[fileName];
  if (!track) {
    throw new Error(`Missing source oracle for ${fileName}`);
  }
  const margin = actual.width < 1100 ? 2 : 0;
  let covered = 0;
  let blocks = 0;
  const errors: Array<{ tick: number; row: number; mae: number }> = [];

  for (const [i, [tick, offset]] of track.samples.entries()) {
    const tailOverride = FFMPEG_TRACK_TAIL_OFFSET_OVERRIDES[fileName];
    const effectiveOffset =
      i === track.samples.length - 1 && tailOverride?.tick === tick
        ? tailOverride.offset
        : offset;
    const ref = await source.readFrameRgba(
      tick / 12,
      source.width,
      source.height,
    );
    const start = i === 0 ? 0 : track.top;
    const end = i === track.samples.length - 1 ? ref.height : track.bottom;
    if (start + effectiveOffset > covered) {
      throw new Error(`Unverified document gap at ${covered} in ${fileName}`);
    }
    covered = end + effectiveOffset;
    const stripErrors = compareDocumentStrip(ref, actual, {
      tick,
      start,
      end,
      offset: effectiveOffset,
      margin,
    });
    blocks += stripErrors.length;
    errors.push(...stripErrors);
  }
  if (covered !== actual.height) {
    throw new Error(
      `Tail mismatch in ${fileName}: checked ${covered} of ${actual.height} rows`,
    );
  }
  const worst = errors.sort((a, b) => b.mae - a.mae).slice(0, 5);
  if (!blocks || worst[0]!.mae >= 7) {
    throw new Error(
      `${fileName} failed source coverage: ${JSON.stringify({ covered, blocks, worst })}`,
    );
  }
  return { covered, blocks, worst };
}

let overlayOracle: FrameRgba;

beforeAll(async () => {
  assertFfmpegAvailable();
  overlayOracle = await decodeImageRgba(
    path.resolve("fixtures/floating-overlay/document.png"),
  );
});

afterAll(() => {
  const expected = new Set(
    [...retained].flatMap((name) =>
      name === ORIENTATION_FILE
        ? [`orientation:${name}`]
        : [`v1:${name}`, `v2:${name}`],
    ),
  );
  const missing = [...expected].filter((entry) => !verified.has(entry));
  console.log(
    `[video-gate] Summary (${versions.join(" -> ")}): ${verified.size}/${expected.size} checks, ${retained.size} retained videos.`,
  );
  for (const version of versions) {
    const rows = timings.filter((t) => t.version === version);
    if (!rows.length) continue;
    const totalMs = rows.reduce((sum, r) => sum + r.ms, 0);
    const peakRss = Math.max(...rows.map((r) => r.rssMiB));
    console.log(
      `[video-gate] ${version} total: ${(totalMs / 1000).toFixed(2)}s, peak RSS: ${peakRss.toFixed(1)} MiB (${rows.length} runs)`,
    );
  }
  expect(
    missing,
    `Video gate failed. Unverified recordings: ${missing.join(", ")}`,
  ).toEqual([]);
});

describe("browser-free video regression gate", () => {
  it("decodes orientation fixture red above blue across 6 frames", async () => {
    const filePath = path.resolve(ORIENTATION_FILE);
    expect(existsSync(filePath), `Missing ${ORIENTATION_FILE}`).toBe(true);
    const startMs = performance.now();
    const source = createFfmpegFrameSource(filePath, {
      preloadTimes: [0.5 / 6, 1.5 / 6, 2.5 / 6, 3.5 / 6, 4.5 / 6, 5.5 / 6],
    });
    try {
      expect(source.width).toBe(32);
      expect(source.height).toBe(48);
      for (let frameIndex = 0; frameIndex < 6; frameIndex++) {
        const frame = await source.readFrameRgba(
          (frameIndex + 0.5) / 6,
          source.width,
          source.height,
        );
        expect(
          verifyOrientationFrame(frame),
          `Orientation check failed at frame ${frameIndex}`,
        ).toBe(true);
      }
      verified.add(`orientation:${ORIENTATION_FILE}`);
      recordTiming("orientation", ORIENTATION_FILE, startMs);
    } finally {
      source.close?.();
    }
  });

  for (const codec of OVERLAY_CODECS) {
    for (const kind of OVERLAY_KINDS) {
      const fileName = `fixtures/floating-overlay/${kind}.${codec}`;
      describe(fileName, () => {
        let source: FrameSource | undefined;

        beforeAll(() => {
          const filePath = path.resolve(fileName);
          expect(existsSync(filePath), `Missing fixture: ${fileName}`).toBe(
            true,
          );
          const meta = probeVideo(filePath);
          source = createFfmpegFrameSource(filePath, {
            preloadTimes: computePreloadTimes(fileName, meta.duration),
          });
        });

        afterAll(() => {
          source?.close?.();
          source = undefined;
        });

        for (const version of versions) {
          it(`${version} ${fileName} preserves known document and moving arrows`, async () => {
            expect(source).toBeDefined();
            const startMs = performance.now();
            const logs: string[] = [];
            const result = await processFrameSource(source!, {
              algorithm: version,
              useIosMemoryMode: false,
              addLog: (msg) => logs.push(msg),
            });
            expect(result.status, logs.join("\n")).toBe("success");
            expect(result.frame).toBeDefined();
            const frame = result.frame!;
            const actual: FrameRgba = {
              data: new Uint8ClampedArray(
                frame.data.buffer,
                frame.data.byteOffset,
                frame.data.byteLength,
              ),
              width: frame.width,
              height: frame.height,
            };
            const evalResult = evaluateOverlayRgba(actual, overlayOracle, kind);
            expect(
              logs.filter((line) => line.includes("Error processing")),
            ).toEqual([]);
            expect(logs.includes("Web algorithm V2")).toBe(version === "v2");
            expect(evalResult.width).toBe(480);
            expect(evalResult.height).toBe(1400);
            expect(evalResult.pinkBands).toHaveLength(kind === "fixed" ? 1 : 0);
            expect(evalResult.greenBands).toHaveLength(4);
            for (const [i, y] of evalResult.greenBands.entries()) {
              expect(Math.abs(y - (232 + i * 280))).toBeLessThanOrEqual(2);
            }
            for (const error of evalResult.patchErrors) {
              expect(error).toBeLessThan(7);
            }
            for (const error of evalResult.repairedBandErrors) {
              expect(error).toBeLessThan(7);
            }
            expect(evalResult.documentError).toBeLessThan(7);
            verified.add(`${version}:${fileName}`);
            recordTiming(version, fileName, startMs);
          });
        }
      });
    }
  }

  const registeredRecordings = [
    ...Object.keys(documentSizes),
    ...Object.keys(scrollSamples).filter((name) => !documentSizes[name]),
  ].filter((name) => retained.has(name));

  for (const fileName of registeredRecordings) {
    const samples = scrollSamples[fileName];
    const check = samples
      ? "preserves continuous text through the footer"
      : "preserves the measured document extent";
    describe(fileName, () => {
      let source: FrameSource | undefined;

      beforeAll(() => {
        const videoPath = recordingPath(fileName);
        expect(
          existsSync(videoPath),
          `Required recording missing: ${fileName}`,
        ).toBe(true);
        const meta = probeVideo(videoPath);
        source = createFfmpegFrameSource(videoPath, {
          preloadTimes: computePreloadTimes(fileName, meta.duration),
        });
      });

      afterAll(() => {
        source?.close?.();
        source = undefined;
      });

      for (const version of versions) {
        it(`${version} ${fileName} ${check}`, async () => {
          expect(source).toBeDefined();
          const startMs = performance.now();
          const logs: string[] = [];
          const result = await processFrameSource(source!, {
            algorithm: version,
            useIosMemoryMode: false,
            addLog: (msg) => logs.push(msg),
          });
          expect(result.status, logs.join("\n")).toBe("success");
          expect(result.frame).toBeDefined();
          const frame = result.frame!;
          expect(frame.width).toBeGreaterThan(100);
          expect(frame.height).toBeGreaterThan(100);
          expect(frame.data[3]!).toBeGreaterThan(0);
          expect(
            logs.filter((line) =>
              /Error processing video|Frame extraction failed|Error: No/.test(
                line,
              ),
            ),
          ).toEqual([]);
          const expected = FFMPEG_DOCUMENT_SIZE_OVERRIDES[fileName] ??
            documentSizes[fileName] ?? [1206, 2622 + samples!.at(-1)![1]];
          expect([frame.width, frame.height], logs.join("\n")).toEqual(
            expected,
          );
          expect(logs.includes("Web algorithm V2")).toBe(version === "v2");

          const actual: FrameRgba = {
            data: new Uint8ClampedArray(
              frame.data.buffer,
              frame.data.byteOffset,
              frame.data.byteLength,
            ),
            width: frame.width,
            height: frame.height,
          };

          if (samples) {
            for (const [i, [time, offset]] of samples.entries()) {
              const ref = await source!.readFrameRgba(
                time,
                source!.width,
                source!.height,
              );
              const err = checkScrollSampleBand(
                ref,
                actual,
                offset,
                i === samples.length - 1,
              );
              expect(err, `${fileName} source band at ${time}s`).toBeLessThan(
                7,
              );
            }
          }

          await verifyDocumentHeadless(source!, actual, fileName);

          let arrowRows: number[] = [];
          if (fileName.endsWith("floating-arrow-2026-10-01.mp4")) {
            const refArrow = await source!.readFrameRgba(
              0.5,
              source!.width,
              source!.height,
            );
            arrowRows = detectArrowRows(refArrow, actual);
          }
          expect(arrowRows).toHaveLength(
            fileName.endsWith("floating-arrow-2026-10-01.mp4") ? 1 : 0,
          );
          expect(arrowRows.every((y) => y > frame.height - 600)).toBe(true);

          verified.add(`${version}:${fileName}`);
          recordTiming(version, fileName, startMs);
        });
      }
    });
  }
});
