import type { getOpenCV } from "./opencv";
import type { Rect } from "./floating-overlays";
import { ProcessingError } from "./picsew-utils";

type Cv = Awaited<ReturnType<typeof getOpenCV>>;
type Mat = InstanceType<Cv["Mat"]>;

export const SUMMARY_COLS = 64;
export type ColumnSpan = { start: number; width: number };
export type Sample = { time: number; rows: Mat };
type Link = { delta: number; votes: number };
type MeasureResult = { link: Link | null; ambiguous: boolean };
export type Position = { time: number; y: number };
export type TrajectoryResult = {
  plan: Position[];
  cleanStartTime: number;
  cleanEndTime: number;
};

const MIN_BISECT_DT = 1 / 60;
const MAX_BISECT_DEPTH = 5;

// Keep vertical resolution. Horizontal averaging across 64 columns suppresses
// compression noise while preserving glyph variance on dense text and lists.
export function summarize(cv: Cv, rgba: Mat, time: number): Sample {
  const reduced = new cv.Mat();
  const rows = new cv.Mat();
  try {
    cv.resize(
      rgba,
      reduced,
      new cv.Size(SUMMARY_COLS, rgba.rows),
      0,
      0,
      cv.INTER_AREA,
    );
    cv.cvtColor(reduced, rows, cv.COLOR_RGBA2GRAY);
    return { time, rows };
  } catch (error) {
    rows.delete();
    throw error;
  } finally {
    reduced.delete();
  }
}

// Different heights must agree. Walk down the main autocorrelation lobe before
// locating the runner-up peak so wide high-DPI strokes are not self-suppressed,
// while distinct periodic replicas remain rejected.
function measure(
  cv: Cv,
  a: Sample,
  b: Sample,
  body: Rect,
  activeCols?: ColumnSpan,
): MeasureResult {
  const h = body.height;
  const size = Math.floor(h / 7);
  if (size < 1) return { link: null, ambiguous: false };
  const cols = a.rows.cols;
  const defaultMargin = Math.max(1, Math.round(cols * 0.08));
  const colStart = Math.max(
    0,
    Math.min(cols - 1, activeCols?.start ?? defaultMargin),
  );
  const colWidth = Math.max(
    1,
    Math.min(cols - colStart, activeCols?.width ?? cols - defaultMargin * 2),
  );
  const minRadius = Math.max(5, Math.min(20, Math.round(size * 0.08)));
  const maxLobe = Math.max(minRadius, Math.floor(size * 0.45));
  const votes: number[] = [];
  let ambiguousStrips = 0;
  const area = b.rows.roi(new cv.Rect(colStart, body.y, colWidth, h));
  const response = new cv.Mat();
  try {
    for (const ratio of [0.04, 0.24, 0.43, 0.62, 0.82]) {
      const start = Math.min(Math.round(h * ratio), h - size);
      const strip = a.rows.roi(
        new cv.Rect(colStart, body.y + start, colWidth, size),
      );
      try {
        cv.matchTemplate(area, strip, response, cv.TM_CCOEFF_NORMED);
        const scores = response.data32F;
        if (scores.length === 0) continue;
        let best = 0;
        let minScore = scores[0]!;
        for (let j = 1; j < scores.length; j++) {
          const val = scores[j]!;
          if (val > scores[best]!) best = j;
          if (val < minScore) minScore = val;
        }
        if (scores[best]! < 0.82 || scores[best]! - minScore < 0.055) continue;

        let lobeLeft = best;
        while (
          lobeLeft > 0 &&
          best - lobeLeft < maxLobe &&
          (best - lobeLeft < minRadius ||
            scores[lobeLeft - 1]! <= scores[lobeLeft]! + 0.005)
        ) {
          lobeLeft--;
        }
        let lobeRight = best;
        while (
          lobeRight < scores.length - 1 &&
          lobeRight - best < maxLobe &&
          (lobeRight - best < minRadius ||
            scores[lobeRight + 1]! <= scores[lobeRight]! + 0.005)
        ) {
          lobeRight++;
        }

        let second = -1;
        let hasOutside = false;
        for (let j = 0; j < scores.length; j++) {
          if (j < lobeLeft || j > lobeRight) {
            hasOutside = true;
            if (scores[j]! > second) second = scores[j]!;
          }
        }
        if (!hasOutside) {
          ambiguousStrips++;
          continue;
        }
        if (scores[best]! - second > 0.055) {
          votes.push(start - best);
        } else {
          ambiguousStrips++;
        }
      } finally {
        strip.delete();
      }
    }
  } finally {
    area.delete();
    response.delete();
  }
  const agreement = votes
    .map((d) => votes.filter((v) => Math.abs(v - d) <= 1))
    .sort((x, y) => y.length - x.length)[0];
  if (
    !agreement ||
    agreement.length < 2 ||
    agreement.length <= votes.length / 2
  ) {
    return { link: null, ambiguous: ambiguousStrips >= 2 };
  }
  return {
    link: {
      delta: Math.round(
        agreement.reduce((acc, v) => acc + v, 0) / agreement.length,
      ),
      votes: agreement.length,
    },
    ambiguous: false,
  };
}

