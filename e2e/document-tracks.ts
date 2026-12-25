export interface DocumentTrack {
  top: number;
  bottom: number;
  samples: [number, number][];
}

export type ScrollSample = [seconds: number, offset: number];

export interface RgbaBuffer {
  readonly data: Uint8Array | Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}

export interface StripError {
  tick: number;
  row: number;
  mae: number;
}

// [time in twelfths of a second, absolute document displacement]. Measured
// from source-only overlapping lower bands, independent of both stitching implementations.
// Exclude edge indicators and internal fixed toolbars. The
// desktop tracks use independently measured stationary endpoints.
export const tracks: Record<string, DocumentTrack> = {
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

// Scroll distances measured independently in the source at stationary pauses.
// The two paused chat recordings use overlapping bands through the footer.
// The smaller desktop recordings use landmarks between fast flicks.
export const scrollSamples: Record<string, ScrollSample[]> = {
  "demo1.mp4": [
    [0.5, 0],
    [4.65, 515],
    [7.05, 1426],
    [9.8, 2576],
    [10.5, 3195],
    [12.1, 3940],
    [14, 5231],
    [15.6, 5657],
  ],
  "demo2.mp4": [
    [0.5, 0],
    [3, 652],
    [4.6, 1798],
    [5.4, 2460],
    [6.7, 3691],
    [9.1, 4862],
    [9.8, 5197],
    [12.85, 7312],
    [17.1, 10600],
    [18.8, 10898],
  ],
  "fixtures/recordings/scroll-2026-12-24-08-26-48.mp4": [
    [0.5, 0],
    [2, 602],
    [3.5, 1250],
    [4.75, 1831],
    [5.75, 2268],
    [6.75, 2858],
    [8, 3296],
  ],
  "fixtures/recordings/scroll-2026-12-24-08-28-04.mp4": [
    [0.5, 0],
    [3, 690],
    [5, 1455],
    [8, 2223],
    [10, 2968],
    [12.25, 3256],
  ],
};

// Native dimensions plus travel measured over consecutive original frames.
export const documentSizes: Record<string, [number, number]> = {
  "demo.MP4": [1206, 5004],
  "demo1.mp4": [1018, 6601],
  "demo2.mp4": [880, 11842],
  "demo3.mp4": [1206, 7568],
  "demo4.mp4": [1206, 30707],
  "demo5.mp4": [1206, 12027],
  "test-video.mp4": [756, 1885],
  "fixtures/recordings/floating-arrow-2026-10-01.mp4": [1206, 8108],
};

// Compare a single reference frame against the stitched document in 96-row strips.
export function compareDocumentStrip(
  ref: RgbaBuffer,
  actual: RgbaBuffer,
  options: {
    tick: number;
    start: number;
    end: number;
    offset: number;
    margin: number;
  },
): StripError[] {
  const { tick, start, end, offset, margin } = options;
  const cropX = 24;
  const width = actual.width - 48;
  const errors: StripError[] = [];
  for (let y = start; y < end; y += 96) {
    const n = Math.min(96, end - y);
    let best = Infinity;
    for (let shift = -margin; shift <= margin; shift++) {
      if (y + offset + shift < 0 || y + offset + n + shift > actual.height)
        continue;
      // Desktop text is rasterized between pixel centers. Integrate
      // three adjacent rows, preserving every column and color channel.
      // Translucent bars may add a uniform level to a source band.
      const stride = margin ? 3 : 1;
      let error = 0;
      for (let row = 0; row < n; row += stride) {
        const count = Math.min(n - row, stride);
        // Estimate the row-wise glass tint from the green channel.
        // A bounded uniform shift cannot repair a displaced glyph.
        let bias = 0;
        for (let step = 0; step < count; step++) {
          const refRowBase = ((y + row + step) * ref.width + cropX) * 4;
          const actualRowBase =
            ((y + offset + shift + row + step) * actual.width + cropX) * 4;
          for (let x = 0; x < width * 4; x += 4) {
            bias +=
              ref.data[refRowBase + x + 1]! -
              actual.data[actualRowBase + x + 1]!;
          }
        }
        bias = Math.max(-16, Math.min(16, bias / (count * width)));
        for (let x = 0; x < width * 4; x += 4) {
          for (let channel = 0; channel < 3; channel++) {
            let difference = 0;
            for (let step = 0; step < count; step++) {
              const refIdx =
                ((y + row + step) * ref.width + cropX) * 4 + x + channel;
              const actualIdx =
                ((y + offset + shift + row + step) * actual.width + cropX) * 4 +
                x +
                channel;
              difference += ref.data[refIdx]! - actual.data[actualIdx]!;
            }
            error += Math.abs(difference - bias * count);
          }
        }
      }
      best = Math.min(best, error / (3 * width * n));
    }
    errors.push({ tick, row: y + offset, mae: best });
  }
  return errors;
}

export function checkScrollSampleBand(
  ref: RgbaBuffer,
  actual: RgbaBuffer,
  offset: number,
  isFinalSample: boolean,
): number {
  const desktop = actual.width < 1100;
  const top = desktop ? 290 : 700;
  const cropX = 73;
  const bandWidth = actual.width - 146;
  // Avoid viewport chrome and the moving scroll indicator. Include
  // the fixed footer only at the final resting position.
  const height = desktop ? 340 : isFinalSample ? 1900 : 1200;
  // Desktop recordings have fractional-pixel text motion. Allow two
  // rows of sampling variation, keeping the exact total-height check.
  const margin = desktop ? 2 : 0;
  let best = Infinity;
  for (let shift = -margin; shift <= margin; shift++) {
    if (
      top + offset + shift < 0 ||
      top + offset + shift + height > actual.height
    )
      continue;
    let error = 0;
    for (let row = 0; row < height; row++) {
      const refRowBase = ((top + row) * ref.width + cropX) * 4;
      const actualRowBase =
        ((top + offset + shift + row) * actual.width + cropX) * 4;
      for (let x = 0; x < bandWidth * 4; x += 4) {
        error += Math.abs(
          actual.data[actualRowBase + x]! - ref.data[refRowBase + x]!,
        );
      }
    }
    best = Math.min(best, error / (bandWidth * height));
  }
  return best;
}

export function detectArrowRows(
  refArrowFrame: RgbaBuffer,
  actual: RgbaBuffer,
): number[] {
  const dark: number[] = [];
  const light: number[] = [];
  for (let gy = 0; gy < 34; gy++) {
    for (let gx = 0; gx < 50; gx++) {
      const at = ((2100 + gy) * refArrowFrame.width + (578 + gx)) * 4;
      const idx = gy * 50 + gx;
      (refArrowFrame.data[at]! < 60 ? dark : light).push(idx);
    }
  }
  if (dark.length < 200 || dark.length > 600) {
    throw new Error("Original arrow oracle is missing");
  }
  const hits: number[] = [];
  for (let y = 0; y <= actual.height - 34; y++) {
    let blackMatches = 0;
    for (const i of dark) {
      const gy = Math.floor(i / 50);
      const gx = i % 50;
      const at = ((y + gy) * actual.width + (578 + gx)) * 4;
      if (actual.data[at]! < 60) blackMatches++;
    }
    let whiteErrors = 0;
    for (const i of light) {
      const gy = Math.floor(i / 50);
      const gx = i % 50;
      const at = ((y + gy) * actual.width + (578 + gx)) * 4;
      if (actual.data[at]! < 60) whiteErrors++;
    }
    if (
      blackMatches / dark.length > 0.92 &&
      whiteErrors / light.length < 0.055
    ) {
      hits.push(y);
    }
  }
  return hits.filter((y, i) => i === 0 || y > hits[i - 1]! + 2);
}

export function evaluateOverlayRgba(
  actual: RgbaBuffer,
  expected: RgbaBuffer,
  kind: string,
) {
  const luminance = (data: Uint8Array | Uint8ClampedArray, at: number) =>
    data[at]! * 0.299 + data[at + 1]! * 0.587 + data[at + 2]! * 0.114;
  const patchErrors = (
    kind === "glass" ? [535, 775, 1015] : [470, 710, 950]
  ).map((top) => {
    let error = 0;
    for (let y = top; y < top + 85; y++) {
      for (let x = 205; x < 275; x++) {
        error += Math.abs(
          luminance(actual.data, (y * actual.width + x) * 4) -
            luminance(expected.data, ((y - 80) * expected.width + x) * 4),
        );
      }
    }
    return error / (85 * 70);
  });
  const repairedBandErrors =
    kind === "glass"
      ? [535, 775, 1015].map((top) => {
          let error = 0;
          for (let y = top; y < top + 49; y++) {
            for (let x = 0; x < actual.width; x++) {
              error += Math.abs(
                luminance(actual.data, (y * actual.width + x) * 4) -
                  luminance(expected.data, ((y - 80) * expected.width + x) * 4),
              );
            }
          }
          return error / (49 * actual.width);
        })
      : [];
  let documentError = 0;
  let compared = 0;
  const pinkRows: number[] = [];
  const greenRows: number[] = [];
  for (let y = 80; y < actual.height - 80; y++) {
    let pink = 0;
    let green = 0;
    for (let x = 0; x < actual.width; x++) {
      const at = (y * actual.width + x) * 4;
      if (x >= 205 && x < 275) {
        if (
          actual.data[at]! > 220 &&
          actual.data[at + 1]! < 65 &&
          actual.data[at + 2]! > 140
        )
          pink++;
        // Decoders vary in absolute green brightness; the fixture's other
        // glyphs have red >=30. Preserve chroma contrast and strict positions.
        if (
          actual.data[at]! < 25 &&
          actual.data[at + 1]! - actual.data[at]! > 100 &&
          actual.data[at + 1]! - actual.data[at + 2]! > 65
        )
          green++;
      }
      // The known last control has no clean source in the recording.
      if (
        kind !== "clean" &&
        x >= 200 &&
        x < 280 &&
        y >= (kind === "glass" ? 1215 : 1150) &&
        y < (kind === "glass" ? 1305 : 1240)
      )
        continue;
      documentError += Math.abs(
        luminance(actual.data, at) -
          luminance(expected.data, ((y - 80) * expected.width + x) * 4),
      );
      compared++;
    }
    if (pink > 3) pinkRows.push(y);
    if (green > 2) greenRows.push(y);
  }
  const bands = (rows: number[]) =>
    rows.filter((y, i) => i === 0 || y > rows[i - 1]! + 2);
  return {
    width: actual.width,
    height: actual.height,
    pinkBands: bands(pinkRows),
    greenBands: bands(greenRows),
    patchErrors,
    repairedBandErrors,
    documentError: documentError / compared,
  };
}

export function verifyOrientationFrame(frame: RgbaBuffer): boolean {
  if (frame.width !== 32 || frame.height !== 48) return false;
  for (let i = 0; i < frame.data.length; i += 4) {
    const row = Math.floor(i / (32 * 4));
    const red = row < 32;
    const main = frame.data[i + (red ? 0 : 2)]!;
    const other = frame.data[i + (red ? 2 : 0)]!;
    // 4:2:0 decoding blends chroma on the two rows straddling the
    // transition. The boundary must still be exactly at row 32.
    const boundary = row === 31 || row === 32;
    if (frame.data[i + 1]! >= 30 || frame.data[i + 3] !== 255) return false;
    if (boundary ? main - other < 100 : main <= 220 || other >= 30)
      return false;
  }
  return true;
}
