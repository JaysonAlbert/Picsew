import type { Locator } from "@playwright/test";

// [time in twelfths of a second, absolute document displacement]. Measured
// from source-only overlapping lower bands, independent of both stitching implementations.
// Exclude edge indicators and internal fixed toolbars. The
// desktop tracks use independently measured stationary endpoints.
const tracks: Record<
  string,
  { top: number; bottom: number; samples: [number, number][] }
> = {
  "demo.MP4": {
    top: 620,
    bottom: 1990,
    samples: [
      [0, 0],
      [16, 580],
      [29, 1138],
      [44, 1776],
      [84, 2382],
    ],
  },
  "demo1.mp4": {
    top: 200,
    bottom: 800,
    samples: [
      [0, 0],
      [50, 260],
      [52, 510],
      [69, 801],
      [79, 1147],
      [82, 1398],
      [97, 1729],
      [100, 1971],
      [106, 2230],
      [115, 2508],
      [121, 2786],
      [123, 3066],
      [132, 3385],
      [138, 3640],
      [141, 3887],
      [150, 4148],
      [156, 4498],
      [164, 4865],
      [166, 5187],
      [173, 5482],
      [195, 5657],
    ],
  },
  "demo2.mp4": {
    top: 200,
    bottom: 800,
    samples: [
      [0, 0],
      [32, 245],
      [33, 651],
      [42, 969],
      [43, 1277],
      [52, 1610],
      [60, 2117],
      [62, 2405],
      [69, 2766],
      [75, 3050],
      [76, 3335],
      [78, 3691],
      [87, 4027],
      [97, 4354],
      [105, 4726],
      [114, 5054],
      [122, 5305],
      [124, 5632],
      [132, 5949],
      [135, 6192],
      [142, 6546],
      [149, 6954],
      [151, 7196],
      [159, 7660],
      [166, 8066],
      [167, 8321],
      [174, 8875],
      [184, 9183],
      [186, 9475],
      [193, 9846],
      [201, 10226],
      [202, 10489],
      [212, 10825],
      [233, 10898],
    ],
  },
  "demo3.mp4": {
    top: 780,
    bottom: 2070,
    samples: [
      [0, 0],
      [38, 560],
      [50, 1141],
      [54, 1663],
      [65, 2261],
      [69, 2791],
      [81, 3295],
      [85, 3826],
      [95, 4419],
      [117, 4946],
    ],
  },
  "demo4.mp4": {
    top: 620,
    bottom: 1990,
    samples: [
      [0, 0],
      [24, 553],
      [36, 1130],
      [44, 1691],
      [52, 2302],
      [59, 2854],
      [67, 3438],
      [72, 3981],
      [82, 4519],
      [86, 5178],
      [95, 5715],
      [102, 6302],
      [106, 6875],
      [117, 7514],
      [120, 8130],
      [125, 8666],
      [136, 9304],
      [141, 9915],
      [152, 10485],
      [157, 11076],
      [171, 11636],
      [177, 12217],
      [186, 12761],
      [190, 13384],
      [199, 14040],
      [202, 14715],
      [207, 15302],
      [213, 15842],
      [218, 16456],
      [225, 17236],
      [228, 17859],
      [233, 18402],
      [238, 19177],
      [241, 19778],
      [247, 20363],
      [252, 20963],
      [256, 21513],
      [263, 22149],
      [266, 22698],
      [272, 23233],
      [277, 23929],
      [281, 24524],
      [289, 25142],
      [291, 25732],
      [294, 26356],
      [299, 26905],
      [305, 27609],
      [327, 28085],
    ],
  },
  "demo5.mp4": {
    top: 620,
    bottom: 1990,
    samples: [
      [0, 0],
      [23, 560],
      [28, 1133],
      [51, 1671],
      [72, 2301],
      [96, 3004],
      [120, 3627],
      [146, 4317],
      [168, 4957],
      [189, 5584],
      [209, 6327],
      [230, 6947],
      [250, 7682],
      [272, 8356],
      [290, 9112],
      [311, 9405],
    ],
  },
  "fixtures/recordings/floating-arrow-2026-10-01.mp4": {
    top: 620,
    bottom: 1990,
    samples: [
      [0, 0],
      [20, 556],
      [38, 1137],
      [42, 1686],
      [60, 2304],
      [80, 2848],
      [85, 3455],
      [103, 4064],
      [121, 4748],
      [125, 5336],
      [137, 5486],
    ],
  },
  "fixtures/recordings/scroll-2026-12-24-08-26-48.mp4": {
    top: 620,
    bottom: 1990,
    samples: [
      [0, 0],
      [18, 551],
      [33, 1113],
      [48, 1710],
      [64, 2268],
      [75, 2845],
      [104, 3296],
    ],
  },
  "fixtures/recordings/scroll-2026-12-24-08-28-04.mp4": {
    top: 620,
    bottom: 1990,
    samples: [
      [0, 0],
      [21, 600],
      [51, 1189],
      [82, 2003],
      [110, 2620],
      [150, 3256],
    ],
  },
  "test-video.mp4": {
    top: 86,
    bottom: 468,
    samples: [
      [0, 0],
      [28, 165],
      [58, 339],
      [60, 514],
      [86, 689],
      [107, 863],
    ],
  },
};

