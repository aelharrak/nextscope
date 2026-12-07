# Nextscope

<div align="center">
  <img src="https://cdn.jsdelivr.net/npm/nextscope@1.0.1/assets/nextscope-logo.png" alt="Nextscope logo" width="160" />
</div>

**A portable, read-only audit plugin and skill for production Next.js applications.**

Nextscope scans a deployed URL, a repository, or both, then produces evidence-based findings, severity, scores, and fix-ready recommendations. It ships as a native plugin for Claude Code, OpenAI Codex, and Gemini CLI, backed by one shared Agent Skill and one shared Node.js scanner.

It is deliberately conservative: it finds and explains problems, but it does **not** edit, deploy, or attack the target unless you explicitly approve that action.

## Why it exists

Most "audit" prompts produce generic advice. Nextscope is built to:

- Combine black-box evidence (headers, cookies, HTML, response time) with white-box evidence (source, config, dependencies, Docker, CI).
- Separate confirmed findings from heuristics that need review.
- Score only the domains it actually assessed.
- Produce a machine-readable JSON report, a Markdown summary, and a self-contained HTML dashboard.
- Stay useful offline: the core scanner uses only the Node.js standard library.

## What it checks

| Domain | Examples |
| --- | --- |
| Security | Secrets, headers, CSP, cookies, Server Action authorization, unsafe HTML, dependency CVEs |
| Performance | Client boundaries, images, fonts, heavy deps, caching, dynamic rendering, bundle signals |
| Architecture | App/Pages Router, Server Components, async APIs, route handlers, middleware/proxy |
| Clean code | TypeScript strictness, linting, `any`, suppressions, large files, CI scripts |
| SEO | Metadata, metadataBase, canonical, sitemap, robots, headings |
| Accessibility | `alt`, labels, keyboard handlers, focus, viewport scaling |
| Infrastructure | Docker, CI, lockfiles, source maps, environment exposure |

See `skills/nextscope/references/` for the detailed checklists and fixes.

## Dashboard preview

Example HTML dashboard generated from `tests/fixtures/vulnerable-app`:

