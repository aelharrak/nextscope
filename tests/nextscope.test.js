"use strict";

// Unit tests for the Nextscope scanner.
//
// Run from the project root:
//
//     node --test tests/nextscope.test.js

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const SKILL = path.join(ROOT, "skills", "nextscope");

const core = require(path.join(SKILL, "scripts", "nextscope-core"));
const packagePlugins = require(path.join(ROOT, "scripts", "package_plugins"));

test("redact keeps only a short prefix and suffix", () => {
  const value = "sk_live_abcdefghijklmnop";
  const redacted = core.redact(value);
  assert.equal(redacted, "sk_l…mnop");
  assert.ok(!redacted.includes("abcdefghijkl"));
});

test("redact short value is hidden", () => {
  assert.equal(core.redact("abc"), "[redacted]");
});

test("bare wildcard is flagged", () => {
  assert.ok(core._csp_bare_wildcard("default-src *; script-src *"));
  assert.ok(core._csp_bare_wildcard("default-src 'self'; img-src *"));
});

test("scoped wildcards are not flagged", () => {
  assert.ok(!core._csp_bare_wildcard("default-src 'self'; script-src https://*.example.com"));
  assert.ok(!core._csp_bare_wildcard("default-src 'self'; img-src *.example.com"));
  assert.ok(!core._csp_bare_wildcard("default-src 'self'; script-src 'self' 'unsafe-inline'"));
  assert.ok(!core._csp_bare_wildcard("default-src 'self'; connect-src localhost:*"));
});

test("directives with bare wildcards are reported by name", () => {
  const csp = "default-src 'self'; img-src 'self' data: *; script-src 'self'";
  assert.deepEqual(core._csp_bare_wildcard_directives(csp), ["img-src"]);
  assert.ok(!core._csp_bare_wildcard_directives(csp).some((item) => core.SCRIPT_CSP_DIRECTIVES.has(item)));
});

test("real secret names are flagged", () => {
  for (const name of [
    "NEXT_PUBLIC_STRIPE_SECRET_KEY",
    "NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY",
    "NEXT_PUBLIC_AWS_ACCESS_KEY_ID",
    "NEXT_PUBLIC_APP_PASSWORD",
    "NEXT_PUBLIC_PRIVATE_KEY",
  ]) {
    assert.ok(core.PUBLIC_SECRET_RE.test(name), name);
  }
});

test("public identifiers are not flagged as secrets", () => {
  for (const name of [
    "NEXT_PUBLIC_KEYCLOAK_URL",
    "NEXT_PUBLIC_KEYCLOAK_CLIENT_ID",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "NEXT_PUBLIC_FIREBASE_API_KEY",
    "NEXT_PUBLIC_MAPBOX_TOKEN",
    "NEXT_PUBLIC_BASE_URL",
  ]) {
    assert.ok(!core.PUBLIC_SECRET_RE.test(name), name);
  }
});

test("info findings do not lower the domain score", () => {
  const audit = new core.Audit("repo", { mode: "repo", repo: "/tmp/app" });
  audit.add("security", "info", "Informational", "No action.");
  const report = audit.report();
  assert.equal(report.summary.domains.security.score, 100);
  assert.equal(report.summary.grade, "A");
});

test("critical finding penalty is capped at zero", () => {
  const audit = new core.Audit("repo", { mode: "repo", repo: "/tmp/app" });
  for (let index = 0; index < 4; index++) {
    audit.add("security", "critical", `Critical ${index}`, "Bad.", { location: `file${index}.ts` });
  }
  const report = audit.report();
  assert.equal(report.summary.domains.security.score, 0);
  assert.equal(report.summary.grade, "F");
});

test("unassessed domains are excluded", () => {
  const audit = new core.Audit("url", { mode: "url", url: "https://example.com" });
  audit.add("seo", "medium", "Missing description", "No description.");
  audit.check("url.seo", "seo", "warn", "Missing description");
  const report = audit.report();
  assert.ok(report.summary.domains.seo.assessed);
  assert.equal(report.summary.domains.clean_code.score, null);
  assert.ok(!report.summary.domains.clean_code.assessed);
  assert.equal(report.summary.score, 93);
});

