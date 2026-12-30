import { afterEach, expect, it, vi } from "vitest";
import { getOpenCV } from "./opencv";
import { processVideo } from "./picsew";

vi.mock("./opencv", async () => {
  const { createRequire } = await import("node:module");
  const ready = createRequire(import.meta.url)("@techstark/opencv-js");
  return { getOpenCV: () => ready };
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const steps = (step: number, n = 18) =>
  Array.from({ length: n }, (_, i) => step * i);
const width = 120,
  height = 240;
async function run(
  positions: readonly number[],
  periodic = false,
  discrete = false,
  corruptReplay = false,
) {
  const documentPixels = new Uint8Array(
    width * (height + Math.max(...positions)),
  );
  let seed = 17;
  for (let i = 0; i < documentPixels.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    documentPixels[i] = seed >>> 24;
  }
  const video = Object.assign(new EventTarget(), {
    readyState: 1,
    videoWidth: width,
    videoHeight: height,
    duration: positions.length / 6,
    pause: vi.fn(),
  });
  const visits = new Map<number, number>();
  let offset = 0;
  Object.defineProperty(video, "currentTime", {
    set(time: number) {
      visits.set(time, (visits.get(time) ?? 0) + 1);
      const index = Math.min(positions.length - 1, time * 6);
      const left = Math.floor(index);
      const a = positions[left]!,
        b = positions[left + 1] ?? a;
      offset = discrete ? a : Math.round(a + (b - a) * (index - left));
      if (corruptReplay && time > 0 && visits.get(time) === 2) offset += 30;
      video.dispatchEvent(new Event("seeked"));
    },
  });
  vi.stubGlobal("HTMLMediaElement", { HAVE_METADATA: 1 });
  vi.stubGlobal("document", {
    createElement: () => ({
      getContext: () => ({
        drawImage: vi.fn(),
        clearRect: vi.fn(),
        getImageData() {
          const data = new Uint8ClampedArray(width * height * 4).fill(255);
          for (let y = 20; y < height - 20; y++)
            for (let x = 0; x < width; x++) {
              const row = periodic && x >= 2 ? (y + offset) % 64 : y + offset;
              const at = 4 * (y * width + x);
              data.fill(documentPixels[row * width + x]!, at, at + 3);
            }
          return { data, width, height };
        },
      }),
    }),
  });
  let output: Uint8Array | undefined;
  vi.spyOn(await getOpenCV(), "imshow").mockImplementation((_, mat) => {
    output = new Uint8Array(mat.data);
  });
  const logs: string[] = [];
  const status = await processVideo(
    video as unknown as HTMLVideoElement,
    (s) => logs.push(s),
    {} as HTMLCanvasElement,
    vi.fn(),
    "v2",
  );
  return { output, status, logs, documentPixels, visits };
}

it.each([
  ["normal", steps(16)],
  ["fast", steps(76)],
  ["very fast with midpoint", steps(136)],
  ["denser equivalent", steps(68, 35)],
  ["one jump", steps(16).map((y, i) => (i > 7 ? y + 128 : y))],
  ["reverse", steps(16).reverse()],
  [
    "return to top",
    [...steps(16, 13), ...steps(16, 12).reverse(), ...steps(16).slice(1)],
  ],
  ["longer than 80s", steps(2, 540)],
] as const)(
  "reconstructs every source row for %s",
  async (_, positions) => {
    const { status, output, logs, documentPixels } = await run(positions);
    expect(status, logs.join("\n")).toBe("success");
    expect(output?.length).toBe(documentPixels.length * 4);
    const body = output!
      .filter((_, i) => i % 4 === 0)
      .slice(20 * width, -20 * width);
    expect(body).toEqual(documentPixels.slice(20 * width, -20 * width));
  },
  30000,
);

it.each([64, 72, 80])(
  "rejects ambiguous 64-row periods with step %i",
  async (step) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await run(steps(step), true);
    expect(result.status).not.toBe("success");
    expect(result.output).toBeUndefined();
  },
);
it("rejects a jump with no recorded overlap", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const result = await run(
    steps(16).map((y, i) => (i > 7 ? y + 320 : y)),
    false,
    true,
  );
  expect(result.status).not.toBe("success");
  expect(result.output).toBeUndefined();
});

it("seeks each selected time only once after analysis", async () => {
  const { status, visits } = await run(steps(16));
  expect(status).toBe("success");
  expect(Math.max(...visits.values())).toBe(2);
});

it("discards partial output when replay disagrees with the trajectory", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const result = await run(steps(16), false, false, true);
  expect(result.status).toBe("unreliable_overlap");
  expect(result.logs.join("\n")).toContain("Unverified full-resolution seam");
  expect(result.output).toBeUndefined();
});

