#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const core = require("./nextscope-core");

const { Audit, RepoScanner, UrlScanner, SEVERITIES, SEVERITY_RANK, ScanError, VERSION, merge_reports, write_outputs, apply_baseline, compare_reports } = core;

const DEFAULT_TEMPLATE = path.join(__dirname, "..", "templates", "report.html");

function parseFormats(value) {
  const items = new Set(
    value
      .split(",")
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean)
  );
  const allowed = new Set(["json", "md", "html", "sarif"]);
  const unknown = [...items].filter((item) => !allowed.has(item));
  if (unknown.length) {
    throw new Error(`Unknown format(s): ${unknown.sort().join(", ")}`);
  }
  if (!items.size) {
    throw new Error("At least one format is required");
  }
  return items;
}

function outBase(value) {
  let parsed = path.resolve(value.replace(/^~(?=\/|$)/, process.env.HOME || process.env.USERPROFILE || ""));
  const ext = path.extname(parsed).toLowerCase();
  if ([".json", ".md", ".html", ".sarif"].includes(ext)) {
    parsed = parsed.slice(0, -ext.length);
  }
  return parsed;
}

function hasNextDep(packagePath) {
  try {
    const data = JSON.parse(fs.readFileSync(packagePath, "utf8"));
    const deps = { ...(data.dependencies || {}), ...(data.devDependencies || {}) };
    return Object.prototype.hasOwnProperty.call(deps, "next");
  } catch {
    return false;
  }
}

function resolveRepoRoot(raw) {
  const root = path.resolve(raw.replace(/^~(?=\/|$)/, process.env.HOME || process.env.USERPROFILE || ""));
  if (!fs.statSync(root, { throwIfNoEntry: false })?.isDirectory()) {
    throw new ScanError(`Repository path is not a directory: ${root}`);
  }

  const packagePath = path.join(root, "package.json");
  if (fs.existsSync(packagePath) && hasNextDep(packagePath)) {
    return { root, candidates: [root] };
  }

  const candidates = [];
  const seen = new Set();
  // Walk up to 3 levels of subdirectories for package.json files.
  const queue = [["", root]];
  while (queue.length) {
    const [rel, dir] = queue.shift();
    const depth = rel ? rel.split("/").length : 0;
    if (depth >= 3) continue;
    let items;
    try {
      items = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const item of items.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!item.isDirectory()) continue;
      const childRel = rel ? `${rel}/${item.name}` : item.name;
      if (childRel === "node_modules" || childRel === ".next") continue;
      const childDir = path.join(dir, item.name);
      const childPackage = path.join(childDir, "package.json");
      if (fs.existsSync(childPackage) && hasNextDep(childPackage) && !seen.has(childDir)) {
        seen.add(childDir);
        candidates.push(childDir);
      }
      queue.push([childRel, childDir]);
    }
  }
  if (candidates.length) {
    return { root: candidates[0], candidates };
  }
  throw new ScanError(
    `No Next.js application found under ${root}. Expected a package.json with a 'next' dependency.`
  );
}

function loadTemplate(custom) {
  const target = custom
    ? custom.replace(/^~(?=\/|$)/, process.env.HOME || process.env.USERPROFILE || "")
    : DEFAULT_TEMPLATE;
  if (!fs.existsSync(target)) {
    throw new ScanError(`HTML template not found: ${target}`);
  }
  return fs.readFileSync(target, "utf8");
}

function printSummary(report, written, quiet) {
  if (quiet) return;
  const target = report.target || {};
  const summary = report.summary || {};
  const counts = summary.counts || {};
  console.log(`Nextscope ${report.version || VERSION}`);
  console.log(`Target: ${target.repo || target.url || "unknown"}`);
  if (target.mode === "both") {
    console.log(`Sources: ${target.repo || ""} + ${target.url || ""}`);
  }
  console.log(`Score: ${summary.score || 0}/100 (${summary.grade || "F"})`);
  console.log("Severity: " + SEVERITIES.map((name) => `${cap(name)} ${counts[name] || 0}`).join(" | "));
  if (written && written.length) {
    console.log("Wrote:");
    for (const file of written) console.log(`  - ${file}`);
  }
  if (report.limitations && report.limitations.length) {
    console.log("Limitations:");
    for (const limitation of report.limitations.slice(0, 3)) console.log(`  - ${limitation}`);
  }
}

function cap(value) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

