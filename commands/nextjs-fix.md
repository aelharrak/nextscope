---
description: Fix approved Nextscope findings one at a time and prove each fix with a re-scan
argument-hint: "<finding IDs | rule_id | severity | top N> [report.json]"
---

Use the `nextjs-fix` skill to remediate: $ARGUMENTS

1. Load the report (default `audit/nextscope.json`). If none exists, run the `nextscope` audit first and stop.
2. For each requested finding, confirm it in the source, then show a unified diff and wait for approval before editing.
3. After applying, run the project's typecheck, lint, test, and build scripts when they exist.
4. Re-scan with `--baseline` and run `nextscope.js diff` to show the finding as fixed and no new finding introduced.
5. Do not commit unless asked. For exposed secrets, tell the user to rotate the value.
