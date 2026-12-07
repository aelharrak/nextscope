---
name: nextjs-upgrade
description: >-
  Plan and carry out a Next.js major upgrade (13 → 14 → 15 → 16) with React, Node,
  async request APIs, caching defaults, middleware → proxy, next lint removal, and
  Turbopack in mind. Use when the user asks to upgrade, migrate, or bump Next.js or
  React, asks what breaks between majors, or hits a deprecation such as sync
  cookies()/headers()/params, middleware.ts, images.domains, or next lint.
license: MIT
metadata:
  version: "1.0.1"
  author: Nextscope contributors
---

# Next.js Upgrade

Moves a Next.js app across majors one step at a time, with a measured before/after. Version facts live in `../nextscope/references/nextjs-version-notes.md`; read it first and verify anything version-sensitive against the official upgrade guide for each major crossed, because minors change details.

## 1. Baseline (read-only)

1. Record `next`, `react`, `react-dom`, `typescript`, Node (`engines`, `.nvmrc`, CI image), package manager and lockfile, router (`app/`, `pages/`, both), and hosting target.
2. Run the audit so there is something to compare against:

   ```bash
   node ../nextscope/scripts/nextscope.js repo <app> --out audit/before --format json,md
   ```

3. Run the project's own `typecheck`, `lint`, `test`, and `build` if they exist. Note what already fails — those failures are not caused by the upgrade.

## 2. Plan

Write the plan before touching files. One major per step; never jump 13 → 16 in one change.

For each step list: packages and target versions, the official codemod (`npx @next/codemod@latest upgrade <version>`; it does not run every migration codemod, so add `npx @next/codemod@latest next-async-request-api .` when sync request APIs remain), and the breaking changes that apply to *this* codebase — found by searching it, not copied from the guide. Typical searches:

| Crossing | Search for |
| --- | --- |
| → 14 | `images.domains`, experimental `serverActions` flag |
| → 15 | sync `cookies()`, `headers()`, `draftMode()`, `params`, `searchParams`; `fetch` that relies on default caching; React 19 peer conflicts |
| → 16 | `middleware.ts` / `export function middleware`, `next lint` in scripts and CI, custom `webpack` config (Turbopack default), Node minimum |

Get the user's approval of the plan.

## 3. Execute each step

1. Make sure the tree is committed or the user accepts working on a dirty tree. Do not commit, stash, or reset on your own.
2. Update packages with the project's package manager; React and React DOM move together.
3. Run the codemod, then **read every change it made**. Codemods leave `@next-codemod-error` markers and `UnsafeUnwrapped` casts that need a human fix.
4. Fix the remaining breaking changes found in the plan.
5. Run `typecheck`, `lint`, `test`, `build`. Stop on failure and fix or report it; do not continue to the next major on a broken build.

## 4. Prove it

```bash
node ../nextscope/scripts/nextscope.js repo <app> --out audit/after --format json,md --baseline audit/before.json
node ../nextscope/scripts/nextscope.js diff audit/before.json audit/after.json
```

Report the score delta, findings fixed by the upgrade, and any new ones. Flag behavior that the scan cannot prove and the user must test on a preview deployment: caching and revalidation, auth in proxy/middleware, Server Actions, images, and headers.

## Rules

- Never upgrade without a plan the user approved.
- Do not change unrelated dependencies.
- Keep a rollback path: the previous lockfile and the exact versions.
