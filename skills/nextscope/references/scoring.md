# Scoring

## Design goals

The score is a communication tool, not a certification. It should:

- Reward fixing high-impact issues.
- Avoid punishing a URL scan for not measuring source architecture.
- Make coverage explicit.
- Be reproducible from the JSON report.

## Weights

| Domain | Weight |
| --- | ---: |
| Security | 25% |
| Performance | 20% |
| Architecture | 15% |
| Clean code | 15% |
| Accessibility | 10% |
| SEO | 10% |
| Infrastructure | 5% |

If a domain is not assessed, its weight is excluded and the remaining weights are normalized. A URL-only scan therefore does not get a free 100 in clean code; that domain is simply outside the score.

## Penalties

Each assessed domain starts at 100 and loses:

| Severity | Deduction |
| --- | ---: |
| Critical | 30 |
| High | 15 |
| Medium | 7 |
| Low | 3 |
| Info | 0 |

Domain score = `max(0, 100 - sum(deductions))`.

This is intentionally non-linear at the top: one critical issue drops a perfect domain to 70, which is usually the right message. It also means many low findings can accumulate; use severity and reachability to prioritize, not just the total count.

## Overall score

```text
overall = round(
  sum(domain_score[d] * weight[d] for assessed d)
  / sum(weight[d] for assessed d)
)
```

Grades:

| Grade | Score |
| --- | ---: |
| A | ≥ 90 |
| B | 80–89 |
| C | 70–79 |
| D | 60–69 |
| F | < 60 |

A high score with one critical finding is still a failing release gate. The grade does not override the severity model.

## Coverage

Each domain records:

- `assessed`: whether any check or finding exists.
- `checks`: number of checks run.
- `findings`: number of findings.
- `score`: `null` when not assessed.

Examples:

| Mode | Likely assessed | Likely unassessed |
| --- | --- | --- |
| URL only | Security headers, document SEO, a11y, response performance | Architecture, clean code, Docker/CI |
| Repository only | Security source, architecture, clean code, SEO source, Docker/CI | Real-user CWV, deployed headers |
| Both | All domains, with stronger evidence | Nothing is guaranteed; runtime auth flows still untested |

Do not describe an unassessed domain as "clean". Say "not assessed".

## Reporting language

- Lead with score, grade, and the five highest-priority actions.
- Show counts by severity.
- State coverage and limitations before the detailed findings.
- Keep IDs stable across runs so fixes can be compared.
- Separate "confirmed" from "needs-review".
- Never claim a security guarantee; say what was checked and what was not.

## Comparing runs

Compare:

1. Critical/high count.
2. Specific finding IDs that disappeared or appeared.
3. Domain scores.
4. Coverage changes (a score change caused by new checks is not necessarily a regression).
5. Build/test/Lighthouse evidence.

Use the same target, mode, tool version, and flags. A URL score can move because of network or CDN changes; repeat before drawing conclusions.

## Release gate suggestion

A reasonable CI policy:

- Fail on any critical finding.
- Fail on any high security finding.
- Warn on high performance/SEO findings.
- Require a documented exception for accepted risks.

The scanner supports `--fail-on critical|high|medium|low`. Use `--fail-on high` for a strict gate and `--fail-on critical` for an initial rollout.
