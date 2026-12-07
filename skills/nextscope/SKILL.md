---
name: nextscope
description: >-
  Audit production Next.js applications for performance, security, architecture,
  clean code, SEO, accessibility, dependencies, and deployment readiness. Use this
  skill whenever the user asks to scan, audit, review, benchmark, harden, diagnose,
  or compare a Next.js site or repository by URL or source, including requests about
  Core Web Vitals, Lighthouse scores, bundle size, OWASP issues, App Router, Server
  Components, Server Actions, caching, metadata, WCAG, Docker, or release readiness.
  Produces evidence-based findings, severity, scores, and fix-ready patches without
  modifying the project unless the user explicitly approves.
license: MIT
metadata:
  version: "1.0.0"
  author: Nextscope contributors
---

# Nextscope

Nextscope is a read-only audit workflow for production Next.js applications. It combines a black-box URL scan with a white-box repository scan, validates findings against the source, scores the result, and produces a portable report in JSON, Markdown, and HTML.

The scanner is deliberately conservative: it finds evidence and proposes fixes, but it never edits, deploys, or attacks the target unless the user explicitly authorizes that action.

## Start here

1. **Establish scope and authorization.**
   - Identify the target: repository path, public URL, or both.
   - Ask before running active checks (`--probe`, `--lighthouse`, authenticated flows) against a site the user does not own.
   - Never run destructive payloads, credential stuffing, fuzzing, or exploit attempts. This skill audits; it does not attack.
2. **Detect the application shape.**
   - Next.js version, React version, router (`app/`, `pages/`, or both), package manager, TypeScript, deployment target.
   - Use `scripts/nextscope.js repo` for this; it reports what it could and could not detect.
3. **Run the appropriate scan.**
   - Repository: `node scripts/nextscope.js repo <path> --out <base> --audit`
   - URL: `node scripts/nextscope.js url <url> --out <base>`
   - Both: run each, then `node scripts/nextscope.js merge <repo.json> <url.json> --out <base>`
4. **Validate before reporting.**
   - Read the cited files and confirm each finding.
   - Keep confirmed findings; downgrade or remove false positives; mark uncertain items `needs-review`.
   - Do not report a scanner heuristic as a fact without evidence.
5. **Add judgment the scanner cannot provide.**
   - Read the relevant reference files, inspect business logic, auth boundaries, data flow, and rendering strategy.
   - Add manual findings only when you can point to a concrete file, route, header, or behavior.
6. **Write the report in the user's language.**
   - Scanner output is English; the narrative, priorities, and recommendations should match the user's language.
   - Always include limitations and coverage. A URL scan cannot prove what the source code does, and a source scan cannot prove production behavior.
7. **Propose fixes, do not apply them.**
   - Provide unified diffs or precise instructions.
   - Apply changes only after explicit approval, then re-run the relevant scan and compare scores.

## Commands

Run from the skill directory, or use an absolute path to `nextscope.js`.

```bash
# Repository audit (static, offline by default)
node scripts/nextscope.js repo /path/to/app --out audit/nextscope

# Repository audit with dependency vulnerability lookup (network)
node scripts/nextscope.js repo /path/to/app --out audit/nextscope --audit

# Passive URL audit
node scripts/nextscope.js url https://example.com --out audit/nextscope-url

# URL audit with safe well-known-file probes (only with authorization)
node scripts/nextscope.js url https://example.com --out audit/nextscope-url --probe

# URL audit with Lighthouse (requires Node/Chrome; can be slow)
node scripts/nextscope.js url https://example.com --out audit/nextscope-url --lighthouse

# Compare with a previous report: mark findings new/existing; --fail-on counts only new ones
node scripts/nextscope.js repo /path/to/app --out audit/after --baseline audit/nextscope.json
node scripts/nextscope.js diff audit/nextscope.json audit/after.json

# Merge repository and URL evidence
node scripts/nextscope.js merge audit/nextscope.json audit/nextscope-url.json \
  --out audit/nextscope-combined

# CI gate: fail on high or critical findings
node scripts/nextscope.js repo . --out audit/nextscope --fail-on high
```

Useful flags:

| Flag | Purpose |
| --- | --- |
| `--format json,md,html,sarif` | Choose outputs; defaults to json,md,html. `sarif` is for GitHub code scanning. |
| `--baseline FILE` | Previous JSON report; marks findings `new`/`existing`, and `--fail-on` counts only new ones. |
| `--audit` | Run `npm audit` when a compatible lockfile exists. |
| `--lighthouse` | Run Lighthouse and import its scores/metrics. |
| `--probe` | Request `/.env`, `/.git/config`, and `/package.json`; authorized targets only. |
| `--timeout N` | URL request timeout in seconds (default 20). |
| `--fail-on LEVEL` | Exit 1 when a finding at or above LEVEL exists. |
| `--no-meta` | Skip `robots.txt` and `sitemap.xml` checks. |
| `--max-files N` | Cap repository files read (default 12000). |

## What the audit covers

| Domain | Examples |
| --- | --- |
| Security | Secrets, headers, CSP, cookies, Server Action authorization, unsafe HTML, dependency CVEs |
| Performance | Client boundaries, raw images, fonts, heavy dependencies, caching, dynamic rendering, bundle signals |
| Architecture | App/Pages Router consistency, Server/Client Components, async APIs, route handlers, middleware/proxy |
| Clean code | TypeScript strictness, linting, `any`, suppressions, large files, scripts, reproducibility |
| SEO | Metadata, metadataBase, canonical, sitemap, robots, headings, dynamic metadata |
| Accessibility | `alt`, labels, keyboard handlers, focus styles, viewport scaling, semantic HTML |
| Infrastructure | Docker, CI, headers at the edge, lockfiles, source maps, environment exposure |