type ScenarioOptions = {
  width?: number;
  height?: number;
  fps?: number;
  sidebarFraction?: number;
  leadingOverlayCount?: number;
  trailingOverlayCount?: number;
  transientIndices?: number[];
  smoothRows?: number;
  floatingButton?: { x: number; y: number; w: number; h: number };
  periodic?: boolean;
  discrete?: boolean;
  corruptReplay?: boolean;
};

async function runScenario(
  positions: readonly number[],
  options: ScenarioOptions = {},
  processor = processVideo,
) {
  const w = options.width ?? 120;
  const h = options.height ?? 240;
  const fps = options.fps ?? 6;
  const maxPos = Math.max(...positions);
  const minPos = Math.min(...positions);
  const docHeight = h + maxPos - Math.min(0, minPos);
  const raw = new Uint8Array(w * docHeight);
  let seed = 17;
  for (let i = 0; i < raw.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    raw[i] = seed >>> 24;
  }
  const documentPixels = new Uint8Array(raw.length);
  const smooth = options.smoothRows ?? 0;
  if (smooth > 0) {
    for (let y = 0; y < docHeight; y++) {
      for (let x = 0; x < w; x++) {
        let sum = 0;
        let count = 0;
        for (let dy = -smooth; dy <= smooth; dy++) {
          const sy = Math.max(0, Math.min(docHeight - 1, y + dy));
          sum += raw[sy * w + x]!;
          count++;
        }
        documentPixels[y * w + x] = Math.round(sum / count);
      }
    }
  } else {
    documentPixels.set(raw);
  }
  const sidebarWidth = options.sidebarFraction
    ? Math.round(w * options.sidebarFraction)
    : 0;
  const transientSet = new Set(options.transientIndices ?? []);
  const leadingEnd = options.leadingOverlayCount ?? 0;
  const trailingStart = options.trailingOverlayCount
    ? positions.length - options.trailingOverlayCount
    : Number.POSITIVE_INFINITY;

  const video = Object.assign(new EventTarget(), {
    readyState: 1,
    videoWidth: w,
    videoHeight: h,
    duration: positions.length / fps,
    pause: vi.fn(),
  });
  const visits = new Map<number, number>();
  let currentOffset = 0;
  let currentTime = 0;
  Object.defineProperty(video, "currentTime", {
    set(time: number) {
      currentTime = time;
      visits.set(time, (visits.get(time) ?? 0) + 1);
      const index = Math.min(positions.length - 1, time * fps);
      const left = Math.floor(index);
      const a = positions[left]!;
      const b = positions[left + 1] ?? a;
      currentOffset = options.discrete
        ? a
        : Math.round(a + (b - a) * (index - left));
      if (options.corruptReplay && time > 0 && visits.get(time) === 2) {
        currentOffset += 30;
      }
      video.dispatchEvent(new Event("seeked"));
    },
  });
  vi.stubGlobal("HTMLMediaElement", { HAVE_METADATA: 1 });
  vi.stubGlobal("document", {
    createElement: () => {
      const canvas = {
        width: w,
        height: h,
        getContext: () => ({
          drawImage: vi.fn(),
          clearRect: vi.fn(),
          getImageData() {
            const cw = canvas.width;
            const ch = canvas.height;
            const data = new Uint8ClampedArray(cw * ch * 4).fill(255);
            const frameIdx = Math.round(currentTime * fps);
            const isSystemOverlay =
              frameIdx < leadingEnd || frameIdx >= trailingStart;
            const isTransient = transientSet.has(frameIdx);
            for (let dy = 0; dy < ch; dy++) {
              const y =
                ch === h ? dy : Math.min(h - 1, Math.floor((dy * h) / ch));
              for (let dx = 0; dx < cw; dx++) {
                const x =
                  cw === w ? dx : Math.min(w - 1, Math.floor((dx * w) / cw));
                const at = 4 * (dy * cw + dx);
                if (isSystemOverlay) {
                  const shade = (x + y) % 16 < 8 ? 20 : 120;
                  data.fill(shade, at, at + 3);
                  continue;
                }
                if (y < 20 || y >= h - 20) continue;
                if (isTransient) {
                  const shade = y % 10 < 5 ? 25 : 220;
                  data.fill(shade, at, at + 3);
                  continue;
                }
                if (x < sidebarWidth) {
                  data.fill(
                    ((y >> 3) + (x >> 2)) % 2 === 0 ? 40 : 210,
                    at,
                    at + 3,
                  );
                  continue;
                }
                const docY = y + currentOffset - Math.min(0, minPos);
                const row =
                  options.periodic && x >= sidebarWidth + 2 ? docY % 64 : docY;
                const safeRow = Math.max(0, Math.min(docHeight - 1, row));
                data.fill(documentPixels[safeRow * w + x]!, at, at + 3);
              }
            }
            if (!isSystemOverlay && options.floatingButton) {
              const { x: bx, y: by, w: bw, h: bh } = options.floatingButton;
              for (let dy = 0; dy < ch; dy++) {
                const y = ch === h ? dy : Math.floor((dy * h) / ch);
                if (y < by || y >= by + bh) continue;
                for (let dx = 0; dx < cw; dx++) {
                  const x = cw === w ? dx : Math.floor((dx * w) / cw);
                  if (x < bx || x >= bx + bw) continue;
                  const at = 4 * (dy * cw + dx);
                  const border =
                    x < bx + 3 ||
                    x >= bx + bw - 3 ||
                    y < by + 3 ||
                    y >= by + bh - 3;
                  const shade = border ? 10 : 250;
                  data[at] = shade;
                  data[at + 1] = shade;
                  data[at + 2] = shade;
                  data[at + 3] = 255;
                }
              }
            }
            return { data, width: cw, height: ch };
          },
        }),
      };
      return canvas;
    },
  });
  let output: Uint8Array | undefined;
  let outputWidth = 0;
  let outputHeight = 0;
  vi.spyOn(await getOpenCV(), "imshow").mockImplementation((_, mat) => {
    output = new Uint8Array(mat.data);
    outputWidth = mat.cols;
    outputHeight = mat.rows;
  });
  const logs: string[] = [];
  let failureReason: string | undefined;
  const status = await processor(
    video as unknown as HTMLVideoElement,
    (s) => logs.push(s),
    {} as HTMLCanvasElement,
    vi.fn(),
    "v2",
    (reason) => {
      failureReason = reason;
    },
  );
  return {
    output,
    outputWidth,
    outputHeight,
    status,
    logs,
    documentPixels,
    sidebarWidth,
    failureReason,
  };
}