test("duplicate findings are merged and severity escalates", () => {
  const audit = new core.Audit("repo", { mode: "repo", repo: "/tmp/app" });
  const first = audit.add("security", "low", "Same issue", "First.", { location: "a.ts" });
  const second = audit.add("security", "high", "Same issue", "Second.", { location: "a.ts" });
  assert.equal(first, second);
  assert.equal(audit.findings.length, 1);
  assert.equal(first.severity, "high");
});

test("finding ids are stable per domain", () => {
  const audit = new core.Audit("repo", { mode: "repo", repo: "/tmp/app" });
  const a = audit.add("security", "high", "A", "A");
  const b = audit.add("security", "high", "B", "B");
  const c = audit.add("performance", "high", "C", "C");
  assert.equal(a.id, "SEC-001");
  assert.equal(b.id, "SEC-002");
  assert.equal(c.id, "PERF-001");
});

test("merge deduplicates and renumbers", () => {
  const first = new core.Audit("repo", { mode: "repo", repo: "/tmp/app" });
  first.add("security", "high", "Same issue", "From repo.", { location: "a.ts" });
  first.add("security", "medium", "Repo only", "From repo.", { location: "b.ts" });

  const second = new core.Audit("url", { mode: "url", url: "https://example.com" });
  second.add("security", "critical", "Same issue", "From url.", { location: "a.ts" });
  second.add("seo", "low", "URL only", "From url.", { location: "https://example.com" });

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "nextscope-test-"));
  try {
    const paths = [];
    for (const [name, report] of [["repo", first.report()], ["url", second.report()]]) {
      const file = path.join(tmp, `${name}.json`);
      fs.writeFileSync(file, JSON.stringify(report), "utf8");
      paths.push(file);
    }
    const merged = core.merge_reports(paths);

    assert.equal(merged.target.mode, "both");
    const same = merged.findings.filter((item) => item.title === "Same issue");
    assert.equal(same.length, 1);
    assert.equal(same[0].severity, "critical");
    assert.equal(same[0].source, "both");
    const ids = merged.findings.map((item) => item.id);
    assert.equal(ids.length, new Set(ids).size);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("package_plugins builds three archives", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "nextscope-plugins-"));
  try {
    for (const host of ["claude", "codex", "gemini"]) {
      const archive = packagePlugins.buildHost(host, packagePlugins.HOSTS[host], tmp);
      assert.ok(fs.statSync(archive).isFile());
      const zip = fs.readFileSync(archive);
      const names = zipEntryNames(zip);
      for (const skill of ["nextscope", "nextjs-fix", "nextjs-upgrade", "nextjs-fingerprint-hardening"]) {
        assert.ok(names.some((name) => name.endsWith(`/skills/${skill}/SKILL.md`)), `${host} ${skill}`);
      }
      if (host === "claude") {
        for (const file of [".mcp.json", "mcp/server.js", "hooks/hooks.json", "hooks/post-edit-scan.js", "agents/nextscope-validator.md", "commands/nextjs-fix.md"]) {
          assert.ok(names.includes(`nextscope-claude/${file}`), file);
        }
      }
      if (host === "gemini") assert.ok(names.includes("nextscope-gemini/mcp/server.js"));
      assert.ok(names.some((name) => name.endsWith("/schema/report.schema.json")), `${host} schema`);
      assert.ok(!names.some((name) => name.includes("/.git/") || name.includes("__pycache__")));
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

function zipEntryNames(zip) {
  const names = [];
  let offset = 0;
  while (offset + 4 <= zip.length) {
    const signature = zip.readUInt32LE(offset);
    if (signature !== 0x04034b50) break;
    const nameLength = zip.readUInt16LE(offset + 26);
    const extraLength = zip.readUInt16LE(offset + 28);
    const compressedSize = zip.readUInt32LE(offset + 18);
    names.push(zip.slice(offset + 30, offset + 30 + nameLength).toString("utf8"));
    offset += 30 + nameLength + extraLength + compressedSize;
  }
  return names;
}

test("vulnerable fixture produces expected findings", () => {
  const fixture = path.join(ROOT, "tests", "fixtures", "vulnerable-app");
  assert.ok(fs.existsSync(path.join(fixture, "package.json")));

  const audit = new core.Audit("repo", { mode: "repo", repo: fixture });
  const scanner = new core.RepoScanner(fixture, audit);
  scanner.load();
  scanner.run();
  const report = audit.report();

  const titles = new Set(report.findings.map((item) => item.title));
  assert.ok([...titles].some((title) => title.includes("NEXT_PUBLIC_")));
  assert.ok([...titles].some((title) => title.includes("Server Action")));
  assert.ok([...titles].some((title) => title.includes("Environment file")));
  assert.ok(report.summary.score < 60);
  assert.ok(["D", "F"].includes(report.summary.grade));
});

test("repo and url accept shared output options mixed with their own", () => {
  const cli = require(path.join(SKILL, "scripts", "nextscope"));
  const repo = cli.parse(["repo", "app", "--out", "x", "--audit", "--format", "json", "--quiet", "--fail-on", "high"]).options;
  assert.equal(repo.path, "app");
  assert.equal(repo.out, "x");
  assert.equal(repo.audit, true);
  assert.deepEqual([...repo.formats], ["json"]);
  assert.equal(repo.quiet, true);
  assert.equal(repo.failOn, "high");

  const url = cli.parse(["url", "https://example.com", "--out", "y", "--probe"]).options;
  assert.equal(url.out, "y");
  assert.equal(url.probe, true);

  assert.throws(() => cli.parse(["repo", "--bogus"]), /Unknown option: --bogus/);
});

test("CLI writes all three reports for the fixture", () => {
  const cli = require(path.join(SKILL, "scripts", "nextscope"));
  const base = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "nextscope-")), "report");
  const fixture = path.join(ROOT, "tests", "fixtures", "vulnerable-app");
  assert.equal(cli.main(["repo", fixture, "--out", base, "--quiet"]), 0);
  for (const ext of [".json", ".md", ".html"]) assert.ok(fs.statSync(base + ext).size > 0, ext);
});

