# Example: audit a deployed URL

Use this when you can see the running site but not its source. The scan is passive by default.

## Prompt

```text
Use $nextscope to audit https://example.com.

Run a passive URL scan, save the report under audit/example-com,
and summarize the five highest-priority fixes. Do not use --probe
or --lighthouse; I have not authorized active checks.
```

## What the agent should do

1. Confirm the URL and that the user is authorized to scan it.
2. Run:

   ```bash
   node <skill>/scripts/nextscope.js url https://example.com \
     --out audit/example-com --format json,md,html
   ```

3. Read `audit/example-com.json` and `audit/example-com.md`.
4. Report:
   - score and grade,
   - counts by severity,
   - the five highest-severity or highest-impact findings,
   - which domains were assessed and which were not,
   - limitations of a URL-only scan.
5. Point the user to `audit/example-com.html` for the interactive report.

## Expected output shape

```markdown
## Nextscope — https://example.com

**Score:** 74 / 100 (C)
**Findings:** 1 high · 4 medium · 3 low · 2 info

### Top actions
1. **SEC-002 (high)** — CSP is missing. Add a report-only policy first, then enforce it.
2. **SEO-001 (medium)** — The canonical URL points to the homepage on a product page.
...

### Coverage
Assessed: security headers, SEO document signals, accessibility document signals, response performance.
Not assessed: source architecture, clean code, Docker/CI.
```

## What not to do

- Do not run `--probe` or `--lighthouse` without explicit approval.
- Do not describe an unassessed domain as clean.
- Do not claim an exploit is possible from a missing header alone.
- Do not modify the target.

## Follow-up

If the user also has the repository, merge the two evidence sets:

```bash
node <skill>/scripts/nextscope.js merge \
  audit/example-repo.json audit/example-com.json \
  --out audit/example-combined
```