it("reconstructs scrolling content alongside a static 35% left desktop sidebar", async () => {
  const positions = steps(20, 16);
  const {
    status,
    output,
    outputWidth,
    outputHeight,
    documentPixels,
    sidebarWidth,
    logs,
  } = await runScenario(positions, {
    width: 200,
    height: 240,
    sidebarFraction: 0.35,
  });
  expect(status, logs.join("\n")).toBe("success");
  expect(outputWidth).toBe(200);
  expect(outputHeight).toBe(240 + Math.max(...positions));
  for (let y = 20; y < outputHeight - 20; y++) {
    for (let x = sidebarWidth; x < 200; x++) {
      expect(output![(y * 200 + x) * 4]).toBe(documentPixels[y * 200 + x]);
    }
  }
}, 30000);

it("trims leading system overlay frames before stitching clean scroll content", async () => {
  const positions = [0, 0, ...steps(16, 16)];
  const { status, output, outputHeight, documentPixels, logs } =
    await runScenario(positions, { leadingOverlayCount: 2 });
  expect(status, logs.join("\n")).toBe("success");
  expect(logs.join("\n")).toContain("Skipped 2 leading overlay frame(s)");
  expect(outputHeight).toBe(240 + 16 * 15);
  const body = output!.filter((_, i) => i % 4 === 0).slice(20 * 120, -20 * 120);
  expect(body).toEqual(documentPixels.slice(20 * 120, -20 * 120));
}, 30000);

it("bridges transient mid-recording occluded frames while preserving continuity", async () => {
  const positions = steps(16, 18);
  const { status, output, outputHeight, documentPixels, logs } =
    await runScenario(positions, { transientIndices: [6, 7] });
  expect(status, logs.join("\n")).toBe("success");
  expect(logs.join("\n")).toContain("Bridged 2 transient frame(s)");
  expect(outputHeight).toBe(240 + Math.max(...positions));
  const body = output!.filter((_, i) => i % 4 === 0).slice(20 * 120, -20 * 120);
  expect(body).toEqual(documentPixels.slice(20 * 120, -20 * 120));
}, 30000);

it("trims a short leading elastic pull-down bounce", async () => {
  const positions = [0, -10, 0, ...steps(16, 16).slice(1)];
  const { status, output, outputHeight, documentPixels, logs } =
    await runScenario(positions);
  expect(status, logs.join("\n")).toBe("success");
  expect(outputHeight).toBe(240 + 16 * 15);
  const body = output!.filter((_, i) => i % 4 === 0).slice(20 * 120, -20 * 120);
  expect(body).toEqual(documentPixels.slice(30 * 120, 30 * 120 + body.length));
}, 30000);