function scanFixture(name) {
  const fixture = path.join(ROOT, "tests", "fixtures", name);
  const audit = new core.Audit("repo", { mode: "repo", repo: fixture });
  const scanner = new core.RepoScanner(fixture, audit);
  scanner.load();
  scanner.run();
  return audit.report();
}

test("clean fixture has no medium-or-worse findings (false-positive guard)", () => {
  const report = scanFixture("clean-app");
  const serious = report.findings.filter((f) => core.SEVERITY_RANK[f.severity] <= core.SEVERITY_RANK.medium);
  assert.deepEqual(serious.map((f) => f.rule_id), []);
  assert.ok(report.summary.score >= 90, `score ${report.summary.score}`);
});

test("findings carry a stable rule_id and a line-insensitive fingerprint", () => {
  const a = scanFixture("vulnerable-app");
  const b = scanFixture("vulnerable-app");
  assert.deepEqual(a.findings.map((f) => f.fingerprint), b.findings.map((f) => f.fingerprint));
  assert.equal(new Set(a.findings.map((f) => f.fingerprint)).size, a.findings.length);
  for (const f of a.findings) assert.match(f.rule_id, /^[A-Z0-9]+-[a-z0-9-]+$/);
  assert.equal(core.fingerprint_of("security", "X", "a.ts:3"), core.fingerprint_of("security", "X", "a.ts:40"));
  assert.notEqual(core.fingerprint_of("security", "X", "a.ts"), core.fingerprint_of("security", "X", "b.ts"));
});

test("baseline marks new and fixed findings", () => {
  const current = scanFixture("vulnerable-app");
  const baseline = JSON.parse(JSON.stringify(current));
  const removed = baseline.findings.shift();
  baseline.findings.push(Object.assign({}, removed, { title: "Gone", fingerprint: "deadbeefdeadbeef" }));
  core.apply_baseline(current, baseline, "old.json");
  assert.deepEqual(current.summary.baseline, { source: "old.json", new: 1, existing: current.findings.length - 1, fixed: 1, score_delta: 0 });
  assert.equal(current.findings.filter((f) => f.baseline === "new").length, 1);
});

