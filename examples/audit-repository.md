# Example: audit a repository

Use this for white-box evidence: routes, Server Actions, configuration, dependencies, Docker, and CI.

## Prompt

```text
Use $nextscope to audit the Next.js app in ./apps/web.

Run a repository scan, save the report under audit/web,
and give me a prioritized remediation plan. Do not edit any files.
You may run npm audit, but do not install packages.
```

## What the agent should do

1. Confirm the app root and that it is a Next.js project.
2. Run:

   ```bash
   node <skill>/scripts/nextscope.js repo ./apps/web \
     --out audit/web --audit --format json,md,html
   ```

3. Read the JSON report and the key source files referenced by high/critical findings.
4. Confirm or downgrade heuristics that depend on runtime behavior.
5. Report:
   - score and grade,
   - confirmed vs needs-review findings,
   - a remediation plan grouped by effort (S/M/L),
   - proposed diffs or file-level fixes, without applying them.

## Expected output shape

```markdown
## Nextscope — ./apps/web

**Score:** 58 / 100 (F)
**Findings:** 2 critical · 7 high · 11 medium · 5 low

### Fix first
1. **SEC-001 (critical)** — `.env` is tracked by Git. Rotate every value, remove it from history.
2. **SEC-004 (critical)** — `SUPABASE_SERVICE_ROLE_KEY` is exposed through `NEXT_PUBLIC_`.
3. **ARCH-002 (high)** — `deleteUser` Server Action has no authorization check.

### Proposed fixes
- `app/actions/delete-user.ts` — add `requireUser()` and an ownership check before the mutation.
- `next.config.mjs` — add the missing headers through `headers()`.
```

## What not to do

- Do not apply patches. Show them and wait for approval.
- Do not paste real secret values into the report; keep them redacted.
- Do not run installs, migrations, or builds that mutate the workspace.
- Do not call `npm audit fix`.

## Follow-up

After the user approves a fix, make one focused change at a time, then re-run:

```bash
node <skill>/scripts/nextscope.js repo ./apps/web --out audit/web-after
```

Compare finding IDs, not only the score.
