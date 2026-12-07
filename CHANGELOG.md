# Changelog

All notable changes to Nextscope are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [1.0.1] - 2026-12-07

### Fixed

- README images render on npm again: assets are served from the published
  package through jsDelivr instead of relative `assets/` paths.
- Renamed image assets to bust browser and CDN caches.

## [1.0.0] - 2026-12-07

First public release of Nextscope.

### Added

- `rule_id` and `fingerprint` on every finding. The fingerprint ignores line
  numbers, so it stays stable across runs.
- `--baseline <report.json>`: marks findings `new`/`existing`; `--fail-on`
  counts only new ones.
- `--format sarif` for GitHub code scanning.
- SARIF results include rule indexes, baseline states, invocation metadata, and run-level target, score, grade, and counts.
- `diff <old.json> <new.json>` command.
- Published JSON Schema contract at `schema/report.schema.json`, shipped in the npm package and plugin archives.
- `nextjs-fingerprint-hardening` skill, merged from the standalone plugin, with
  before/after measurement through the URL scan.
- `nextjs-fix` and `nextjs-upgrade` skills; `/nextjs-fix` and `/nextjs-diff`
  commands for Claude Code and Gemini CLI.
- `nextscope-validator` agent without edit tools.
- MCP server (`mcp/server.js`) for Claude Code and Gemini CLI.
- Opt-in post-edit hook (`NEXTSCOPE_AUTOSCAN=1`).
- `network.hosts` in the Claude manifest declares `registry.npmjs.org`.
- `clean-app` fixture as a false-positive guard, and evals for the clean app,
  `--probe` authorization, and French reports.
- Native plugin manifests for Claude Code (`.claude-plugin/`), OpenAI Codex
  (`.codex-plugin/` + `.agents/plugins/marketplace.json`), and Gemini CLI
  (`gemini-extension.json` + `GEMINI.md`), backed by one shared skill.
- `/nextjs-audit` command for Claude Code and Gemini CLI.
- `scripts/package_plugins.js` to build separate Claude, Codex, and Gemini
  archives from the same source.
- Plugin icons and Codex interface metadata.
- Portable `SKILL.md` workflow for Claude Code, OpenAI Codex, Gemini CLI, and
  other Agent Skills hosts.
- Read-only repository scanner with Next.js, router, security, performance,
  architecture, clean-code, SEO, accessibility, infrastructure, and dependency
  checks.
- Passive URL scanner with Next.js fingerprinting, headers, cookies, HTML, SEO,
  accessibility, response-size, and metadata checks.
- Optional `--probe` and `--lighthouse` checks.
- JSON, Markdown, and self-contained HTML reports with scores, coverage,
  severity filters, search, and print styles.
- Merge and render commands for combining repository and URL evidence.
- Severity model, weighted scoring, stable finding IDs, and CI exit gates.
- Reference guides for security, performance, architecture, clean code, SEO,
  accessibility, infrastructure, scoring, and version-specific Next.js rules.
- Intentionally vulnerable fixture, unit tests, examples, evals, and CI workflow.
- npm package `nextscope` with a `nextscope` binary and automated publication to
  the npm Registry.

### Changed

- Remove the Project layout section from READMEs.

### Fixed

- README images use local `assets/` paths so they render on GitHub and offline.
- URL scans wrote an empty report: the async scan was not awaited.
- Repository scans crashed on `app/layout.*` (invalid regex flag).
- `repo` and `url` rejected `--out`, `--format`, `--quiet`, and `--fail-on`.
- The default HTML template path pointed to a non-existent directory.
- `npm test` failed on Node 22+.
- `--fail-on` with an unknown level silently passed; it now errors.

### Security

- Read-only by default; no exploit attempts, fuzzing, or automatic fixes.
- Secrets are redacted in reports.
- Report data is HTML-escaped before rendering.
