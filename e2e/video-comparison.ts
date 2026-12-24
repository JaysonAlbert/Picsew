import { test as base, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const compare = process.env.PICSEW_VIDEO_COMPARE === "1";
export const versions =
  process.env.PICSEW_VIDEO_REVERSE === "1" ? ["v2", "v1"] : ["v1", "v2"];
const processes = new WeakMap<Page, number>();
function directChildren() {
  return execFileSync("ps", ["-axo", "pid=,ppid=,comm="], { encoding: "utf8" })
    .trim()
    .split("\n")
    .map((line) => line.trim().split(/\s+/))
    .filter(
      ([, parent, command]) =>
        Number(parent) === process.pid &&
        command !== "ps" &&
        command !== "/bin/ps",
    )
    .map(([pid]) => Number(pid));
}

// Each timed sample gets a new browser process tree. Keep regular CI on the
// Playwright-managed browser, including the configured mobile device.
export const test = base.extend({
  page: async ({ page, playwright, browserName }, use, info) => {
    if (!compare) {
      await use(page);
      return;
    }
    const {
      channel,
      baseURL,
      locale,
      viewport,
      isMobile,
      hasTouch,
      userAgent,
      deviceScaleFactor,
    } = info.project.use;
    const engine = playwright[browserName];
    const existing = new Set(directChildren());
    const browser = await engine.launch({ channel });
    try {
      const launched = directChildren().filter((pid) => !existing.has(pid));
      if (launched.length !== 1) throw new Error("Cannot isolate browser RSS");
      const isolated = await browser.newPage({
        baseURL,
        locale,
        viewport,
        isMobile,
        hasTouch,
        userAgent,
        deviceScaleFactor,
      });
      processes.set(isolated, launched[0]!);
      await use(isolated);
    } finally {
      await browser.close();
    }
  },
});

function residentKiB(root: number) {
  const rows = execFileSync("ps", ["-axo", "pid=,ppid=,rss="], {
    encoding: "utf8",
  })
    .trim()
    .split("\n");
  const memory = new Map<number, number>(),
    children = new Map<number, number[]>();
  for (const line of rows) {
    const [pid, ppid, rss] = line.trim().split(/\s+/).map(Number) as [
      number,
      number,
      number,
    ];
    memory.set(pid, rss);
    const group = children.get(ppid) ?? [];
    group.push(pid);
    children.set(ppid, group);
  }
  function sum(pid: number): number {
    return (
      (memory.get(pid) ?? 0) +
      (children.get(pid) ?? []).reduce((n, child) => n + sum(child), 0)
    );
  }
  const total = sum(root);
  if (!Number.isFinite(total) || total <= 0)
    throw new Error("No browser RSS samples");
  return total;
}

// Time the user-visible action, including PNG export and preview. Stop
// before decoding reference frames or reading back the output for assertions.
export function startMeasurement(page: Page, version: string, file: string) {
  const pid = processes.get(page);
  if (pid === undefined) return () => {};
  const info = test.info();
  const baseline = residentKiB(pid);
  let peak = baseline,
    samples = 0;
  const sample = () => {
    peak = Math.max(peak, residentKiB(pid));
    samples++;
  };
  const timer = setInterval(sample, 100);
  const stop = () => clearInterval(timer);
  page.once("close", stop);
  const start = performance.now();
  return () => {
    const milliseconds = Math.round(performance.now() - start);
    stop();
    sample();
    const result = {
      version,
      file,
      browser: info.project.name,
      milliseconds,
      baselineKiB: baseline,
      peakKiB: peak,
      increaseKiB: peak - baseline,
      samples,
    };
    writeFileSync(info.outputPath("measurement.json"), JSON.stringify(result));
    console.log("Measured", JSON.stringify(result));
  };
}
