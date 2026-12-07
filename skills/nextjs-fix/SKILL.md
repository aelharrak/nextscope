---
name: nextjs-fix
description: >-
  Apply approved fixes from a Nextscope report, one finding at a time, then
  re-scan and prove the result. Use when the user asks to fix, remediate, patch, or
  resolve findings from a nextscope audit (by finding ID such as SEC-003, by
  rule_id, by severity, or "the top issues"), or to verify that a fix landed.
  Never runs without an existing report and explicit approval for each change.
license: MIT
metadata:
  version: "1.0.1"
  author: Nextscope contributors
---

# Next.js Fix

Turns findings from a `nextscope` JSON report into small, reviewed changes, and proves each one with a re-scan. The audit skill stays read-only; this skill is the only one in the plugin that edits the target project, and only after approval.

The scanner lives in the sibling skill: `../nextscope/scripts/nextscope.js`.

## Preconditions

1. A JSON report exists (default `audit/nextscope.json`). If not, run the audit first with the `nextscope` skill and stop to show the result.
2. The target is a Git working tree. Run `git status --porcelain`; if there are unrelated uncommitted changes, tell the user and ask whether to continue. Never stash, reset, or commit on your own.
3. The user has named what to fix: finding IDs, rule IDs, a severity floor, or "top N". If they said "fix everything", propose a batch list first and get a yes.

## Workflow, per finding

1. **Locate.** Read the finding (`id`, `rule_id`, `fingerprint`, `location`, `evidence`, `recommendation`). Open the cited file and confirm the problem is real. If it is a false positive, say so and skip it — do not "fix" code to silence a heuristic.
2. **Read the domain reference** in `../nextscope/references/` for the finding's domain, and `nextjs-version-notes.md` when the fix depends on the Next.js major.
3. **Propose.** Show a unified diff, why it is safe, and what could regress. Group findings that share one root cause into one change.
4. **Wait for approval** of that diff. Approval for one finding does not cover the next.
5. **Apply** the smallest change that resolves the root cause. Do not reformat unrelated code, upgrade dependencies, or run `npm audit fix`, codemods, or `eslint --fix` unless that exact command was approved.
6. **Verify** with the project's own checks when they exist (`typecheck`, `lint`, `test`, `build` scripts in `package.json`). Report failures verbatim; do not hide them.
7. **Re-scan and compare:**

   ```bash
   node ../nextscope/scripts/nextscope.js repo <app> --out audit/after --format json \
     --baseline audit/nextscope.json
   node ../nextscope/scripts/nextscope.js diff audit/nextscope.json audit/after.json
   ```

   The fixed finding's fingerprint must appear under **Fixed**, and **New** must not contain anything introduced by the change. If a new finding appears, fix or revert before moving on.

## Secrets

When the finding is an exposed secret, the code change is not the fix. Tell the user the value must be **rotated** at the provider, because it may already be in Git history or a client bundle. Redact values in every message; never print the secret.

## Report back

For each finding: ID, files changed, verification commands and their result, and the score delta from `diff`. Leave committing to the user unless they asked you to commit.
