import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import test from "node:test";
import { fileURLToPath, URL } from "node:url";

const log = "PICSEW-IMPROVEMENT-LOG.md";
const checker = fileURLToPath(
  new URL("./check-improvement-log.mjs", import.meta.url),
);
const before = `## 2026-12-24 · scroll-01 · 改动前

- 问题与原因 — A sticky bar hides the final paragraph.
- 预期 — Show the final line once.
- 环境 — Local Chromium
`;
const after = `## 2026-12-24 · scroll-01 · 评估后

- 实际改动 — Check the tail in \`app.ts\`.
- 结果与证据 — The tail test passed.
`;
const pair = before + "\n" + after;

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "picsew-log-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = { ...process.env };
  for (const name of Object.keys(env))
    if (name.startsWith("GIT_")) delete env[name];
  const git = (...args) => execFileSync("git", args, { cwd, env });
  const write = (path, value) => writeFileSync(join(cwd, path), value);
  git("init", "-q");
  git("config", "user.name", "Fixture");
  git("config", "user.email", "fixture@example.invalid");
  git("config", "core.hooksPath", "/dev/null");
  git("config", "commit.gpgSign", "false");
  write("app.ts", "original");
  git("add", ".");
  git("commit", "-qm", "base");
  const base = git("rev-parse", "HEAD").toString().trim();
  write("app.ts", "updated");
  git("add", "app.ts");
  const stage = (entry) => {
    write(log, entry);
    git("add", log);
  };
  const check = (expected, ...args) => {
    const result = spawnSync(
      process.execPath,
      [checker, ...(args.length ? args : ["--staged"])],
      { cwd, env, encoding: "utf8" },
    );
    assert.equal(result.status, expected ? 0 : 1, result.stderr);
    if (!expected) assert.match(result.stderr, /PICSEW-IMPROVEMENT-LOG/);
  };
  return { git, base, write, stage, check };
}

test("unstaged notes, partial records, unrelated files and backfills cannot cover a change", (t) => {
  const { write, stage, check } = fixture(t);
  write(log, pair);
  check(false);
  for (const invalid of [
    before,
    after + before,
    pair.replace("app.ts", "other.ts"),
    pair.replace("Local Chromium", " "),
    pair.replace("改动前", "历史补记").replace(/^## .*评估后/m, ""),
  ]) {
    stage(invalid);
    check(false);
  }
  stage(pair);
  check(true);
  write("second.md", "another change");
  // Keep this change unstaged. It must not affect the candidate.
  check(true);
});

test("a later change must append fresh evidence for every touched path", (t) => {
  const { git, stage, write, check } = fixture(t);
  stage(pair);
  git("commit", "-qm", "introduce log");
  write("app.ts", "again");
  write("second.md", "docs");
  git("add", ".");
  const next = pair.replaceAll("scroll-01", "scroll-02");
  const full = next.replace("`app.ts`", "`app.ts` and `second.md`");
  check(false);
  stage(pair + next);
  check(false);
  stage(pair.replace("sticky", "fixed") + full);
  check(false);
  stage(pair + full.replaceAll("scroll-02", "scroll-01"));
  check(false);
  stage(pair + full);
  check(true);
});

test("PR inspection reads committed snapshots from adoption, independent of the index", (t) => {
  const { git, base, stage, write, check } = fixture(t);
  git("commit", "-qm", "before adoption");
  const range = ["--base", base, "--head", "HEAD"];
  check(false, ...range);
  write("app.ts", "with log");
  stage(pair);
  git("commit", "-qam", "document change");
  check(true, ...range);
  write("app.ts", "unrecorded");
  git("add", ".");
  git("commit", "-qm", "missing");
  stage(pair + pair.replaceAll("scroll-01", "scroll-02"));
  check(false, ...range);
});
