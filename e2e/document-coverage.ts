import type { Locator } from "@playwright/test";
import { tracks } from "./document-tracks";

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