// Returns 1 when a finding meets the threshold. With a baseline, only new findings count.
function failCode(report, failOn) {
  if (failOn === "none") return 0;
  const threshold = SEVERITY_RANK[failOn];
  if (threshold === undefined) throw new ScanError(`Unknown --fail-on severity: ${failOn}`);
  const hit = (report.findings || []).some(
    (f) => f.baseline !== "existing" && (SEVERITY_RANK[f.severity] ?? 99) <= threshold
  );
  return hit ? 1 : 0;
}

function readReport(file) {
  const input = file.replace(/^~(?=\/|$)/, process.env.HOME || process.env.USERPROFILE || "");
  try {
    return JSON.parse(fs.readFileSync(input, "utf8"));
  } catch (error) {
    throw new ScanError(`Cannot read report ${input}: ${error.message}`);
  }
}

// Shared tail of repo/url/merge: baseline, write, summary, exit code.
function finish(report, options) {
  if (options.baseline) apply_baseline(report, readReport(options.baseline), options.baseline);
  const written = writeAll(report, outBase(options.out), options.formats, options.template);
  printSummary(report, written, options.quiet);
  return failCode(report, options.failOn);
}

function writeAll(report, base, formats, templateArg) {
  const template = loadTemplate(templateArg);
  return write_outputs(report, base, formats, template);
}

function cmdRepo(options) {
  const { root, candidates } = resolveRepoRoot(options.path);
  if (candidates.length > 1 && !options.quiet) {
    console.log(
      `Monorepo note: ${candidates.length} Next.js packages found; auditing ${root}. ` +
        "Run once per application for complete coverage."
    );
  }
  const audit = new Audit("repo", { mode: "repo", repo: root });
  const scanner = new RepoScanner(root, audit, { max_files: options.maxFiles, run_audit: options.audit });
  scanner.load();
  scanner.run();
  const report = audit.report();
  if (candidates.length > 1) {
    report.limitations.push(
      `Monorepo detected with ${candidates.length} Next.js packages; only ${root} was audited.`
    );
  }
  return finish(report, options);
}

async function cmdUrl(options) {
  const audit = new Audit("url", { mode: "url", url: options.url });
  const scanner = new UrlScanner(options.url, audit, {
    timeout: options.timeout,
    probe: options.probe,
    lighthouse: options.lighthouse,
    meta: !options.noMeta,
  });
  await scanner.run();
  const report = audit.report();
  return finish(report, options);
}

function cmdMerge(options) {
  const inputs = options.inputs.map((item) =>
    item.replace(/^~(?=\/|$)/, process.env.HOME || process.env.USERPROFILE || "")
  );
  const report = merge_reports(inputs);
  return finish(report, options);
}

function cmdRender(options) {
  const report = readReport(options.input);
  const written = writeAll(report, outBase(options.out), options.formats, options.template);
  printSummary(report, written, options.quiet);
  return 0;
}

function cmdDiff(options) {
  const diff = compare_reports(readReport(options.inputs[0]), readReport(options.inputs[1]));
  if (options.json) {
    console.log(JSON.stringify(diff, null, 2));
  } else {
    const sign = diff.score_delta > 0 ? "+" : "";
    console.log(`Score: ${diff.score_before} -> ${diff.score_after} (${sign}${diff.score_delta})`);
    console.log(`New: ${diff.added.length} | Fixed: ${diff.fixed.length} | Unchanged: ${diff.existing.length}`);
    for (const [label, items] of [["New", diff.added], ["Fixed", diff.fixed]]) {
      for (const f of items) console.log(`  ${label === "New" ? "+" : "-"} [${f.severity}] ${f.title}${f.location ? ` (${f.location})` : ""}`);
    }
  }
  return failCode({ findings: diff.added }, options.failOn);
}

function usage() {
  return [
    "usage: nextscope.js [--version] <command> [options]",
    "",
    "Read-only performance, security, and quality audit for Next.js applications.",
    "",
    "commands:",
    "  repo [path]           Audit a local Next.js repository",
    "  url <url>             Audit a deployed URL passively",
    "  merge <inputs...>     Merge repository and URL JSON reports",
    "  render <input>        Regenerate report formats from a JSON report",
    "  diff <old> <new>      Compare two JSON reports: new, fixed, score delta",
    "",
    "run 'nextscope.js <command> --help' for command options.",
  ].join("\n");
}

