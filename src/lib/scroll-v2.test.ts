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
  expect(result.status).toBe("processing_failed");
  expect(result.logs.join("\n")).toContain("Unverified full-resolution seam");
  expect(result.output).toBeUndefined();
});
