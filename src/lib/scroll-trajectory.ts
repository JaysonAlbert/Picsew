import type { getOpenCV } from "./opencv";
import type { Rect } from "./floating-overlays";

type Cv = Awaited<ReturnType<typeof getOpenCV>>;
type Mat = InstanceType<Cv["Mat"]>;
export type Sample = { time: number; rows: Mat };
type Link = { delta: number; votes: number };
export type Position = { time: number; y: number };

// Keep vertical resolution. Horizontal averaging suppresses compression
// noise without rounding a fractional desktop scroll to a half-size row.
export function summarize(cv: Cv, rgba: Mat, time: number): Sample {
  const reduced = new cv.Mat();
  const rows = new cv.Mat();
  try {
    cv.resize(rgba, reduced, new cv.Size(24, rgba.rows), 0, 0, cv.INTER_AREA);
    cv.cvtColor(reduced, rows, cv.COLOR_RGBA2GRAY);
    return { time, rows };
  } catch (error) {
    rows.delete();
    throw error;
  } finally {
    reduced.delete();
  }
}

// Different heights must agree. Ignore the immediate neighbors of a peak
// when comparing with the runner up (a glyph may span several rows).
function measure(cv: Cv, a: Sample, b: Sample, body: Rect): Link | null {
  const h = body.height,
    size = Math.floor(h / 7);
  const votes: number[] = [];
  const area = b.rows.roi(new cv.Rect(3, body.y, 18, h));
  const response = new cv.Mat();
  try {
    for (const ratio of [0.04, 0.24, 0.43, 0.62, 0.82]) {
      const start = Math.round(h * ratio);
      const strip = a.rows.roi(new cv.Rect(3, body.y + start, 18, size));
      try {
        cv.matchTemplate(area, strip, response, cv.TM_CCOEFF_NORMED);
        const scores = response.data32F;
        let best = 0;
        for (let j = 1; j < scores.length; j++)
          if (scores[j]! > scores[best]!) best = j;
        if (scores[best]! < 0.82) continue;
        let second = -1;
        for (let j = 0; j < scores.length; j++)
          if (Math.abs(j - best) > 5) second = Math.max(second, scores[j]!);
        if (scores[best]! - second > 0.055) votes.push(start - best);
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
    .sort((a, b) => b.length - a.length)[0];
  if (
    !agreement ||
    agreement.length < 2 ||
    agreement.length <= votes.length / 2
  )
    return null;
  return {
    delta: Math.round(agreement.reduce((a, b) => a + b, 0) / agreement.length),
    votes: agreement.length,
  };
}

function outsideChange(a: Sample, b: Sample, body: Rect) {
  let changed = 0,
    total = 0;
  const top = Math.floor(body.y / 2),
    bottom = Math.ceil((body.y + body.height + a.rows.rows) / 2);
  for (let y = 0; y < a.rows.rows; y++) {
    if (y >= top && y < bottom) continue;
    for (let x = 0; x < a.rows.cols; x++) {
      const at = y * a.rows.cols + x;
      if (Math.abs(a.rows.data[at]! - b.rows.data[at]!) > 24) changed++;
      total++;
    }
  }
  return changed / Math.max(1, total);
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
    samples.at(-1)!.time - last.time < 1.1 &&
    samples.slice(i).every((s) => outsideChange(last, s, body) > 0.2)
  );
}

export async function trajectory(
  cv: Cv,
  samples: Sample[],
  body: Rect,
  read: (time: number) => Promise<Sample>,
  log: (message: string) => void,
) {
  if (body.height < 32) throw new Error("No usable scrolling area");
  const links: Link[] = [];
  const path = [samples[0]!];
  let inserted = 0;
  let budget = Math.min(240, samples.length * 2);
  const connect = async (
    a: Sample,
    b: Sample,
    depth: number,
    link: Link | null,
  ): Promise<void> => {
    if (link && Math.abs(link.delta) <= body.height * 0.65) {
      path.push(b);
      links.push(link);
      return;
    }
    if (depth >= 3 || budget-- <= 0)
      throw new Error(
        `Unverified scrolling overlap at ${a.time.toFixed(3)}–${b.time.toFixed(3)}s`,
      );
    inserted++;
    const mid = await read((a.time + b.time) / 2);
    await connect(a, mid, depth + 1, measure(cv, a, mid, body));
    await connect(mid, b, depth + 1, measure(cv, mid, b, body));
  };
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1]!,
      b = samples[i]!;
    const link = measure(cv, a, b, body);
    if (!link && terminalOverlay(samples, i, body, links)) {
      log(
        `Stopped at the settled frame before a terminal overlay at ${b.time.toFixed(3)}s.`,
      );
      break;
    }
    await connect(a, b, 0, link);
  }
  log(
    `Verified ${path.length} samples including ${inserted} additional midpoints.`,
  );

  // Minimize weighted disagreement with signed displacements using a
  // bounded-degree graph. Never smooth through a conflicting measurement.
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
  for (let i = 0; i < path.length; i++) {
    for (const span of [2, 3]) {
      const j = i + span;
      if (j >= path.length) continue;
      const predicted = y[j]! - y[i]!;
      if (Math.abs(predicted) > body.height * 0.58) continue;
      const link = measure(cv, path[i]!, path[j]!, body);
      if (!link) continue;
      if (Math.abs(link.delta - predicted) > 3)
        throw new Error(`Conflicting displacement at ${path[i]!.time}s`);
      edge(i, j, link);
    }
  }
  for (let pass = 0; pass < 8; pass++) {
    for (let i = 1; i < path.length; i++) {
      let total = 0,
        weight = 0;
      for (const { index, delta, votes } of neighbors[i]!) {
        total += (y[index]! + delta) * votes;
        weight += votes;
      }
      y[i] = total / weight;
    }
  }
  const baseTimes = new Set(samples.map((s) => s.time));
  return selectCoverage(
    path.map((s, i) => ({ time: s.time, y: Math.round(y[i]!) })),
    body.height,
    baseTimes,
  );
}

function selectCoverage(
  path: Position[],
  height: number,
  baseTimes: Set<number>,
) {
  // Use the settled endpoint instead of a short elastic excursion, while
  // preserving real visits beyond the endpoints on a longer reversal.
  const end = path.at(-1)!;
  const ordered = [...path].sort((a, b) => a.y - b.y || a.time - b.time);
  let low = ordered[0]!.y,
    high = ordered.at(-1)!.y;
  if (high > end.y && high - end.y < height * 0.1 && end.y > 0) high = end.y;
  if (low < end.y && end.y - low < height * 0.1 && end.y < 0) low = end.y;
  if (high <= low) throw new Error("No distinct scrolling positions");
  const frames = ordered.filter((p) => p.y >= low && p.y <= high);
  const result = [frames[0]!];
  let previous = frames[0]!;
  for (const [index, frame] of frames.entries()) {
    // A midpoint can validate a large jump even when the original frames
    // still have enough overlap for a direct full-resolution match.
    const next = frames[index + 1];
    if (
      !baseTimes.has(frame.time) &&
      next &&
      next.y - previous.y > 0 &&
      next.y - previous.y < height * 0.72 &&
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
  return result;
}