function commandUsage(name) {
  const blocks = {
    repo: [
      "usage: nextscope.js repo [path] [options]",
      "",
      "Audit a local Next.js repository.",
      "",
      "  path                  Application root or monorepo path (default: .)",
      "  --audit               Run npm audit (requires network and package-lock.json)",
      "  --max-files <n>       Maximum files to read (default: 12000)",
      "  --out <base>          Output base path (default: nextscope-report)",
      "  --format <list>       Comma-separated formats: json,md,html,sarif (default: json,md,html)",
      "  --template <path>     Path to a custom HTML report template",
      "  --quiet               Only print errors",
      "  --fail-on <severity>  Exit 1 when a finding at or above this severity exists",
      "  --baseline <json>     Previous report; marks findings new/existing and --fail-on counts only new ones",
    ],
    url: [
      "usage: nextscope.js url <url> [options]",
      "",
      "Audit a deployed URL passively.",
      "",
      "  --timeout <seconds>   Request timeout in seconds (default: 20)",
      "  --probe               Probe known sensitive paths; authorized targets only",
      "  --lighthouse          Run Lighthouse (requires Node/Chrome; slow)",
      "  --no-meta             Skip robots.txt and sitemap.xml checks",
      "  --out <base>          Output base path (default: nextscope-report)",
      "  --format <list>       Comma-separated formats: json,md,html,sarif (default: json,md,html)",
      "  --template <path>     Path to a custom HTML report template",
      "  --quiet               Only print errors",
      "  --fail-on <severity>  Exit 1 when a finding at or above this severity exists",
      "  --baseline <json>     Previous report; marks findings new/existing and --fail-on counts only new ones",
    ],
    merge: [
      "usage: nextscope.js merge <inputs...> [options]",
      "",
      "Merge repository and URL JSON reports.",
      "",
      "  --out <base>          Output base path (default: nextscope-report)",
      "  --format <list>       Comma-separated formats: json,md,html,sarif (default: json,md,html)",
      "  --template <path>     Path to a custom HTML report template",
      "  --quiet               Only print errors",
      "  --fail-on <severity>  Exit 1 when a finding at or above this severity exists",
      "  --baseline <json>     Previous report; marks findings new/existing and --fail-on counts only new ones",
    ],
    render: [
      "usage: nextscope.js render <input> [options]",
      "",
      "Regenerate report formats from a JSON report.",
      "",
      "  --out <base>          Output base path (default: nextscope-report)",
      "  --format <list>       Comma-separated formats: json,md,html,sarif (default: json,md,html)",
      "  --template <path>     Path to a custom HTML report template",
      "  --quiet               Only print errors",
    ],
    diff: [
      "usage: nextscope.js diff <old.json> <new.json> [options]",
      "",
      "Compare two reports by finding fingerprint.",
      "",
      "  --json                Print the comparison as JSON",
      "  --fail-on <severity>  Exit 1 when a new finding at or above this severity exists",
    ],
  };
  return (blocks[name] || usage()).join("\n");
}

// Returns true when arg is a shared output option (consuming its value from argv).
function takeOutputOption(arg, argv, options) {
  switch (arg) {
    case "--out":
      options.out = argv.shift();
      return true;
    case "--format":
      options.formats = parseFormats(argv.shift());
      return true;
    case "--template":
      options.template = argv.shift();
      return true;
    case "--quiet":
      options.quiet = true;
      return true;
    case "--fail-on":
      options.failOn = argv.shift();
      return true;
    case "--baseline":
      options.baseline = argv.shift();
      return true;
    default:
      return false;
  }
}

function parseOutputOptions(argv, options) {
  while (argv.length) {
    const arg = argv.shift();
    if (takeOutputOption(arg, argv, options)) continue;
    if (arg === "--help") {
      console.log(commandUsage(options._command));
      process.exit(0);
    }
    throw new Error(`Unknown option: ${arg}\n\n${commandUsage(options._command)}`);
  }
  if (!options.formats) options.formats = new Set(["json", "md", "html"]);
  if (!options.out) options.out = "nextscope-report";
  if (!options.failOn) options.failOn = "none";
}