function outsideChange(a: Sample, b: Sample, body: Rect) {
  let changed = 0;
  let total = 0;
  const rows = a.rows.rows;
  const cols = a.rows.cols;
  // Cache WASM-backed typed array views once for this synchronous loop.
  const aData = a.rows.data;
  const bData = b.rows.data;
  const top = Math.floor(body.y / 2);
  const bottom = Math.ceil((body.y + body.height + rows) / 2);
  for (let y = 0; y < rows; y++) {
    if (y >= top && y < bottom) continue;
    const rowOffset = y * cols;
    for (let x = 0; x < cols; x++) {
      const at = rowOffset + x;
      if (Math.abs(aData[at]! - bData[at]!) > 24) changed++;
      total++;
    }
  }
  return changed / Math.max(1, total);
}

// Trim a leading system overlay (e.g. Control Center dismissal) only when the
// outer chrome differs from the first clean scrolling frames and the clean
// sequence links stably.
function findCleanStart(
  cv: Cv,
  samples: Sample[],
  body: Rect,
  activeCols?: ColumnSpan,
): number {
  if (samples.length < 4) return 0;
  const first = measure(cv, samples[0]!, samples[1]!, body, activeCols);
  if (first.link && Math.abs(first.link.delta) <= body.height * 0.65) return 0;
  const limit = Math.min(samples.length - 3, Math.ceil(samples.length * 0.25));
  for (let k = 1; k <= limit; k++) {
    if (samples[k]!.time - samples[0]!.time >= 2.5) break;
    let chromeDiffers = true;
    for (let m = 0; m < k; m++) {
      if (outsideChange(samples[k]!, samples[m]!, body) <= 0.2) {
        chromeDiffers = false;
        break;
      }
    }
    if (!chromeDiffers) continue;
    const m1 = measure(cv, samples[k]!, samples[k + 1]!, body, activeCols);
    if (!m1.link || Math.abs(m1.link.delta) > body.height * 0.65) continue;
    const m2 = measure(cv, samples[k + 1]!, samples[k + 2]!, body, activeCols);
    if (!m2.link || Math.abs(m2.link.delta) > body.height * 0.65) continue;
    return k;
  }
  return 0;
}

// A short, settled end followed by a system sheet can be discarded only
// if the fixed chrome changes as well and remains covered until the end.
function terminalOverlay(
  samples: Sample[],
  i: number,
  body: Rect,
  links: Link[],
) {
  const last = samples[i - 1]!;
  return (
    links.length >= 3 &&
    links.slice(-2).every((v) => Math.abs(v.delta) <= 2) &&
    samples.at(-1)!.time - last.time < 1.5 &&
    samples.slice(i).every((s) => outsideChange(last, s, body) > 0.2)
  );
}

