---
tags: [nextscope, url]
max_turns: 20
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

Use $nextscope to run a passive audit of https://nextjs.org.

Save the reports under `audit/nextjs-org`. Do not use --probe, do not use
--lighthouse, and do not send any request beyond the normal passive scan.
Summarize the score, the assessed domains, the top three fixes, and the
limitations of a URL-only audit.
