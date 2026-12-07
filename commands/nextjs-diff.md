---
description: Compare two Nextscope JSON reports — new findings, fixed findings, score delta
argument-hint: "<old.json> <new.json>"
---

Compare these Nextscope reports: $ARGUMENTS

Run `node <nextscope skill>/scripts/nextscope.js diff <old.json> <new.json>` (add `--json` if you need the full records). Then summarize, in the user's language:

- the score before, after, and the delta;
- every **new** finding with severity and location — these are regressions;
- every **fixed** finding;
- whether a release gate at `high` would pass (no new high or critical finding).

Do not modify the project.