test("SARIF output is valid 2.1.0 with fingerprints and security severities", () => {
  const report = scanFixture("vulnerable-app");
  const sarif = core.render_sarif(report);
  assert.equal(sarif.version, "2.1.0");
  const run = sarif.runs[0];
  const ruleIds = new Set(run.tool.driver.rules.map((r) => r.id));
  for (const result of run.results) {
    assert.ok(ruleIds.has(result.ruleId));
    assert.ok(Number.isInteger(result.ruleIndex));
    assert.match(result.partialFingerprints["nextscope/v1"], /^[0-9a-f]{16}$/);
    for (const loc of result.locations || []) assert.ok(!loc.physicalLocation.artifactLocation.uri.startsWith("/"));
  }
  assert.ok(run.tool.driver.rules.filter((r) => r.properties.tags[0] === "security").every((r) => r.properties["security-severity"]));
  assert.equal(run.invocations[0].executionSuccessful, true);
  assert.equal(run.properties.score, report.summary.score);
  assert.equal(run.properties.grade, report.summary.grade);

  const baseline = new core.Audit("repo", { mode: "repo", repo: "/tmp/app" }).report();
  core.apply_baseline(report, baseline, "old.json");
  const baselined = core.render_sarif(report);
  assert.ok(baselined.runs[0].results.every((result) => result.baselineState === "new"));
});

test("CLI baseline makes --fail-on ignore existing findings; diff reports changes", () => {
  const cli = require(path.join(SKILL, "scripts", "nextscope"));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nextscope-"));
  const fixture = path.join(ROOT, "tests", "fixtures", "vulnerable-app");
  const first = path.join(dir, "first");
  assert.equal(cli.main(["repo", fixture, "--out", first, "--format", "json,sarif", "--quiet", "--fail-on", "high"]), 1);
  assert.ok(fs.statSync(first + ".sarif").size > 0);
  const second = path.join(dir, "second");
  assert.equal(cli.main(["repo", fixture, "--out", second, "--format", "json", "--quiet", "--fail-on", "high", "--baseline", first + ".json"]), 0);
  assert.equal(cli.main(["diff", first + ".json", second + ".json", "--fail-on", "high"]), 0);
});

test("every manifest carries the package version", () => {
  const version = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).version;
  for (const file of [".claude-plugin/plugin.json", ".codex-plugin/plugin.json", "gemini-extension.json"]) {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, file), "utf8"));
    assert.equal(manifest.name, "nextscope", file);
    assert.equal(manifest.version, version, file);
  }
  assert.equal(core.VERSION, version, "nextscope-core VERSION");
  for (const skill of fs.readdirSync(path.join(ROOT, "skills"))) {
    const text = fs.readFileSync(path.join(ROOT, "skills", skill, "SKILL.md"), "utf8");
    const match = /^\s+version:\s*"([^"]+)"/m.exec(text);
    if (match) assert.equal(match[1], version, `skills/${skill}/SKILL.md`);
  }
});

test("URL scan awaits the network and reports findings", async () => {
  const http = require("node:http");
  const server = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/html", "X-Powered-By": "Next.js" });
    res.end("<html><head><title>t</title></head><body><img src=a.png></body></html>");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const cli = require(path.join(SKILL, "scripts", "nextscope"));
    const base = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "nextscope-")), "url");
    const url = `http://127.0.0.1:${server.address().port}/`;
    assert.equal(await cli.main(["url", url, "--out", base, "--format", "json", "--quiet", "--no-meta"]), 0);
    const report = JSON.parse(fs.readFileSync(base + ".json", "utf8"));
    assert.ok(report.checks.length > 0, "checks recorded");
    assert.ok(report.findings.length > 0, "findings recorded");
  } finally {
    server.close();
  }
});

