# Clean code

## TypeScript

Enable strict mode first; fix errors incrementally rather than weakening the compiler.

```json
{
  "compilerOptions": {
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true,
    "noEmit": true
  }
}
```

- Replace `any` with a domain type, `unknown` plus validation, or a generic constraint.
- Prefer `@ts-expect-error` with a reason over `@ts-ignore`; the former fails when the error disappears.
- Do not use non-null assertions (`!`) to silence null checks at trust boundaries.
- Validate external data with Zod, Valibot, or a hand-written parser; TypeScript types are erased at runtime.

## ESLint

Use `eslint-config-next` plus accessibility and import rules. In Next.js 16, `next lint` was removed; use the ESLint CLI.

```json
{
  "scripts": {
    "lint": "eslint .",
    "typecheck": "tsc --noEmit",
    "test": "vitest run"
  }
}
```

Suppressions are debt. A disable comment should include a reason and be scoped to one line where possible.

## Complexity and size

A file over ~500 lines or a function over ~50 lines is a review smell, not automatically a bug. Ask:

- Does the module have more than one reason to change?
- Can the pure logic be extracted and tested without React or the network?
- Are nested conditionals hiding a state machine?
- Is duplication caused by copy-paste or by a missing domain concept?

Prefer small pure functions, explicit data shapes, and one source of truth for business rules.

## Naming and structure

- Name by intent (`canDeletePost`, `parseCheckoutSession`) rather than implementation.
- Keep route files thin; move reusable logic to `lib/` or feature modules.
- Collocate feature components, hooks, and tests when the project already does so.
- Avoid barrel files that pull large dependency graphs into client bundles.
- Keep server-only utilities in a `server/` boundary and import `server-only`.

## Error handling

- Do not swallow errors with empty `catch` blocks.
- Convert infrastructure errors into user-safe messages at the boundary.
- Log structured context (request ID, route, user ID) without secrets or full payloads.
- Return correct HTTP status codes: 400 validation, 401 unauthenticated, 403 forbidden, 404 missing, 409 conflict, 429 rate limit.
- In React, provide `error.tsx` and a meaningful fallback.

## Tests

At minimum:

- A smoke test for the root route and one critical flow.
- Authorization tests for each mutating Server Action/route handler.
- A regression test for every high/critical finding you fix.
- Typecheck and lint in CI.

## Reproducibility

- Commit exactly one lockfile.
- Pin the package manager with `packageManager`.
- Pin Node with `.nvmrc`/`.node-version` and `engines`.
- Use `npm ci`, `pnpm install --frozen-lockfile`, or the equivalent in CI and Docker.
- Keep generated files out of the repository unless the project intentionally commits them.
- Remove debug `console.log` from production paths; use a logger with levels.

## Review checklist

- [ ] `strict` is on.
- [ ] Lint, typecheck, and tests run in CI.
- [ ] No unexplained `any`, `@ts-ignore`, or broad `eslint-disable`.
- [ ] No secrets or debug credentials in source/tests.
- [ ] One lockfile and one package manager.
- [ ] Mutations validate input and authorize the resource.
- [ ] Error states are handled and observable.
- [ ] Large files have a clear reason to exist.
