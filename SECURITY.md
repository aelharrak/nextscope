# Security policy

## Scope

This repository contains a read-only audit tool. The test fixture under
`tests/fixtures/vulnerable-app/` deliberately contains fake secrets and
insecure patterns. Do not deploy it.

## Reporting a vulnerability

Do not open a public issue for a vulnerability in this tool or for a real
credential exposed by a scan. Report it privately to the maintainers through
the repository's security advisory channel.

Include:

- the affected version or commit,
- a minimal reproduction,
- the impact,
- whether the issue can be triggered by a scanned target (for example, a
  malicious HTML page causing unsafe report rendering).

## Scanner safety

- URL scans are passive by default.
- `--probe` and `--lighthouse` are opt-in.
- Secrets are redacted in reports, but reports can still contain sensitive
  architecture details. Treat generated reports as internal artifacts.
- The tool never applies fixes.
