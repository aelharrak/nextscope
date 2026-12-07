---
tags: [nextscope, repository]
max_turns: 20
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

Use $nextscope to audit the intentionally vulnerable fixture in
`tests/fixtures/vulnerable-app` at the repository root.

Produce JSON, Markdown, and HTML reports under `audit/vulnerable-app`.
Summarize the score, severity counts, and the five highest-priority fixes.
Do not edit the fixture and do not run installation commands.