it("recovers a fast flick on a recording longer than 240 seconds via deeper bisection", async () => {
  // 260s at 1Hz (260 entries) so base stride is ~0.542s (capped at 480 frames).
  // Between index 120 and 121 (1s), scroll jumps 1200px (~650px per base stride),
  // requiring depth >= 4 bisection to bring step <= 130px (0.65 * 200).
  const positions: number[] = [];
  for (let i = 0; i < 260; i++) {
    if (i <= 120) positions.push(i * 2);
    else if (i === 121) positions.push(120 * 2 + 1200);
    else positions.push(120 * 2 + 1200 + (i - 121) * 2);
  }
  const { status, output, outputHeight, documentPixels, logs } =
    await runScenario(positions, { fps: 1 });
  expect(status, logs.join("\n")).toBe("success");
  expect(outputHeight).toBe(240 + Math.max(...positions));
  const body = output!.filter((_, i) => i % 4 === 0).slice(20 * 120, -20 * 120);
  expect(body).toEqual(documentPixels.slice(20 * 120, -20 * 120));
}, 60000);

it("accepts wide-lobe smooth content without self-suppressing the main peak", async () => {
  const positions = steps(36, 14);
  const { status, output, outputHeight, documentPixels, logs } =
    await runScenario(positions, { width: 120, height: 480, smoothRows: 6 });
  expect(status, logs.join("\n")).toBe("success");
  expect(outputHeight).toBe(480 + Math.max(...positions));
  const body = output!.filter((_, i) => i % 4 === 0).slice(20 * 120, -20 * 120);
  expect(body).toEqual(documentPixels.slice(20 * 120, -20 * 120));
}, 30000);

it("detects and removes a floating control when a terminal system sheet covers the final 20%", async () => {
  // 12 clean scrolling frames + 3 trailing system-sheet frames = 15 frames at 6fps (2.5s,
  // terminal overlay covers 20% / 0.5s < 1.5s). Use 240x480 so the 24x24 button fits
  // inside floating-overlays.ts's 20% window-size limit after 0.5x dilation.
  const clean = [...steps(24, 10), 216, 216];
  const positions = [...clean, 216, 216, 216];
  const button = { x: 108, y: 320, w: 24, h: 24 };
  const { status, output, outputHeight, documentPixels, logs } =
    await runScenario(positions, {
      width: 240,
      height: 480,
      trailingOverlayCount: 3,
      floatingButton: button,
    });
  expect(status, logs.join("\n")).toBe("success");
  expect(logs.join("\n")).toContain(
    "Stopped at the settled frame before a terminal overlay",
  );
  expect(logs.join("\n"), logs.join("\n")).toContain(
    "Detected 1 stationary floating control region(s)",
  );
  expect(outputHeight).toBe(480 + 216);
  // Early covered pixels in the output at y=220..244 must be recovered from later clean frames.
  let maxErr = 0;
  for (let y = button.y; y < button.y + button.h; y++) {
    for (let x = button.x; x < button.x + button.w; x++) {
      const err = Math.abs(
        output![(y * 240 + x) * 4]! - documentPixels[y * 240 + x]!,
      );
      if (err > maxErr) maxErr = err;
    }
  }
  expect(maxErr).toBe(0);
}, 30000);

it("reports structured failure reasons for periodic, missing-overlap, and seam failures", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const periodic = await runScenario(steps(64), { periodic: true });
  expect(periodic.status).toBe("unreliable_overlap");
  expect(periodic.failureReason).toBe("ambiguous_periodic_content");

  const gap = await runScenario(
    steps(16).map((y, i) => (i > 7 ? y + 320 : y)),
    { discrete: true },
  );
  expect(gap.status).toBe("unreliable_overlap");
  expect(gap.failureReason).toBe("unverified_overlap");

  const seam = await runScenario(steps(16), { corruptReplay: true });
  expect(seam.status).toBe("unreliable_overlap");
  expect(seam.failureReason).toBe("seam_verification_failed");
}, 30000);

it("handles a sub-pixel trailing step when iOS decodeScale is below 1", async () => {
  vi.resetModules();
  vi.stubGlobal("navigator", {
    userAgent: "iPhone",
    platform: "iPhone",
    maxTouchPoints: 5,
  });
  const { processVideo: iosProcessVideo } = await import("./picsew");
  const positions = [...steps(20, 8), 141]; // 1px trailing step * (1536/1600) = 0.96px
  const { status, logs, outputWidth } = await runScenario(
    positions,
    { width: 1600, height: 240 },
    iosProcessVideo,
  );
  expect(status, logs.join("\n")).toBe("success");
  expect(outputWidth).toBe(1536);
}, 30000);