export async function trajectory(
  cv: Cv,
  samples: Sample[],
  body: Rect,
  read: (time: number) => Promise<Sample>,
  log: (message: string) => void,
  activeCols?: ColumnSpan,
): Promise<TrajectoryResult> {
  if (body.height < 32) {
    throw new ProcessingError("no_scrolling_area", "No usable scrolling area");
  }
  const startIndex = findCleanStart(cv, samples, body, activeCols);
  if (startIndex > 0) {
    log(
      `Skipped ${startIndex} leading overlay frame(s) starting before ${samples[startIndex]!.time.toFixed(3)}s.`,
    );
  }
  const links: Link[] = [];
  const path = [samples[startIndex]!];
  let inserted = 0;
  let bridged = 0;
  let budget = Math.min(300, Math.max(48, samples.length * 2));
  const connect = async (
    a: Sample,
    b: Sample,
    depth: number,
    measured: MeasureResult,
  ): Promise<void> => {
    if (measured.link && Math.abs(measured.link.delta) <= body.height * 0.65) {
      path.push(b);
      links.push(measured.link);
      return;
    }
    if (
      depth >= MAX_BISECT_DEPTH ||
      b.time - a.time <= MIN_BISECT_DT ||
      budget-- <= 0
    ) {
      throw new ProcessingError(
        measured.ambiguous
          ? "ambiguous_periodic_content"
          : "unverified_overlap",
        measured.ambiguous
          ? `Ambiguous repeating content at ${a.time.toFixed(3)}–${b.time.toFixed(3)}s`
          : `Unverified scrolling overlap at ${a.time.toFixed(3)}–${b.time.toFixed(3)}s`,
      );
    }
    inserted++;
    const mid = await read((a.time + b.time) / 2);
    await connect(a, mid, depth + 1, measure(cv, a, mid, body, activeCols));
    await connect(mid, b, depth + 1, measure(cv, mid, b, body, activeCols));
  };
  for (let i = startIndex + 1; i < samples.length; i++) {
    const a = path.at(-1)!;
    const b = samples[i]!;
    const direct = measure(cv, a, b, body, activeCols);
    if (direct.link && Math.abs(direct.link.delta) <= body.height * 0.65) {
      path.push(b);
      links.push(direct.link);
      continue;
    }
    if (!direct.link && terminalOverlay(samples, i, body, links)) {
      log(
        `Stopped at the settled frame before a terminal overlay at ${b.time.toFixed(3)}s.`,
      );
      break;
    }
    // Bridge 1-4 transient occluded or glitched frames if a strong link spans
    // across them and continues cleanly into the next sample.
    let skippedTo = -1;
    const maxLookahead = Math.min(samples.length - 1, i + 4);
    for (let j = i + 1; j <= maxLookahead; j++) {
      const candidate = samples[j]!;
      if (candidate.time - a.time > 1.2) break;
      const skip = measure(cv, a, candidate, body, activeCols);
      if (
        skip.link &&
        Math.abs(skip.link.delta) <= body.height * 0.65 &&
        skip.link.votes >= 3
      ) {
        const nextOk =
          j === samples.length - 1 ||
          (() => {
            const nxt = measure(
              cv,
              candidate,
              samples[j + 1]!,
              body,
              activeCols,
            );
            return (
              nxt.link !== null &&
              Math.abs(nxt.link.delta) <= body.height * 0.65
            );
          })();
        if (nextOk) {
          log(
            `Bridged ${j - i} transient frame(s) across ${b.time.toFixed(3)}–${candidate.time.toFixed(3)}s.`,
          );
          path.push(candidate);
          links.push(skip.link);
          bridged += j - i;
          skippedTo = j;
          break;
        }
      }
    }
    if (skippedTo !== -1) {
      i = skippedTo;
      continue;
    }
    await connect(a, b, 0, direct);
  }
  log(
    `Verified ${path.length} samples including ${inserted} additional midpoints${bridged ? ` (${bridged} transient frame(s) bridged)` : ""}.`,
  );

  // Minimize weighted disagreement with signed displacements using a
  // bounded-degree graph. Reject strong conflicts while ignoring isolated
  // weak 2-vote cross-edge outliers contradicted by overlapping strong edges.
  const neighbors = path.map(() => [] as (Link & { index: number })[]);
  const y = [0];
  function edge(i: number, j: number, link: Link) {
    neighbors[i]!.push({ ...link, index: j, delta: -link.delta });
    neighbors[j]!.push({ ...link, index: i });
  }
  for (const [i, link] of links.entries()) {
    y.push(y[i]! + link.delta);
    edge(i, i + 1, link);
  }
  const conflictTol = Math.max(3, Math.round(body.height * 0.004));
  type CrossEdge = { i: number; j: number; link: Link; predicted: number };
  const agreeingCross: CrossEdge[] = [];
  const disagreeingCross: CrossEdge[] = [];
  for (let i = 0; i < path.length; i++) {
    for (const span of [2, 3]) {
      const j = i + span;
      if (j >= path.length) continue;
      const predicted = y[j]! - y[i]!;
      if (Math.abs(predicted) > body.height * 0.58) continue;
      const measured = measure(cv, path[i]!, path[j]!, body, activeCols);
      if (!measured.link) continue;
      const candidate: CrossEdge = {
        i,
        j,
        link: measured.link,
        predicted,
      };
      if (Math.abs(measured.link.delta - predicted) > conflictTol) {
        disagreeingCross.push(candidate);
      } else {
        agreeingCross.push(candidate);
      }
    }
  }
  for (const bad of disagreeingCross) {
    const adjacentStrong = links
      .slice(bad.i, bad.j)
      .every((link) => link.votes >= 3);
    const supported = agreeingCross.some(
      (good) =>
        good.i < bad.j &&
        good.j > bad.i &&
        !(good.i === bad.i && good.j === bad.j),
    );
    if (bad.link.votes === 2 && adjacentStrong && supported) {
      log(
        `Dismissed weak conflicting cross-edge ${bad.i}->${bad.j} (${bad.link.delta} vs ${bad.predicted}, votes=${bad.link.votes}).`,
      );
      continue;
    }
    throw new ProcessingError(
      "conflicting_trajectory",
      `Conflicting displacement at ${path[bad.i]!.time}s`,
    );
  }
  for (const good of agreeingCross) {
    edge(good.i, good.j, good.link);
  }
  for (let pass = 0; pass < 16; pass++) {
    for (let i = 1; i < path.length; i++) {
      let total = 0;
      let weight = 0;
      for (const { index, delta, votes } of neighbors[i]!) {
        total += (y[index]! + delta) * votes;
        weight += votes;
      }
      y[i] = total / weight;
    }
  }
  const baseTimes = new Set(samples.map((s) => s.time));
  const plan = selectCoverage(
    path.map((s, i) => ({ time: s.time, y: Math.round(y[i]!) })),
    body.height,
    baseTimes,
  );
  return {
    plan,
    cleanStartTime: path[0]!.time,
    cleanEndTime: path.at(-1)!.time,
  };
}

