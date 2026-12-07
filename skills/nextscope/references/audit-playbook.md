# Audit playbook

## 1. Scope

Record these before scanning:

| Field | Why it matters |
| --- | --- |
| Repository path | Determines source coverage and monorepo scope. |
| Public URL | Determines runtime, headers, caching, and deployed behavior. |
| Environment | Production, preview, staging, or local. Do not mix evidence. |
| Authorization | Active checks are only allowed on targets the user owns or may test. |
| Constraints | Maintenance window, rate limits, auth requirements, excluded routes. |
| Output language | The narrative should match the user's language; IDs and JSON stay stable. |

If the user gives only a URL, do not imply that source-level checks ran. If the user gives only a repository, do not imply that production headers or caching were verified.

## 2. Scan sequence

```bash
# 1. Source-level evidence
node scripts/nextscope.js repo /path/to/app \
  --out audit/nextscope-repo \
  --audit

# 2. Runtime evidence
node scripts/nextscope.js url https://example.com \
  --out audit/nextscope-url

# 3. Merge and deduplicate
node scripts/nextscope.js merge \
  audit/nextscope-repo.json \
  audit/nextscope-url.json \
  --out audit/nextscope
```

Use `--probe` only after explicit authorization. Use `--lighthouse` only when a lab performance run is useful and Chrome is available.

## 3. Validation

For every scanner finding:

1. Open the cited file and read the surrounding code.
2. Confirm the vulnerable path is reachable, or mark it `needs-review`.
3. Check for framework behavior that changes the conclusion (default headers, caching, image optimization, edge middleware).
4. Remove false positives or explain why the finding remains.
5. Add manual findings only with a concrete location and evidence.

Useful commands:

```bash
rg -n "pattern" app src lib
rg -n "use client|use server" app src
rg -n "export const (dynamic|revalidate|runtime)" app src
rg -n "cookies\(\)|headers\(\)|draftMode\(\)" app src
rg -n "dangerouslySetInnerHTML|eval\(|new Function" app src
```

If `rg` is not available, use `grep -RIn`.

## 4. Evidence standards

A finding needs at least one of:

- File path and line number.
- Exact HTTP header and observed value.
- Reproducible request/response pair.
- Package name and vulnerable range.
- Build output or Lighthouse metric.

Never report:

- A secret value in clear text. Redact it.
- A guessed line number.
- A vulnerability that depends on an exploit you did not attempt.
- A performance score without saying which tool, device, and network produced it.
- "Best practice" as a critical issue.

## 5. Confidence

| Confidence | Meaning |
| --- | --- |
| `confirmed` | Directly observed in source, headers, or tool output. |
| `likely` | Strong static signal; runtime path is very likely. |
| `needs-review` | Heuristic or context-dependent; a human must confirm. |

Confidence is not severity. A `needs-review` finding can still be high if the potential impact is severe.

## 6. URL vs repository

| Evidence | URL scan | Repository scan |
| --- | --- | --- |
| Security headers | Confirmed | Configuration only; deployment may differ |
| Cookies | Confirmed | Source only; runtime flags may differ |
| Core Web Vitals | Lab only (Lighthouse) | Not measured |
| Secrets | Only if exposed | Confirmed in files |
| Server Actions | Not visible | Confirmed source, reachability needs review |
| Bundle size | Indirect HTML/script signals | Dependency and import signals |
| Caching | Response headers | Route/config directives |
| Docker/CI | Not visible | Confirmed |

State this table's implications in the report limitations.

## 7. Prioritization

Order by:

1. Exploitable security issues and exposed secrets.
2. Authentication/authorization gaps on mutations.
3. Production-breaking architecture or deployment issues.
4. LCP/INP/CLS regressions on high-traffic routes.
5. SEO/indexing blockers.
6. Maintainability and clean-code debt.

Do not let a large number of low findings bury one critical issue. The report should show the top five actions before the full list.

## 8. Fix workflow

1. Propose a minimal patch with a unified diff.
2. Explain the blast radius and the test that proves the fix.
3. Apply only after explicit approval.
4. Re-run the same scan command.
5. Compare JSON scores and the specific check status.
6. Report residual risk and any new limitations.

## 9. Anti-patterns

- Running `npm audit fix --force` without reviewing breaking changes.
- Adding `unsafe-inline` to a CSP to "make it work".
- Marking every `use client` file as a performance bug.
- Treating a wildcard image host as harmless because images are "just assets".
- Reporting a dependency vulnerability without checking whether the package is reachable.
- Calling a URL scan a "full security audit".
- Editing the target during an audit without approval.
