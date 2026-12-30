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

export function retainedVideos() {
  const videos = new Set<string>();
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
  videos.add("demo5.mp4");
  return videos;
}