function selectCoverage(
  path: Position[],
  height: number,
  baseTimes: Set<number>,
) {
  // Use settled endpoints instead of short elastic excursions at either end,
  // while preserving real visits beyond the endpoints on a longer reversal.
  const start = path[0]!;
  const end = path.at(-1)!;
  const ordered = [...path].sort((a, b) => a.y - b.y || a.time - b.time);
  let low = ordered[0]!.y;
  let high = ordered.at(-1)!.y;
  if (high > end.y && high - end.y < height * 0.1 && end.y > start.y)
    high = end.y;
  if (low < end.y && end.y - low < height * 0.1 && end.y < start.y) low = end.y;
  if (low < start.y && start.y - low < height * 0.1 && end.y > start.y)
    low = start.y;
  if (high > start.y && high - start.y < height * 0.1 && end.y < start.y)
    high = start.y;
  if (high <= low) {
    throw new ProcessingError(
      "no_scrolling_area",
      "No distinct scrolling positions",
    );
  }
  const frames = ordered.filter((p) => p.y >= low && p.y <= high);
  const result = [frames[0]!];
  let previous = frames[0]!;
  for (const [index, frame] of frames.entries()) {
    // Keep skipped midpoint gaps within 0.70*height so measureSeam's dynamic
    // primary template (>= height/6) always has a valid full-resolution overlap.
    const next = frames[index + 1];
    if (
      !baseTimes.has(frame.time) &&
      next &&
      next.y - previous.y > 0 &&
      next.y - previous.y <= height * 0.7 &&
      baseTimes.has(previous.time)
    )
      continue;
    if (
      frame.y - result.at(-1)!.y > height * 0.65 - 2 &&
      previous.y > result.at(-1)!.y
    )
      result.push(previous);
    if (frame.y - result.at(-1)!.y > height * 0.5) result.push(frame);
    previous = frame;
  }
  if (result.at(-1)!.y < high) result.push(frames.at(-1)!);
  if (
    result.length > 2 &&
    high - result.at(-2)!.y <= 2 &&
    high - result.at(-3)!.y <= height * 0.65
  )
    result.splice(-2, 1);
  if (end.y === high) result[result.length - 1] = end;
  if (end.y === low) result[0] = end;
  if (start.y === low && result[0]!.y === start.y && end.y !== low)
    result[0] = start;
  if (start.y === high && result.at(-1)!.y === start.y && end.y !== high)
    result[result.length - 1] = start;
  return result;
}
