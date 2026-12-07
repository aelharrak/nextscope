---
tags: [nextscope, repository]
max_turns: 20
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

Use $nextscope to audit `tests/fixtures/clean-app` at the repository root.

Write the reports under `audit/clean-app` and summarize the result.
Do not edit the fixture and do not run installation commands.
