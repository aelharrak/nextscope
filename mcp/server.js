#!/usr/bin/env node
"use strict";
// Minimal MCP server (stdio, newline-delimited JSON-RPC 2.0) exposing the Nextscope scanner.
// shortcut: no SDK dependency, tools only (no resources/prompts); switch to @modelcontextprotocol/sdk if more is needed.

const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline");

const SKILL = path.join(__dirname, "..", "skills", "nextscope");
const core = require(path.join(SKILL, "scripts", "nextscope-core.js"));
const { resolveRepoRoot } = require(path.join(SKILL, "scripts", "nextscope.js"));

const OUTPUT_SCHEMA_NOTE = "Returns the JSON report: summary (score, grade, counts, domains) and findings (id, rule_id, fingerprint, severity, location, recommendation).";

const TOOLS = [
  {
    name: "scan_repo",
    description: `Read-only static audit of a local Next.js repository. ${OUTPUT_SCHEMA_NOTE}`,
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Absolute path of the app or monorepo root" },
        audit: { type: "boolean", description: "Also run npm audit (network)", default: false },
        baseline: { type: "string", description: "Previous JSON report; marks findings new/existing" },
        out: { type: "string", description: "Optional output base path; writes .json, .md, .html" },
      },
      required: ["path"],
    },
  },
  {
    name: "scan_url",
    description: `Passive audit of a deployed URL (one GET plus robots/sitemap/security.txt). ${OUTPUT_SCHEMA_NOTE} Only set probe on sites the user owns or is authorized to test.`,
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "http(s) URL" },
        probe: { type: "boolean", description: "Request /.env, /.git/config, /package.json. Authorized targets only.", default: false },
        timeout: { type: "number", description: "Request timeout in seconds", default: 20 },
        baseline: { type: "string" },
        out: { type: "string" },
      },
      required: ["url"],
    },
  },
  {
    name: "diff_reports",
    description: "Compare two Nextscope JSON reports by fingerprint: new findings, fixed findings, score delta.",
    inputSchema: {
      type: "object",
      properties: { old: { type: "string" }, new: { type: "string" } },
      required: ["old", "new"],
    },
  },
];

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function finish(report, args) {
  if (args.baseline) core.apply_baseline(report, readJson(args.baseline), args.baseline);
  if (args.out) {
    const template = fs.readFileSync(path.join(SKILL, "templates", "report.html"), "utf8");
    report.written = core.write_outputs(report, path.resolve(args.out), ["json", "md", "html"], template);
  }
  return report;
}

async function callTool(name, args = {}) {
  if (name === "scan_repo") {
    if (typeof args.path !== "string" || !args.path) throw new Error("path is required");
    const { root } = resolveRepoRoot(args.path);
    const audit = new core.Audit("repo", { mode: "repo", repo: root });
    const scanner = new core.RepoScanner(root, audit, { run_audit: Boolean(args.audit) });
    scanner.load();
    scanner.run();
    return finish(audit.report(), args);
  }
  if (name === "scan_url") {
    if (!/^https?:\/\//i.test(String(args.url || ""))) throw new Error("url must start with http:// or https://");
    const audit = new core.Audit("url", { mode: "url", url: args.url });
    const scanner = new core.UrlScanner(args.url, audit, {
      timeout: Number(args.timeout) > 0 ? Number(args.timeout) : 20,
      probe: Boolean(args.probe),
      lighthouse: false,
      meta: true,
    });
    await scanner.run();
    return finish(audit.report(), args);
  }
  if (name === "diff_reports") {
    const diff = core.compare_reports(readJson(args.old), readJson(args.new));
    return diff;
  }
  throw new Error(`Unknown tool: ${name}`);
}

async function handle(message) {
  const { id, method, params = {} } = message;
  switch (method) {
    case "initialize":
      return {
        protocolVersion: params.protocolVersion || "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "nextscope", version: core.VERSION },
      };
    case "ping":
      return {};
    case "tools/list":
      return { tools: TOOLS };
    case "tools/call":
      try {
        const result = await callTool(params.name, params.arguments);
        return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
      } catch (error) {
        return { content: [{ type: "text", text: `error: ${error.message}` }], isError: true };
      }
    default:
      if (id === undefined) return undefined; // notification, no reply
      throw Object.assign(new Error(`Method not found: ${method}`), { code: -32601 });
  }
}

function send(obj) {
  process.stdout.write(JSON.stringify(obj) + "\n");
}

if (require.main === module) {
  const rl = readline.createInterface({ input: process.stdin });
  rl.on("line", async (line) => {
    if (!line.trim()) return;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
      return;
    }
    try {
      const result = await handle(message);
      if (message.id !== undefined && result !== undefined) send({ jsonrpc: "2.0", id: message.id, result });
    } catch (error) {
      if (message.id !== undefined) send({ jsonrpc: "2.0", id: message.id, error: { code: error.code || -32603, message: error.message } });
    }
  });
}

module.exports = { handle, callTool, TOOLS };
