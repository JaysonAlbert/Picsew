import { execFile, execFileSync } from "node:child_process";
import {
  closeSync,
  mkdtempSync,
  openSync,
  readSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { FrameRgba, FrameSource } from "../../src/lib/frame-source";

const execFileAsync = promisify(execFile);

const MAX_LRU_ENTRIES = 16;

export interface VideoMetadata {
  readonly width: number;
  readonly height: number;
  readonly duration: number;
  readonly rotation: number;
  readonly timeBaseNum: number;
  readonly timeBaseDen: number;
  readonly framePts: readonly number[];
  readonly framePtsUs: readonly number[];
}

export interface CreateFfmpegFrameSourceOptions {
  readonly preloadTimes?: readonly number[];
}

interface FfprobeStream {
  width?: number;
  height?: number;
  time_base?: string;
  duration?: string;
  side_data_list?: Array<{ rotation?: number | string }>;
}

interface FfprobePacket {
  pts?: string | number;
  flags?: string;
}

interface FfprobeOutput {
  streams?: FfprobeStream[];
  format?: { duration?: string };
  packets?: FfprobePacket[];
}

export function assertFfmpegAvailable(): void {
  for (const bin of ["ffmpeg", "ffprobe"]) {
    try {
      execFileSync(bin, ["-version"], { stdio: "ignore" });
    } catch {
      throw new Error(
        `Missing required tool "${bin}" in PATH. Install ffmpeg (including ffprobe) to run the browser-free video regression gate.`,
      );
    }
  }
}

function parseTimeBase(value?: string): { num: number; den: number } {
  if (value) {
    const parts = value.split("/");
    if (parts.length === 2) {
      const num = Number(parts[0]);
      const den = Number(parts[1]);
      if (Number.isFinite(num) && Number.isFinite(den) && num > 0 && den > 0) {
        return { num, den };
      }
    }
  }
  return { num: 1, den: 1000 };
}

export function probeVideo(filePath: string): VideoMetadata {
  const raw = execFileSync(
    "ffprobe",
    [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-show_entries",
      "stream=width,height,time_base,duration:stream_side_data=rotation:format=duration:packet=pts,flags",
      "-of",
      "json",
      filePath,
    ],
    { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
  );
  const parsed = JSON.parse(raw) as FfprobeOutput;
  const stream = parsed.streams?.[0];
  if (!stream?.width || !stream.height) {
    throw new Error(`Could not determine video dimensions for ${filePath}`);
  }
  const rotationValue = stream.side_data_list?.find(
    (entry) => entry.rotation !== undefined,
  )?.rotation;
  const rotation = rotationValue !== undefined ? Number(rotationValue) || 0 : 0;
  const swapped = Math.abs(Math.round(rotation)) % 180 === 90;
  const width = swapped ? stream.height : stream.width;
  const height = swapped ? stream.width : stream.height;

  const streamDuration = Number(stream.duration);
  const formatDuration = Number(parsed.format?.duration);
  const duration =
    Number.isFinite(streamDuration) && streamDuration > 0
      ? streamDuration
      : Number.isFinite(formatDuration) && formatDuration > 0
        ? formatDuration
        : 0;

  const { num: timeBaseNum, den: timeBaseDen } = parseTimeBase(
    stream.time_base,
  );
  const ptsSet = new Set<number>();
  for (const pkt of parsed.packets ?? []) {
    if ((pkt.flags ?? "").includes("D")) continue;
    const pts = Number(pkt.pts);
    if (Number.isFinite(pts)) ptsSet.add(pts);
  }
  const framePts = [...ptsSet].sort((a, b) => a - b);
  const framePtsUs = framePts.map((pts) =>
    Math.round((pts * timeBaseNum * 1_000_000) / timeBaseDen),
  );

  return {
    width,
    height,
    duration,
    rotation,
    timeBaseNum,
    timeBaseDen,
    framePts,
    framePtsUs,
  };
}

/**
 * Matches HTML5 <video> active-frame selection (last frame with PTS <= target).
 * Uses microsecond truncation to align with Chromium's base::TimeDelta semantics.
 */
export function resolveFrameIndex(
  framePtsUs: readonly number[],
  timeSeconds: number,
): number {
  if (framePtsUs.length === 0) return 0;
  const seekUs = Math.trunc(Math.max(0, timeSeconds) * 1_000_000);
  if (seekUs < framePtsUs[0]!) return 0;
  let lo = 0;
  let hi = framePtsUs.length - 1;
  let answer = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (framePtsUs[mid]! <= seekUs) {
      answer = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return answer;
}

/**
 * Builds a balanced binary tree of eq(pts, p) terms so FFmpeg's expression
 * parser stays O(log N) deep even for hundreds of preloaded frames.
 */
function buildSelectExpr(ptsValues: readonly number[]): string {
  if (ptsValues.length === 1) {
    return `eq(pts\\,${ptsValues[0]!})`;
  }
  const mid = Math.floor(ptsValues.length / 2);
  const left = buildSelectExpr(ptsValues.slice(0, mid));
  const right = buildSelectExpr(ptsValues.slice(mid));
  return `(${left}+${right})`;
}

async function runFfmpegRawRgba(
  args: string[],
  expectedBytes: number,
  maxBuffer: number,
): Promise<Uint8ClampedArray | null> {
  try {
    const { stdout } = await execFileAsync("ffmpeg", args, {
      encoding: "buffer",
      maxBuffer,
    });
    if (stdout.length < expectedBytes) {
      return null;
    }
    const view = stdout.subarray(0, expectedBytes);
    if (view.byteOffset % 4 !== 0) {
      return new Uint8ClampedArray(view);
    }
    return new Uint8ClampedArray(view.buffer, view.byteOffset, expectedBytes);
  } catch {
    return null;
  }
}

export function createFfmpegFrameSource(
  filePath: string,
  options: CreateFfmpegFrameSourceOptions = {},
): FrameSource {
  assertFfmpegAvailable();
  const meta = probeVideo(filePath);
  if (meta.duration <= 0) {
    throw new Error(`Could not determine duration for ${filePath}`);
  }
  if (meta.framePts.length === 0) {
    throw new Error(`No decodable video packets found in ${filePath}`);
  }

  const preloadTimes = options.preloadTimes;
  const fullFrameBytes = meta.width * meta.height * 4;
  let tmpDir: string | null = null;
  let fd: number | null = null;
  let preloadPromise: Promise<void> | null = null;
  const slotByPts = new Map<number, number>();
  const lru = new Map<string, Uint8ClampedArray>();

  const cacheSet = (key: string, value: Uint8ClampedArray) => {
    if (lru.has(key)) {
      lru.delete(key);
    } else if (lru.size >= MAX_LRU_ENTRIES) {
      const oldest = lru.keys().next().value;
      if (oldest !== undefined) lru.delete(oldest);
    }
    lru.set(key, value);
  };

  const cacheGet = (key: string): Uint8ClampedArray | undefined => {
    const existing = lru.get(key);
    if (!existing) return undefined;
    lru.delete(key);
    lru.set(key, existing);
    return existing;
  };

  const cleanupTemp = () => {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        // Ignore close errors during cleanup.
      }
      fd = null;
    }
    slotByPts.clear();
    if (tmpDir !== null) {
      try {
        rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        // Ignore removal errors during cleanup.
      }
      tmpDir = null;
    }
  };

  const ensurePreloaded = async (): Promise<void> => {
    if (!preloadTimes?.length) return;
    preloadPromise ??= (async () => {
      const ptsSet = new Set<number>();
      for (const timeSeconds of preloadTimes) {
        const idx = resolveFrameIndex(meta.framePtsUs, timeSeconds);
        ptsSet.add(meta.framePts[idx]!);
      }
      const uniquePts = [...ptsSet].sort((a, b) => a - b);
      if (uniquePts.length === 0) return;

      const dir = mkdtempSync(path.join(os.tmpdir(), "picsew-vgate-"));
      tmpDir = dir;
      const filterPath = path.join(dir, "select.vf");
      const rawPath = path.join(dir, "frames.raw");
      writeFileSync(
        filterPath,
        `select='${buildSelectExpr(uniquePts)}',setpts=N`,
        "utf8",
      );

      try {
        await execFileAsync(
          "ffmpeg",
          [
            "-nostdin",
            "-v",
            "error",
            "-i",
            filePath,
            "-filter_script:v",
            filterPath,
            "-fps_mode",
            "passthrough",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "rgba",
            "-y",
            rawPath,
          ],
          { maxBuffer: 8 * 1024 * 1024 },
        );
        const actualSize = statSync(rawPath).size;
        const expectedSize = uniquePts.length * fullFrameBytes;
        if (actualSize !== expectedSize) {
          throw new Error(
            `FFmpeg preload size mismatch for ${filePath}: expected ${expectedSize} bytes (${uniquePts.length} frames), got ${actualSize} bytes (${actualSize / fullFrameBytes} frames).`,
          );
        }
        fd = openSync(rawPath, "r");
        for (const [slot, pts] of uniquePts.entries()) {
          slotByPts.set(pts, slot);
        }
      } catch (error) {
        cleanupTemp();
        throw error;
      }
    })();
    return preloadPromise;
  };

  return {
    width: meta.width,
    height: meta.height,
    duration: meta.duration,
    async readFrameRgba(
      timeSeconds: number,
      width: number,
      height: number,
    ): Promise<FrameRgba> {
      await ensurePreloaded();
      const idx = resolveFrameIndex(meta.framePtsUs, timeSeconds);
      const targetPts = meta.framePts[idx]!;
      const expectedBytes = width * height * 4;

      if (
        width === meta.width &&
        height === meta.height &&
        fd !== null &&
        slotByPts.has(targetPts)
      ) {
        const slot = slotByPts.get(targetPts)!;
        const buf = Buffer.allocUnsafeSlow(fullFrameBytes);
        let offset = 0;
        while (offset < fullFrameBytes) {
          const bytesRead = readSync(
            fd,
            buf,
            offset,
            fullFrameBytes - offset,
            slot * fullFrameBytes + offset,
          );
          if (bytesRead <= 0) {
            throw new Error(
              `Short read from preloaded cache for ${filePath} at pts=${targetPts}.`,
            );
          }
          offset += bytesRead;
        }
        return {
          data: new Uint8ClampedArray(
            buf.buffer,
            buf.byteOffset,
            fullFrameBytes,
          ),
          width,
          height,
        };
      }

      const cacheKey = `${targetPts}:${width}x${height}`;
      const cached = cacheGet(cacheKey);
      if (cached) {
        return { data: cached, width, height };
      }

      const targetSec = (targetPts * meta.timeBaseNum) / meta.timeBaseDen;
      const scalePart =
        width !== meta.width || height !== meta.height
          ? `,scale=${width}:${height}:flags=area`
          : "";
      const vf = `select='eq(pts\\,${targetPts})'${scalePart},setpts=N`;
      const tailArgs = [
        "-vf",
        vf,
        "-fps_mode",
        "passthrough",
        "-frames:v",
        "1",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgba",
        "pipe:1",
      ];
      const maxBuffer = expectedBytes + 1024 * 1024;
      const attempts: string[][] = [
        [
          "-nostdin",
          "-v",
          "error",
          "-copyts",
          "-ss",
          Math.max(0, targetSec - 0.05).toFixed(6),
          "-i",
          filePath,
          ...tailArgs,
        ],
        [
          "-nostdin",
          "-v",
          "error",
          "-copyts",
          "-ss",
          Math.max(0, targetSec - 1.5).toFixed(6),
          "-i",
          filePath,
          ...tailArgs,
        ],
        ["-nostdin", "-v", "error", "-copyts", "-i", filePath, ...tailArgs],
      ];

      for (const args of attempts) {
        const pixels = await runFfmpegRawRgba(args, expectedBytes, maxBuffer);
        if (pixels) {
          cacheSet(cacheKey, pixels);
          return { data: pixels, width, height };
        }
      }

      throw new Error(
        `FFmpeg could not decode RGBA pixels from ${filePath} at ${timeSeconds}s (pts=${targetPts}, ${width}x${height}).`,
      );
    },
    close() {
      lru.clear();
      cleanupTemp();
    },
  };
}

export async function decodeImageRgba(filePath: string): Promise<FrameRgba> {
  assertFfmpegAvailable();
  const meta = probeVideo(filePath);
  const expectedBytes = meta.width * meta.height * 4;
  const pixels = await runFfmpegRawRgba(
    [
      "-nostdin",
      "-v",
      "error",
      "-i",
      filePath,
      "-frames:v",
      "1",
      "-f",
      "rawvideo",
      "-pix_fmt",
      "rgba",
      "pipe:1",
    ],
    expectedBytes,
    expectedBytes + 1024 * 1024,
  );
  if (!pixels) {
    throw new Error(`FFmpeg could not decode image ${filePath}`);
  }
  return { data: pixels, width: meta.width, height: meta.height };
}