// Compare the whole scrolling body in short strips at fixed coordinates.
// Unlike a global average, a repeated paragraph cannot cancel a missing one.
export async function verifyDocument(image: Locator, file: string) {
  const track = tracks[file];
  if (!track) throw new Error(`Missing source oracle for ${file}`);
  const stats = await image.evaluate(async (node, { top, bottom, samples }) => {
    const img = node as HTMLImageElement;
    const source = document.createElement("video");
    source.muted = true;
    source.src = URL.createObjectURL(
      await (await fetch("/__recording_reference")).blob(),
    );
    await new Promise<void>((resolve, reject) => {
      source.onloadeddata = () => resolve();
      source.onerror = () => reject(new Error("Missing reference"));
      source.load();
    });
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    const width = img.naturalWidth - 48;
    const margin = img.naturalWidth < 1100 ? 2 : 0;
    canvas.width = width;
    let covered = 0,
      blocks = 0;
    const errors: { tick: number; row: number; mae: number }[] = [];
    try {
      for (const [i, [tick, offset]] of samples.entries()) {
        await new Promise<void>((resolve, reject) => {
          source.onseeked = () => resolve();
          source.onerror = () =>
            reject(new Error("Could not seek reference recording"));
          source.currentTime = tick / 12;
        });
        const start = i === 0 ? 0 : top;
        const end = i === samples.length - 1 ? source.videoHeight : bottom;
        if (start + offset > covered)
          throw new Error(`Unverified document gap at ${covered}`);
        covered = end + offset;
        canvas.height = end - start + 2 * margin;
        ctx.drawImage(source, -24, -start);
        const ref = ctx.getImageData(0, 0, width, end - start).data;
        ctx.clearRect(0, 0, width, canvas.height);
        ctx.drawImage(img, -24, margin - start - offset);
        const actual = ctx.getImageData(0, 0, width, canvas.height).data;
        for (let y = start; y < end; y += 96) {
          const n = Math.min(96, end - y);
          let best = Infinity;
          for (let shift = -margin; shift <= margin; shift++) {
            if (
              y + offset + shift < 0 ||
              y + offset + n + shift > img.naturalHeight
            )
              continue;
            // Desktop text is rasterized between pixel centers. Integrate
            // three adjacent rows, preserving every column and color channel.
            // Translucent bars may add a uniform level to a source band.
            const delta = 4 * (margin + shift) * width;
            const first = (y - start) * 4 * width;
            const stride = margin ? 3 : 1;
            let error = 0;
            for (let row = 0; row < n; row += stride) {
              const count = Math.min(n - row, stride);
              // Estimate the row-wise glass tint from the green channel.
              // A bounded uniform shift cannot repair a displaced glyph.
              let bias = 0;
              const left = first + row * width * 4;
              for (let k = left; k < left + count * width * 4; k += 4)
                bias += ref[k + 1]! - actual[k + 1 + delta]!;
              bias = Math.max(-16, Math.min(16, bias / (count * width)));
              for (let x = 0; x < width * 4; x += 4)
                for (let channel = 0; channel < 3; channel++) {
                  let difference = 0;
                  for (let step = 0; step < count; step++) {
                    const k = first + (row + step) * width * 4 + x + channel;
                    difference += ref[k]! - actual[k + delta]!;
                  }
                  error += Math.abs(difference - bias * count);
                }
            }
            best = Math.min(best, error / (3 * width * n));
          }
          blocks++;
          errors.push({ tick, row: y + offset, mae: best });
        }
      }
      if (covered !== img.naturalHeight)
        throw new Error(
          `Tail mismatch: checked ${covered} of ${img.naturalHeight} rows`,
        );
      return {
        covered,
        blocks,
        worst: errors.sort((a, b) => b.mae - a.mae).slice(0, 5),
      };
    } finally {
      URL.revokeObjectURL(source.src);
    }
  }, track);
  if (!stats.blocks || stats.worst[0]!.mae >= 7)
    throw new Error(`${file} failed source coverage: ${JSON.stringify(stats)}`);
  return stats;
}
