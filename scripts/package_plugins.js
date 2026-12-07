#!/usr/bin/env node
"use strict";

// Build host-specific plugin archives for Nextscope.
//
// The repository itself is a valid multi-host plugin. This script produces the
// separate packages some marketplaces or registries expect, without duplicating
// the source skill in Git.
//
// Usage: node scripts/package_plugins.js --out dist

const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const ROOT = path.resolve(__dirname, "..");
const SKILLS = path.join(ROOT, "skills");
const RUNTIME = ["mcp"];

const COMMON_FILES = [
  "README.md",
  "README.fr.md",
  "LICENSE",
  "SECURITY.md",
  "CHANGELOG.md",
];

const HOSTS = {
  claude: {
    files: COMMON_FILES.concat([
      ".claude-plugin/plugin.json",
      ".claude-plugin/marketplace.json",
      ".mcp.json",
      "agents/nextscope-validator.md",
      "commands/nextjs-audit.md",
      "commands/nextjs-fix.md",
      "commands/nextjs-diff.md",
      "hooks/hooks.json",
      "hooks/post-edit-scan.js",
    ]),
    trees: [".claude-plugin", "assets", "schema", SKILLS].concat(RUNTIME),
  },
  codex: {
    files: COMMON_FILES.concat([
      ".codex-plugin/plugin.json",
      ".agents/plugins/marketplace.json",
      "agents/openai.yaml",
    ]),
    trees: [".codex-plugin", ".agents", "assets", "schema", SKILLS],
  },
  gemini: {
    files: COMMON_FILES.concat([
      "gemini-extension.json",
      "GEMINI.md",
      "commands/nextjs-audit.toml",
      "commands/nextjs-fix.toml",
      "commands/nextjs-diff.toml",
    ]),
    trees: ["assets", "schema", SKILLS].concat(RUNTIME),
  },
};

const EXCLUDED_PARTS = new Set(["__pycache__", ".git", ".pytest_cache", ".mypy_cache", "node_modules"]);
const EXCLUDED_SUFFIXES = new Set([".pyc", ".pyo", ".py"]);

function included(relative) {
  const parts = relative.split(path.sep);
  if (parts.some((part) => EXCLUDED_PARTS.has(part))) return false;
  if (EXCLUDED_SUFFIXES.has(path.extname(relative))) return false;
  return path.basename(relative) !== ".DS_Store";
}

function iterTree(root) {
  const files = [];
  if (!fs.existsSync(root)) return files;
  const stat = fs.statSync(root);
  if (stat.isFile()) {
    if (included(path.relative(ROOT, root))) files.push(root);
    return files;
  }
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop();
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile() && included(path.relative(ROOT, full))) files.push(full);
    }
  }
  return files.sort();
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date) {
  const time = ((date.getHours() & 0x1f) << 11) | ((date.getMinutes() & 0x3f) << 5) | ((date.getSeconds() / 2) & 0x1f);
  const day = (((date.getFullYear() - 1980) & 0x7f) << 9) | (((date.getMonth() + 1) & 0x0f) << 5) | (date.getDate() & 0x1f);
  return { time, day };
}

class ZipWriter {
  constructor() {
    this.chunks = [];
    this.entries = [];
  }

  add(name, data) {
    const content = Buffer.from(data);
    const compressed = zlib.deflateRawSync(content);
    const useDeflate = compressed.length < content.length;
    const payload = useDeflate ? compressed : content;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(content);
    const { time, day } = dosDateTime(new Date());
    const nameBuffer = Buffer.from(name, "utf8");
    const offset = this.chunks.reduce((total, chunk) => total + chunk.length, 0);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(day, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(content.length, 22);
    local.writeUInt16LE(nameBuffer.length, 26);
    local.writeUInt16LE(0, 28);
    this.chunks.push(local, nameBuffer, payload);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(day, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(payload.length, 20);
    central.writeUInt32LE(content.length, 24);
    central.writeUInt16LE(nameBuffer.length, 28);
    central.writeUInt32LE(offset, 42);
    this.entries.push(Buffer.concat([central, nameBuffer]));
  }

  finish() {
    const centralStart = this.chunks.reduce((total, chunk) => total + chunk.length, 0);
    const centralBuffer = Buffer.concat(this.entries);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(this.entries.length, 8);
    end.writeUInt16LE(this.entries.length, 10);
    end.writeUInt32LE(centralBuffer.length, 12);
    end.writeUInt32LE(centralStart, 16);
    return Buffer.concat([...this.chunks, centralBuffer, end]);
  }
}

function buildHost(host, config, outDir) {
  const archive = path.join(outDir, `nextscope-${host}.zip`);
  const top = `nextscope-${host}`;
  const writer = new ZipWriter();
  const seen = new Set();

  for (const relative of config.files) {
    const source = path.join(ROOT, relative);
    if (!fs.existsSync(source) || !fs.statSync(source).isFile()) {
      console.error(`missing file for ${host}: ${relative}`);
      process.exit(1);
    }
    const arcname = `${top}/${relative}`;
    writer.add(arcname, fs.readFileSync(source));
    seen.add(arcname);
  }

  for (const tree of config.trees) {
    const source = path.resolve(ROOT, tree);
    for (const file of iterTree(source)) {
      const relative = path.relative(ROOT, file);
      const arcname = `${top}/${relative}`;
      if (seen.has(arcname)) continue;
      writer.add(arcname, fs.readFileSync(file));
      seen.add(arcname);
    }
  }

  fs.writeFileSync(archive, writer.finish());
  return archive;
}

function main(argv) {
  let out = path.join(ROOT, "dist");
  let hosts = "claude,codex,gemini";
  while (argv.length) {
    const arg = argv.shift();
    if (arg === "--out") out = argv.shift();
    else if (arg === "--hosts") hosts = argv.shift();
    else {
      console.error(`usage: node scripts/package_plugins.js [--out dir] [--hosts claude,codex,gemini]`);
      return 2;
    }
  }

  const selected = hosts.split(",").map((item) => item.trim()).filter(Boolean);
  const unknown = selected.filter((item) => !(item in HOSTS));
  if (unknown.length) {
    console.error(`unknown host(s): ${unknown.join(", ")}`);
    return 2;
  }

  fs.mkdirSync(out, { recursive: true });
  for (const host of selected) {
    const archive = buildHost(host, HOSTS[host], out);
    const size = fs.statSync(archive).size;
    console.log(`${path.basename(archive)}\t${size.toLocaleString("en-US")} bytes`);
  }
  return 0;
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2)) || 0;
}

module.exports = { buildHost, HOSTS };
