import { afterEach, expect, it, vi } from "vitest";
import { getOpenCV } from "./opencv";
import { processVideo } from "./picsew";

// Vitest wraps the package's exported Promise as a module namespace.
vi.mock("./opencv", async () => {
  const { createRequire } = await import("node:module");
  const ready = createRequire(import.meta.url)("@techstark/opencv-js");
  return { getOpenCV: () => ready };
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// Feed deterministic document pixels through real OpenCV. Only the browser
// video seek and canvas I/O are simulated. No floating button is present.
async function stitch(
  footer: "changing" | "settles" | "cut" | "fast" | "blank",
) {
  const width = 120,
    height = 240,
    count = 18,
    step = footer === "fast" ? 76 : 16;
  const document = new Uint8Array(width * (height + count * step));
  let seed = 17;
  for (let i = 0; i < document.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    document[i] = seed >>> 24;
  }
  let index = 0;
  const video = Object.assign(new EventTarget(), {
    readyState: 1,
    videoWidth: width,
    videoHeight: height,
    duration: count / 6,
    pause: vi.fn(),
  });
  Object.defineProperty(video, "currentTime", {
    set(time: number) {
      index = Math.round(time * 6);
      video.dispatchEvent(new Event("seeked"));
    },
  });
  let firstRead = true;
  function getImageData() {
    if (footer === "blank" && firstRead) {
      firstRead = false;
      return { width, height, data: new Uint8ClampedArray(width * height * 4) };
    }
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    const cut = footer === "cut" && index === count - 1;
    for (let y = 20; y < height - 20; y++)
      for (let x = 0; x < width; x++) {
        const value = document[(y + step * index) * width + x]!;
        data.fill(
          cut ? 255 - value : value,
          4 * (y * width + x),
          4 * (y * width + x) + 3,
        );
      }
    // An isolated changing patch outside the scrolling area trips the
    // outside-motion filter. A settled footer retains the final endpoint.
    const phase = footer === "settles" ? Math.min(index, 10) : index;
    data.fill(
      (phase % 4) * 70,
      4 * width * (height - 10),
      4 * width * (height - 5),
    );
    return { width, height, data };
  }
  vi.stubGlobal("HTMLMediaElement", { HAVE_METADATA: 1 });
  vi.stubGlobal("document", {
    createElement: () => ({
      getContext: () => ({
        drawImage: vi.fn(),
        clearRect: vi.fn(),
        getImageData,
      }),
    }),
  });
  const cv = await getOpenCV();
  let output: Uint8Array = new Uint8Array();
  vi.spyOn(cv, "imshow").mockImplementation((_, mat) => {
    output = new Uint8Array(mat.data);
  });
  const logs: string[] = [];
  const status = await processVideo(
    video as unknown as HTMLVideoElement,
    (s) => logs.push(s),
    {} as HTMLCanvasElement,
    vi.fn(),
  );
  expect(status, logs.join("\n")).toBe("success");
  return { output, document, width, height, travel: step * (count - 1), logs };
}

it.each(["changing", "settles", "fast", "blank"] as const)(
  "keeps the entire scrolling document with footer mode %s",
  async (footer) => {
    const { output, document, width, height, travel, logs } =
      await stitch(footer);
    expect(output.length, logs.join("\n")).toBe(width * (height + travel) * 4);
    const body = output
      .filter((_, i) => i % 4 === 0)
      .subarray(20 * width, (height + travel - 20) * width);
    expect(body).toEqual(
      document.subarray(20 * width, (height + travel - 20) * width),
    );
  },
);

it("does not restore a filtered tail across a scene cut", async () => {
  const { output, width, height, logs } = await stitch("cut");
  expect(output.length, logs.join("\n")).toBe(width * height * 4);
});