## Severity model

| Level | Meaning | Typical action |
| --- | --- | --- |
| Critical | Exploitable now, secret exposed, auth bypass, data loss, or total outage risk | Stop and fix before release |
| High | Likely exploit or major production impact; missing authorization on mutation; unsafe wildcard config | Fix in the current cycle |
| Medium | Hardening gap, degraded performance/SEO, maintainability risk | Plan and fix soon |
| Low | Best-practice gap with limited immediate impact | Batch with related work |
| Info | Opportunity, observation, or missing evidence | Decide whether it matters |

Every finding must carry `confidence`: `confirmed`, `likely`, or `needs-review`.

## Scoring

Domain weights:

- Security 25%
- Performance 20%
- Architecture 15%
- Clean code 15%
- Accessibility 10%
- SEO 10%
- Infrastructure 5%

Each assessed domain starts at 100 and loses points per finding: critical 30, high 15, medium 7, low 3, info 0. Unassessed domains are excluded and the remaining weights are normalized. This prevents a URL-only scan from pretending it measured architecture or clean code.

Grades: A ≥ 90, B ≥ 80, C ≥ 70, D ≥ 60, F < 60.

Read `references/scoring.md` for the full model and reporting rules.

## Report contract

The generator writes a JSON report with this shape:

```json
{
  "tool": "nextscope",
  "version": "1.0.0",
  "target": { "mode": "repo", "repo": "/path/to/app" },
  "generated_at": "2026-01-01T00:00:00Z",
  "summary": {
    "score": 82,
    "grade": "B",
    "counts": { "critical": 1, "high": 4, "medium": 8, "low": 6, "info": 2 },
    "domains": { "security": { "score": 85, "assessed": true } }
  },
  "findings": [
    {
      "id": "SEC-001",
      "rule_id": "SEC-server-action-mutates-data-without-a-visible-authorization-check",
      "fingerprint": "3f9c0a1b2c4d5e6f",
      "domain": "security",
      "severity": "high",
      "title": "Server Action mutates data without a visible authorization check",
      "description": "...",
      "evidence": "...",
      "location": "app/actions/delete-user.ts:12",
      "impact": "...",
      "recommendation": "...",
      "effort": "S",
      "confidence": "needs-review",
      "source": "repo"
    }
  ],
  "limitations": ["..."]
}
```

`id` is a display counter that changes between runs; refer to a finding across runs by `fingerprint`.

When presenting in chat, lead with the overall score and the five highest-priority actions. Link to the generated HTML report for detail.

## Validation rules

- **Cite evidence.** A finding without a file, line, header, URL, or reproducible observation is not a finding.
- **Respect rendering boundaries.** A file with `"use client"` is not automatically a performance bug; explain the cost and the data flow.
- **Do not equate URL behavior with source behavior.** Production may add headers, caching, or compression outside the repository.
- **Do not equate source presence with runtime use.** A risky dependency or helper may be unused; check imports and reachability.
- **Prefer root causes.** Fix the unsafe pattern, not every symptom.
- **Do not leak secrets.** Redact values in reports and chat; report only the location and type.
- **Do not run `npm audit fix`, `eslint --fix`, codemods, or deployments** without approval. They can change behavior.

## Related skills and helpers

- `nextjs-fix` applies approved fixes and proves them with a re-scan. Hand off to it once the user approves a fix.
- `nextjs-upgrade` handles major-version upgrades.
- `nextjs-fingerprint-hardening` handles requests to reduce public framework disclosure (headers, source maps, proxy config).
- The `nextscope-validator` agent, when the host provides it, validates findings without edit tools; delegate step 4 to it for large reports.

## Fix proposal format

For each approved fix, provide:

1. The finding ID and the exact files to change.
2. A unified diff or a minimal before/after snippet.
3. Why the change is safe and what could regress.
4. The command to verify it.
5. The expected score or check improvement.

## Reference map

Read only what the current audit needs:

- `references/audit-playbook.md` — end-to-end workflow, evidence standards, URL vs repo limits.
- `references/security.md` — secrets, headers, CSP, cookies, auth, Server Actions, injection, dependencies.
- `references/performance.md` — Core Web Vitals, client/server boundaries, images, fonts, bundles, caching.
- `references/architecture.md` — App Router, Pages Router, Server Components, async APIs, middleware/proxy, runtime.
- `references/clean-code.md` — TypeScript, ESLint, complexity, duplication, scripts, reproducibility.
- `references/seo.md` — metadata, canonical, sitemap, robots, structured data, dynamic routes.
- `references/accessibility.md` — WCAG-oriented checks, semantics, keyboard, forms, focus, motion.
- `references/infrastructure.md` — Docker, CI, edge headers, environment variables, deployment.
- `references/scoring.md` — weights, penalties, coverage, report language.
- `references/nextjs-version-notes.md` — version-sensitive rules and migration traps.

## Definition of done

An audit is complete when:

- The target, mode, date, and tool versions are recorded.
- Every reported finding has evidence and a confidence level.
- False positives have been removed or explicitly marked.
- Coverage and limitations are stated.
- The score is reproducible from the JSON.
- The report exists in the requested formats.
- Fixes are proposed but not applied without approval.
