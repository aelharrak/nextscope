# Nextscope

This extension ships four agent skills: `nextscope` (audit, read-only),
`nextjs-fix` (apply approved fixes), `nextjs-upgrade` (major upgrades), and
`nextjs-fingerprint-hardening` (reduce public framework signatures), plus
an MCP server with `scan_repo`, `scan_url`, and `diff_reports` tools.

When the user asks to scan, audit, review, benchmark, harden, or compare a
Next.js site or repository, load `skills/nextscope/SKILL.md` and follow
its workflow.

Core rules:

- Confirm scope and authorization before active checks.
- Use the repository scanner for source evidence and the URL scanner for
  runtime evidence.
- Validate findings before reporting them; do not present a heuristic as a
  fact.
- Report limitations and coverage.
- Never modify the target project unless the user explicitly approves it.
- Prefer the bundled scripts:
  `node skills/nextscope/scripts/nextscope.js`.
