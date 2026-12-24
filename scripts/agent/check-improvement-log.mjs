import { execFileSync } from "node:child_process";
import console from "node:console";
import process from "node:process";

const log = "PICSEW-IMPROVEMENT-LOG.md";
const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
const heading =
  /^## \d{4}-\d\d-\d\d · ([a-z0-9][a-z0-9-]*) · (改动前|评估后|历史补记)$/gm;
const beforeFields = ["问题与原因", "预期", "环境"];
const afterFields = ["实际改动", "结果与证据"];

function validate(old, current, paths) {
  if (!current.startsWith(old))
    throw Error("Append new entries without editing earlier records.");
  const added = current.slice(old.length);
  const ids = new Set(Array.from(old.matchAll(heading), (m) => m[1]));
  const pending = new Set();
  const entries = [...added.matchAll(heading)];
  if (
    !entries.length ||
    entries.length !== [...added.matchAll(/^## /gm)].length
  )
    throw Error("Append a dated entry using the template.");
  for (const [i, match] of entries.entries()) {
    const [, id, phase] = match;
    const body = added.slice(match.index, entries[i + 1]?.index);
    if (phase === "评估后") {
      if (!pending.delete(id))
        throw Error(`${id} needs a preceding 改动前 entry.`);
    } else {
      if (ids.has(id)) throw Error(`Reuse of attempt ID ${id}.`);
      ids.add(id);
      if (phase === "改动前") pending.add(id);
    }
    const fields =
      phase === "改动前"
        ? beforeFields
        : phase === "评估后"
          ? afterFields
          : [...beforeFields, ...afterFields];
    for (const field of fields) {
      const prefix = `- ${field} — `;
      const value = body
        .split("\n")
        .find((line) => line.startsWith(prefix))
        ?.slice(prefix.length)
        .trim();
      if (!value) throw Error(`${id} needs ${field}.`);
      if (phase === "评估后" && field === "实际改动") {
        for (const [, file] of value.matchAll(/`([^`]+)`/g)) paths.delete(file);
      }
    }
  }
  if (pending.size)
    throw Error(`Missing 评估后 for ${[...pending].join(", ")}.`);
  if (paths.size)
    throw Error(
      `Missing paths in 实际改动 (use backticks): ${[...paths].join(", ")}.`,
    );
}

function readLog(rev) {
  const exists = rev
    ? git("ls-tree", "--name-only", rev, "--", log)
    : git("ls-files", "--cached", "--", log);
  return exists ? git("show", `${rev}:${log}`) : "";
}

function check(base, head, adopting = false) {
  const old = readLog(base);
  const current = readLog(head);
  if (adopting && !old && !current) return;
  const files = git(
    "diff",
    "--no-renames",
    "--name-only",
    "-z",
    base,
    head || "--cached",
    "--",
  );
  if (!files) return;
  const paths = new Set(files.split("\0").filter(Boolean));
  paths.delete(log);
  validate(old, current, paths);
}

try {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--staged") {
    check("HEAD", "");
  } else if (
    args.length === 4 &&
    args[0] === "--base" &&
    args[2] === "--head"
  ) {
    const base = git("merge-base", args[1], args[3]).trim();
    const head = git("rev-parse", "--verify", args[3] + "^{commit}").trim();
    if (!readLog(head)) throw Error("Missing candidate log.");
    // Only commits predating adoption can lack a log. Check each new commit
    // so one recorded change cannot conceal a later edit of the same file.
    const commits = git(
      "rev-list",
      "--first-parent",
      "--reverse",
      `${base}..${head}`,
    ).trim();
    for (const sha of commits.split("\n").filter(Boolean))
      check(sha + "^1", sha, true);
  } else {
    throw Error("Use --staged or --base <target> --head <candidate>.");
  }
  console.log(`${log} verified.`);
} catch (error) {
  console.error(
    `${log}: ${error.message} See docs/templates/picsew-improvement-log.md`,
  );
  process.exitCode = 1;
}
