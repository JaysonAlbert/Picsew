import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

function mainCheckout() {
  const gitDir = execFileSync(
    "git",
    ["rev-parse", "--path-format=absolute", "--git-common-dir"],
    { encoding: "utf8" },
  ).trim();
  return path.dirname(gitDir);
}

// Only ignored originals may come from another checkout. Always exercise the
// tracked assets, app and test code from the worktree being validated.
export function recordingPath(file: string) {
  if (
    !existsSync(file) &&
    (file === "demo5.mp4" || file.startsWith("fixtures/recordings/"))
  )
    return path.resolve(mainCheckout(), file);
  return path.resolve(file);
}

export const PUBLIC_VIDEOS = [
  "demo.MP4",
  "demo1.mp4",
  "demo2.mp4",
  "demo3.mp4",
  "demo4.mp4",
  "test-video.mp4",
  "fixtures/floating-overlay/fixed.webm",
  "fixtures/floating-overlay/white.webm",
  "fixtures/floating-overlay/dark.webm",
  "fixtures/floating-overlay/clean.webm",
  "fixtures/floating-overlay/glass.webm",
  "fixtures/floating-overlay/fixed.mp4",
  "fixtures/floating-overlay/white.mp4",
  "fixtures/floating-overlay/dark.mp4",
  "fixtures/floating-overlay/clean.mp4",
  "fixtures/floating-overlay/glass.mp4",
  "fixtures/media-orientation/red-top-blue-bottom.mp4",
] as const;

export const PRIVATE_VIDEOS = [
  "demo5.mp4",
  "fixtures/recordings/floating-arrow-2026-10-01.mp4",
  "fixtures/recordings/scroll-2026-12-24-08-26-48.mp4",
  "fixtures/recordings/scroll-2026-12-24-08-28-04.mp4",
] as const;

export function retainedVideos() {
  const videos = new Set<string>(PUBLIC_VIDEOS);
  function collect(root: string, dir: string, recurse: boolean) {
    const folder = path.join(root, dir);
    if (!existsSync(folder)) return;
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const file = path.posix.join(dir, entry.name);
      if (recurse && entry.isDirectory()) collect(root, file, true);
      else if (/\.(mp4|webm|mov|m4v)$/i.test(file))
        videos.add(file === "demo.mp4" ? "demo.MP4" : file);
    }
  }
  collect(".", "", false);
  collect(".", "fixtures", true);
  collect(mainCheckout(), "fixtures/recordings", true);
  const requirePrivate = process.env.PICSEW_REQUIRE_PRIVATE_VIDEOS === "1";
  for (const file of PRIVATE_VIDEOS) {
    if (requirePrivate || existsSync(recordingPath(file))) {
      videos.add(file);
    }
  }
  return videos;
}