![Audit score, grade, severity counters and domain breakdown](https://cdn.jsdelivr.net/npm/nextscope@1.0.1/assets/screenshots/nextscope-dashboard-1.png)

![Priority actions and findings list (part 1)](https://cdn.jsdelivr.net/npm/nextscope@1.0.1/assets/screenshots/nextscope-dashboard-2.png)

![Findings list (part 2) and coverage and limitations](https://cdn.jsdelivr.net/npm/nextscope@1.0.1/assets/screenshots/nextscope-dashboard-3.png)

## How it works

<p align="center">
  <img src="https://cdn.jsdelivr.net/npm/nextscope@1.0.1/assets/nextscope-how-it-works.svg" alt="Repository and URL evidence flows into static and passive scanners, then merge and scoring, producing JSON, Markdown, and HTML reports" width="100%">
</p>

Use one source or both: a repository gives source-level depth, a deployed URL gives runtime evidence. Nextscope merges the two, deduplicates findings, and reports what it could not assess.

## Quick start

```bash
# Run without installing (SSH while the repository is private)
npx --yes 'git+ssh://git@github.com/aelharrak/nextscope.git' repo /path/to/nextjs-app --out audit/nextscope

# Or clone the repository
cd nextscope

# Audit a repository
node skills/nextscope/scripts/nextscope.js repo /path/to/nextjs-app --out audit/nextscope

# Audit a deployed URL passively
node skills/nextscope/scripts/nextscope.js url https://example.com --out audit/nextscope-url

# Merge both evidence sets
node skills/nextscope/scripts/nextscope.js merge \
  audit/nextscope.json audit/nextscope-url.json \
  --out audit/nextscope-combined
```

Outputs:

```text
audit/nextscope.json   # source of truth: scores, checks, findings
audit/nextscope.md     # readable summary
audit/nextscope.html   # self-contained dashboard (no external assets)
```

Open the HTML report in a browser. Use `--format json,md` if you do not need HTML.

## Installation

### npm

The package is published on the npm Registry as `nextscope`:

```bash
npx nextscope --version
npx nextscope repo . --out audit/nextscope
npx nextscope url https://example.com --out audit/nextscope-url
```

Or install it once per project:

```bash
npm install --save-dev nextscope
npx nextscope --version
```

The scanner is pure Node.js (>= 18) with zero npm dependencies — no Python, no
build step.

While the repository is private, you can also run it straight from Git over SSH:

```bash
npx --yes 'git+ssh://git@github.com/aelharrak/nextscope.git' --version
```

### Native plugins

This repository is a multi-host plugin: the same shared skill is exposed through
each host's native manifest.

| Host | Native manifest |
| --- | --- |
| Claude Code | `.claude-plugin/plugin.json` + `.claude-plugin/marketplace.json` |
| OpenAI Codex | `.codex-plugin/plugin.json` + `.agents/plugins/marketplace.json` |
| Gemini CLI | `gemini-extension.json` + `GEMINI.md` |

The skill itself lives in `skills/nextscope/` and is never duplicated.

### Claude Code

From the plugin marketplace:

```text
/plugin install nextscope --marketplace aelharrak/nextscope
```

Or with the CLI:

```bash
claude plugin marketplace add aelharrak/nextscope
claude plugin install nextscope@nextscope
```

For a local checkout:

```bash
claude plugin marketplace add /absolute/path/to/nextscope
claude plugin install nextscope@nextscope
```

This exposes the `nextscope` skill and the `/nextjs-audit` command.

### OpenAI Codex

```bash
codex plugin marketplace add git@github.com:aelharrak/nextscope.git
codex plugin add nextscope@nextscope
```

If the repository is public, `codex plugin marketplace add aelharrak/nextscope`
also works. Use the SSH URL while the repository is private.

For a local checkout:

```bash
codex plugin marketplace add /absolute/path/to/nextscope
codex plugin add nextscope@nextscope
```

`agents/openai.yaml` provides the Codex plugin UI metadata;
`skills/nextscope/agents/openai.yaml` provides the skill invocation policy.

### Gemini CLI

```bash
gemini extensions install git@github.com:aelharrak/nextscope.git --consent
```

If the repository is public, `gemini extensions install
https://github.com/aelharrak/nextscope --consent` also works. Use the SSH
URL while the repository is private.

For a local checkout:

```bash
gemini extensions install /absolute/path/to/nextscope --consent
```

Gemini CLI installs the extension under `~/.gemini/extensions/nextscope`
and discovers the bundled skill in its `skills/` directory. `GEMINI.md` gives
the extension its always-on routing context.

### Standalone skill (any Agent Skills host)

If a host supports `SKILL.md` but not plugins, copy only the skill folder:

```bash
mkdir -p ~/.claude/skills
cp -R skills/nextscope ~/.claude/skills/
```

The scripts and references are resolved relative to `skills/nextscope/`,
so the copied folder is self-contained.

### Separate packages

Generate host-specific archives when a marketplace or registry needs a package
instead of a Git repository:

```bash
node scripts/package_plugins.js --out dist
```

This writes `nextscope-claude.zip`, `nextscope-codex.zip`, and
`nextscope-gemini.zip`. Each archive contains only the files that host
needs, plus the shared skill.

## Requirements

- Node.js **18+** for the scanner (zero npm dependencies).
- Optional: Chrome/Chromium for Lighthouse.
- Optional: `git` for tracked-file checks.

The scanner does not install anything by default.

## Commands

With the package installed, replace `node skills/nextscope/scripts/nextscope.js`
with `npx nextscope`:

```bash
npx nextscope repo <path> --out <base>
npx nextscope url <url> --out <base>
```

From a checkout:

```bash
node skills/nextscope/scripts/nextscope.js repo <path> \
  --out <base> \
  [--audit] [--max-files 12000] \
  [--format json,md,html,sarif] [--fail-on high] [--baseline old.json]

node skills/nextscope/scripts/nextscope.js url <url> \
  --out <base> \
  [--timeout 20] [--probe] [--lighthouse] [--no-meta] \
  [--format json,md,html,sarif] [--fail-on high] [--baseline old.json]

node skills/nextscope/scripts/nextscope.js merge <repo.json> <url.json> \
  --out <base> [--format json,md,html]

node skills/nextscope/scripts/nextscope.js render <report.json> \
  --out <base> [--format json,md,html]

node skills/nextscope/scripts/nextscope.js diff <old.json> <new.json> \
  [--json] [--fail-on high]
```

### Flags

| Flag | Meaning |
| --- | --- |
| `--audit` | Run `npm audit --omit=dev` when `package-lock.json` exists. |
| `--probe` | Request `/.env`, `/.git/config`, `/package.json`. Authorized targets only. |
| `--lighthouse` | Run Lighthouse and import scores/metrics. Slow; requires Chrome. |
| `--no-meta` | Skip `robots.txt`/`sitemap.xml` checks. |
| `--fail-on LEVEL` | Exit 1 when a finding at or above `LEVEL` exists. |
| `--baseline FILE` | Compare with a previous JSON report: findings are marked `new` or `existing`, and `--fail-on` counts only new ones. |
| `--format sarif` | Also write a SARIF 2.1.0 file for GitHub code scanning (`github/codeql-action/upload-sarif`). |
| `--max-files N` | Cap repository files read. |
| `--template PATH` | Use a custom HTML template. |

## Report shape

The JSON report is stable and designed for CI:

```json
{
  "tool": "nextscope",
  "version": "1.0.1",
  "target": { "mode": "repo", "repo": "/app" },
  "summary": {
    "score": 82,
    "grade": "B",
    "counts": { "critical": 1, "high": 4, "medium": 8, "low": 6, "info": 2 },
    "domains": {
      "security": { "score": 85, "assessed": true, "findings": 3 }
    }
  },
  "findings": [
    {
      "id": "SEC-001",
      "domain": "security",
      "severity": "high",
      "title": "Server Action mutates data without a visible authorization check",
      "rule_id": "SEC-server-action-mutates-data-without-a-visible-authorization-check",
      "fingerprint": "3f9c0a1b2c4d5e6f",
      "location": "app/actions/delete-user.ts:12",
      "confidence": "needs-review",
      "recommendation": "..."
    }
  ],
  "limitations": ["..."]
}
```

`id` (for example `SEC-001`) is a display counter and changes when findings are added or merged. Use `rule_id` to name a check and `fingerprint` to track one occurrence across runs: it ignores line numbers, so an edit above the finding does not change it. Baselines, `diff`, and SARIF all rely on `fingerprint`.

The JSON contract is published as [`schema/report.schema.json`](schema/report.schema.json) (JSON Schema draft 2020-12) and shipped in the npm package and plugin archives.

## Scoring

<p align="center">
  <img src="https://cdn.jsdelivr.net/npm/nextscope@1.0.1/assets/nextscope-scoring.svg" alt="Weighted scoring: Security 25%, Performance 20%, Architecture 15%, Clean code 15%, Accessibility 10%, SEO 10%, Infrastructure 5%" width="100%">
</p>

Weights: Security 25%, Performance 20%, Architecture 15%, Clean code 15%, Accessibility 10%, SEO 10%, Infrastructure 5%.

Each assessed domain starts at 100 and loses 30/15/7/3/0 points for critical/high/medium/low/info findings. Unassessed domains are excluded and the remaining weights are normalized. Grades: A ≥ 90, B ≥ 80, C ≥ 70, D ≥ 60, F < 60.

A high score does not cancel a critical finding. Severity always wins.

## Safety model

- Read-only by default.
- No destructive payloads, fuzzing, credential stuffing, or exploit attempts.
- `--probe` is opt-in and limited to three well-known paths.
- Secrets are redacted in reports.
- Fixes are proposals; applying them requires explicit approval.
- URL scans make a small number of polite GET requests. Respect rate limits and authorization.
- Network: `.claude-plugin/plugin.json` declares `registry.npmjs.org` (used by `--audit`) under `network.hosts`. URL scans reach only the site the user names, which no manifest can list in advance. Repository scans make no network request without `--audit`.

## Plugin extras (Claude Code)

| Component | What it does |
| --- | --- |
| `nextjs-fix` skill, `/nextjs-fix` | Fixes approved findings one at a time, runs the project's checks, re-scans with `--baseline`, and shows the `diff`. The only part of the plugin that edits code, and only after approval. |
| `nextjs-upgrade` skill | Plans and runs a Next.js major upgrade (13 → 16) step by step, with a before/after scan. |
| `nextjs-fingerprint-hardening` skill | Reduces publicly exposed Next.js signatures behind Nginx or another proxy without breaking routing, RSC, or images, and measures the result with the URL scan. Never promises invisibility. |
| `/nextjs-diff` | Compares two reports: new findings, fixed findings, score delta. |
| `nextscope-validator` agent | Confirms, downgrades, or rejects findings against the source. Has no Edit or Write tool. |
| MCP server (`.mcp.json`) | Tools `scan_repo`, `scan_url`, `diff_reports`. Also declared for Gemini CLI. |
| Post-edit hook | Off by default. Set `NEXTSCOPE_AUTOSCAN=1` to re-scan after edits to `next.config.*`, `middleware.*`, `proxy.*`, `Dockerfile`, or `.env*`, and get findings for that file. |


## Development

```bash
node --test tests/nextscope.test.js

# Smoke test against the intentionally vulnerable fixture
node skills/nextscope/scripts/nextscope.js repo tests/fixtures/vulnerable-app \
  --out /tmp/nextscope-fixture

# Build host-specific archives
node scripts/package_plugins.js --out dist

# Check and smoke-test the npm package
npm pack --dry-run
node bin/nextscope.js --version

# Publish to the npm Registry (after npm login)
npm publish --access public
```

The fixture contains only fake credentials. It exists to exercise the scanner, not to be deployed.

## Limitations

Nextscope produces evidence, not a certification. Coverage depends on what you provide and on what can be observed without authentication or exploitation. A clean report is not proof of safety.

| Area | What Nextscope cannot confirm | How to compensate |
| --- | --- | --- |
| Runtime reachability | Static patterns may be unreachable, behind feature flags, dead code, or gated by auth and business rules. | Combine repo + URL scans, trace the code path, and confirm behavior in staging. |
| Authenticated & stateful flows | URL scans are passive, unauthenticated GETs of the root document and optional well-known files. They do not crawl, log in, submit forms, or invoke Server Actions. | Use a repo scan for auth logic, then test authenticated flows with your own authorized tooling. |
| Client-rendered behavior | Passive URL scans do not execute browser JavaScript; client-rendered or delayed content may be missed. | Audit the source, or run `--lighthouse` with explicit authorization for a rendered lab view. |
| Production topology | CDN, WAF, reverse proxies, edge middleware, and platform-injected headers can differ from origin or build-time behavior. | Inspect deployment/platform config and verify real response headers at the edge and origin. |
| Performance reality | Static bundle signals are proxies; Lighthouse is lab data; a single request is not field performance. | Use RUM/CrUX or field telemetry, and compare measurements before and after changes. |
| Dependencies & supply chain | `--audit` is opt-in and only runs `npm audit` when `package-lock.json` is present. It does not prove exploitability, cover pnpm/yarn/bun lockfiles, or replace SBOM/SCA. | Run with a current npm lockfile in CI, review advisories, and use dedicated SCA/SBOM tooling for broader coverage. |
| Accessibility & SEO quality | Automated checks cover a subset; real assistive-technology UX, keyboard flows, content quality, and indexing behavior need human review. | Pair with manual WCAG testing, browser/AT checks, and Search Console. |
| Security proof | Findings are evidence-backed heuristics with confidence levels, not proof of exploitability or proof of absence. | Triage by severity/confidence, reproduce in a controlled environment, and use a pentest for assurance. |
| Scope & freshness | Scans are point-in-time snapshots. Repo scans are bounded by `--max-files`; monorepos are audited one app at a time; reports reflect only assessed domains. | Re-scan after changes, audit each app/package, and treat `summary.domains[*].assessed` plus `limitations` as the coverage contract. |

**Scope boundaries:** Nextscope is not a penetration test, compliance certification, or replacement for code review. It is read-only by default: it never edits code, deploys, fuzzes, stuffs credentials, or attempts exploitation. `--probe` and `--lighthouse` are opt-in and require explicit authorization.

**Report handling:** Reports may contain sensitive architecture details even after secret redaction. Treat JSON/Markdown/HTML/SARIF outputs as internal artifacts and share them accordingly.

## License

MIT. See `LICENSE`.