test("MCP server lists tools and scans a repository", async () => {
  const mcp = require(path.join(ROOT, "mcp", "server.js"));
  const init = await mcp.handle({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } });
  assert.equal(init.serverInfo.name, "nextscope");
  const list = await mcp.handle({ id: 2, method: "tools/list" });
  assert.deepEqual(list.tools.map((t) => t.name), ["scan_repo", "scan_url", "diff_reports"]);
  const call = await mcp.handle({ id: 3, method: "tools/call", params: { name: "scan_repo", arguments: { path: path.join(ROOT, "tests", "fixtures", "clean-app") } } });
  assert.ok(!call.isError);
  assert.equal(JSON.parse(call.content[0].text).summary.grade, "A");
  const bad = await mcp.handle({ id: 4, method: "tools/call", params: { name: "scan_url", arguments: { url: "file:///etc/passwd" } } });
  assert.ok(bad.isError);
  assert.equal(await mcp.handle({ method: "notifications/initialized" }), undefined);
});

test("post-edit hook is silent unless opted in, then reports findings for the edited file", () => {
  const hook = require(path.join(ROOT, "hooks", "post-edit-scan.js"));
  const file = path.join(ROOT, "tests", "fixtures", "vulnerable-app", "next.config.js");
  const input = JSON.stringify({ tool_input: { file_path: file } });
  const previous = process.env.NEXTSCOPE_AUTOSCAN;
  try {
    delete process.env.NEXTSCOPE_AUTOSCAN;
    assert.equal(hook.main(input), null);
    process.env.NEXTSCOPE_AUTOSCAN = "1";
    const out = hook.main(input);
    assert.equal(out.hookSpecificOutput.hookEventName, "PostToolUse");
    assert.match(out.hookSpecificOutput.additionalContext, /next\.config\.js/);
    assert.equal(hook.main(JSON.stringify({ tool_input: { file_path: path.join(ROOT, "README.md") } })), null);
  } finally {
    if (previous === undefined) delete process.env.NEXTSCOPE_AUTOSCAN;
    else process.env.NEXTSCOPE_AUTOSCAN = previous;
  }
});

test("published JSON schema matches the report contract", () => {
  const schema = JSON.parse(fs.readFileSync(path.join(ROOT, "schema", "report.schema.json"), "utf8"));
  assert.equal(schema.$schema, "https://json-schema.org/draft/2020-12/schema");
  assert.equal(schema.$id, "https://www.npmjs.com/package/nextscope/schema/report.schema.json");

  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  assert.ok(pkg.files.includes("schema/"), "npm package ships the schema");

  const audit = new core.Audit("repo", { mode: "repo", repo: "/tmp/app" });
  audit.add("security", "high", "Sample", "Sample finding.", { location: "src/a.ts:1" });
  audit.check("project.nextjs", "architecture", "pass", "Next.js detected");
  const report = audit.report();

  for (const key of schema.required) assert.ok(key in report, `missing report key ${key}`);
  for (const key of schema.$defs.finding.required) {
    for (const finding of report.findings) assert.ok(key in finding, `missing finding key ${key}`);
  }
  for (const key of schema.$defs.summary.required) assert.ok(key in report.summary, `missing summary key ${key}`);
  for (const key of schema.$defs.target.required) assert.ok(key in report.target, `missing target key ${key}`);
  for (const key of schema.$defs.check.required) assert.ok(key in report.checks[0], `missing check key ${key}`);

  assert.ok(schema.$defs.finding.properties.rule_id, "finding.rule_id documented");
  assert.ok(schema.$defs.finding.properties.fingerprint, "finding.fingerprint documented");
  assert.deepEqual(schema.$defs.finding.properties.baseline.enum, ["new", "existing"]);
  assert.equal(schema.$defs.summary.properties.baseline.$ref, "#/$defs/baselineSummary");

  const baseline = new core.Audit("repo", { mode: "repo", repo: "/tmp/app" }).report();
  core.apply_baseline(report, baseline, "old.json");
  for (const key of schema.$defs.baselineSummary.required) {
    assert.ok(key in report.summary.baseline, `missing baseline key ${key}`);
  }
  for (const finding of report.findings) {
    assert.ok(schema.$defs.finding.properties.baseline.enum.includes(finding.baseline));
  }

  for (const [name, definition] of Object.entries(schema.$defs)) {
    assert.ok(definition && typeof definition === "object", `invalid definition ${name}`);
  }
});