function parse(argv) {
  if (argv.includes("--version")) {
    console.log(`nextscope.js ${VERSION}`);
    process.exit(0);
  }
  if (!argv.length || argv[0] === "--help" || argv[0] === "-h") {
    console.log(usage());
    process.exit(argv.length ? 0 : 1);
  }
  const command = argv.shift();
  const options = { _command: command };
  if (command === "repo") {
    options.path = ".";
    options.audit = false;
    options.maxFiles = 12000;
    while (argv.length) {
      const arg = argv.shift();
      switch (arg) {
        case "--audit":
          options.audit = true;
          break;
        case "--max-files":
          options.maxFiles = parseInt(argv.shift(), 10);
          break;
        case "--help":
          console.log(commandUsage("repo"));
          process.exit(0);
          break;
        default:
          if (takeOutputOption(arg, argv, options)) break;
          if (arg.startsWith("-")) {
            throw new Error(`Unknown option: ${arg}\n\n${commandUsage("repo")}`);
          }
          options.path = arg;
          break;
      }
    }
    parseOutputOptions(argv, options);
    return { command, options };
  }
  if (command === "url") {
    options.timeout = 20;
    options.probe = false;
    options.lighthouse = false;
    options.noMeta = false;
    while (argv.length) {
      const arg = argv.shift();
      switch (arg) {
        case "--timeout":
          options.timeout = parseInt(argv.shift(), 10);
          break;
        case "--probe":
          options.probe = true;
          break;
        case "--lighthouse":
          options.lighthouse = true;
          break;
        case "--no-meta":
          options.noMeta = true;
          break;
        case "--help":
          console.log(commandUsage("url"));
          process.exit(0);
          break;
        default:
          if (takeOutputOption(arg, argv, options)) break;
          if (arg.startsWith("-")) {
            throw new Error(`Unknown option: ${arg}\n\n${commandUsage("url")}`);
          }
          if (options.url) throw new Error("url accepts exactly one URL");
          options.url = arg;
          break;
      }
    }
    if (!options.url) throw new Error("url requires a URL argument");
    parseOutputOptions(argv, options);
    return { command, options };
  }
  if (command === "merge") {
    options.inputs = [];
    while (argv.length) {
      const arg = argv.shift();
      if (arg.startsWith("-")) {
        if (arg === "--help") {
          console.log(commandUsage("merge"));
          process.exit(0);
        }
        argv.unshift(arg);
        break;
      }
      options.inputs.push(arg);
    }
    if (!options.inputs.length) throw new Error("merge requires at least one JSON report");
    parseOutputOptions(argv, options);
    return { command, options };
  }
  if (command === "render") {
    while (argv.length) {
      const arg = argv.shift();
      if (arg.startsWith("-") && arg !== "--help") {
        argv.unshift(arg);
        break;
      }
      if (arg === "--help") {
        console.log(commandUsage("render"));
        process.exit(0);
      }
      options.input = arg;
      break;
    }
    if (!options.input) throw new Error("render requires a JSON report path");
    parseOutputOptions(argv, options);
    return { command, options };
  }
  if (command === "diff") {
    options.inputs = [];
    options.failOn = "none";
    while (argv.length) {
      const arg = argv.shift();
      if (arg === "--help") {
        console.log(commandUsage("diff"));
        process.exit(0);
      } else if (arg === "--json") options.json = true;
      else if (arg === "--fail-on") options.failOn = argv.shift();
      else if (arg.startsWith("-")) throw new Error(`Unknown option: ${arg}\n\n${commandUsage("diff")}`);
      else options.inputs.push(arg);
    }
    if (options.inputs.length !== 2) throw new Error("diff requires exactly two JSON reports: <old> <new>");
    return { command, options };
  }
  throw new Error(`Unknown command: ${command}\n\n${usage()}`);
}

function reportError(error) {
  console.error(`error: ${error && error.message ? error.message : error}`);
  return 2;
}

// Returns an exit code; the url command returns a Promise of one because the scan is async.
function main(argv) {
  try {
    const { command, options } = parse(argv);
    if (command === "repo") return cmdRepo(options);
    if (command === "url") return cmdUrl(options).catch(reportError);
    if (command === "merge") return cmdMerge(options);
    if (command === "render") return cmdRender(options);
    if (command === "diff") return cmdDiff(options);
    return 2;
  } catch (error) {
    return reportError(error);
  }
}

if (require.main === module) {
  Promise.resolve(main(process.argv.slice(2))).then((code) => {
    process.exitCode = code || 0;
  });
}

module.exports = { main, parse, outBase, parseFormats, resolveRepoRoot };
