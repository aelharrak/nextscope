#!/usr/bin/env node
"use strict";
// Opt-in PostToolUse hook: after an edit to a sensitive Next.js file, re-scan the app and
// tell Claude about medium-or-worse findings located in that file. Never blocks the edit.

const fs = require("node:fs");
const path = require("node:path");

const WATCHED = /(^|[\\/])(next\.config\.[cm]?[jt]s|middleware\.[jt]s|proxy\.[jt]s|Dockerfile|\.env[^\\/]*)$/;

function nextRoot(start) {
  for (let dir = start; ; dir = path.dirname(dir)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
      if ({ ...pkg.dependencies, ...pkg.devDependencies }.next) return dir;
    } catch {
      // no readable package.json here; keep walking up
    }
    if (path.dirname(dir) === dir) return null;
  }
}

function findingsFor(filePath) {
  const core = require(path.join(__dirname, "..", "skills", "nextscope", "scripts", "nextscope-core.js"));
  const root = nextRoot(path.dirname(path.resolve(filePath)));
  if (!root) return [];
  const audit = new core.Audit("repo", { mode: "repo", repo: root });
  const scanner = new core.RepoScanner(root, audit);
  scanner.load();
  scanner.run();
  const rel = path.relative(root, path.resolve(filePath)).split(path.sep).join("/");
  return audit
    .report()
    .findings.filter((f) => core.SEVERITY_RANK[f.severity] <= core.SEVERITY_RANK.medium)
    .filter((f) => String(f.location || "").replace(/:\d+(:\d+)?$/, "") === rel);
}

function main(raw) {
  if (process.env.NEXTSCOPE_AUTOSCAN !== "1") return null;
  const input = JSON.parse(raw || "{}");
  const filePath = input.tool_input && input.tool_input.file_path;
  if (!filePath || !WATCHED.test(filePath)) return null;
  const hits = findingsFor(filePath);
  if (!hits.length) return null;
  const lines = hits.map((f) => `- [${f.severity}] ${f.id} ${f.title} (${f.location}) — ${f.recommendation}`);
  return {
    hookSpecificOutput: {
      hookEventName: "PostToolUse",
      additionalContext: `Nextscope found ${hits.length} issue(s) in ${filePath} after this edit:\n${lines.join("\n")}`,
    },
  };
}

if (require.main === module) {
  let raw = "";
  process.stdin.on("data", (chunk) => (raw += chunk));
  process.stdin.on("end", () => {
    try {
      const out = main(raw);
      if (out) process.stdout.write(JSON.stringify(out));
    } catch (error) {
      if (process.env.NEXTSCOPE_DEBUG) console.error(error);
    }
    process.exitCode = 0;
  });
}

module.exports = { main, WATCHED };
