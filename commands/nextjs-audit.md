---
description: Audit a Next.js repository, URL, or both and write JSON, Markdown, and HTML reports
argument-hint: "<repository-path | https://url>"
---

Use the `nextscope` skill to audit: $ARGUMENTS

Follow the skill workflow:

1. Confirm the target and whether active checks are authorized.
2. Run the repository scanner for a local path, the URL scanner for an
   `http(s)` target, or both when given two targets.
3. Validate the scanner findings against the cited evidence and remove false
   positives before reporting.
4. Write the reports under `audit/nextscope/` unless the user asks for
   another location.
5. Summarize the score, severity counts, coverage, limitations, and the five
   highest-priority fixes.
6. Do not modify the target project unless the user explicitly approves it.
