# Next.js version notes

Use this file to avoid applying a rule from the wrong major. When exact behavior matters, verify against the current official docs and the installed version.

## Quick matrix

| Major | Status in 2026 | High-signal changes |
| --- | --- | --- |
| 12 and older | Out of support | Upgrade; assume unpatched framework issues |
| 13 | Legacy | App Router introduced; Server Actions experimental; old caching model |
| 14 | Legacy | Server Actions stable; `images.domains` deprecated in favor of `remotePatterns` |
| 15 | Supported/transitional | Async request APIs; `fetch` no longer cached by default; React 19 support |
| 16 | Current | `middleware.ts` → `proxy.ts`; `next lint` removed; Turbopack default |

Do not hardcode an upgrade recommendation without checking the project's React version, Node version, deployment target, and breaking-change guide.

## Next.js 13

- App Router is available but the Pages Router is still common.
- Server Actions may require experimental configuration.
- Caching defaults differ from 15+; do not apply "fetch is uncached by default" here.
- `next/font` is available; prefer it over external font links.
- Upgrade path usually goes through 14 then 15/16; test codemods and React compatibility.

## Next.js 14

- Server Actions are stable.
- `images.domains` is deprecated; use `images.remotePatterns`.
- Partial Prerendering may be experimental; do not assume production support.
- React 18 is the common baseline; check React 19 compatibility before jumping to 15+.

## Next.js 15

- `params`, `searchParams`, `cookies()`, `headers()`, and `draftMode()` are async. Synchronous access is deprecated.
- `fetch` requests are not cached by default. Be explicit about `cache` and `revalidate`.
- React 19 is supported; check third-party libraries for peer dependency compatibility.
- Route handlers and Server Actions still need explicit auth and validation.
- `next lint` may still exist depending on the minor; Next 16 removes it.

Migration patterns:

```tsx
// page
const { slug } = await params;
const { q } = await searchParams;

// cookies
const store = await cookies();

// explicit fetch policy
await fetch(url, { cache: "force-cache", next: { revalidate: 3600 } });
```

## Next.js 16

- `middleware.ts` is deprecated in favor of `proxy.ts`; export `proxy` instead of `middleware`.
- Remove `runtime: "nodejs"` from the proxy config where the new convention does not accept it.
- `next lint` is removed; use the ESLint CLI.
- Turbopack is the default bundler; verify custom webpack configuration and plugin compatibility.
- Node and React minimums may be higher than earlier majors; check `engines` and the upgrade guide.
- Proxy remains a request boundary, not a replacement for per-resource authorization.

Migration patterns:

```ts
// proxy.ts
export function proxy(request: Request) {
  return NextResponse.next();
}
```

## Version-sensitive findings

| Finding | Correct context |
| --- | --- |
| `middleware.ts` on Next 16 | Low: deprecation; migrate to `proxy.ts` |
| `proxy.ts` before Next 16 | High: file is not recognized |
| Sync `cookies()`/`headers()` on Next 15+ | High: deprecated, future breakage |
| Sync `params`/`searchParams` on Next 15+ | High: deprecated type/access |
| `fetch` "must be cached" on Next 15+ | Wrong: caching is opt-in; check intent |
| `next lint` on Next 16 | Low: command removed |
| `images.domains` on Next 14+ | Low: deprecated; use `remotePatterns` |
| App Router + `next/router` | High: wrong API |
| App Router + `next/head` | Medium: use metadata API |
| `output: "export"` + API routes/middleware | High: unsupported combination |

## Upgrade checklist

- [ ] Read the official upgrade guide for every major crossed.
- [ ] Pin Node and package manager versions.
- [ ] Upgrade React and React DOM together.
- [ ] Run the codemod, then review every change.
- [ ] Run typecheck, lint, tests, and build.
- [ ] Test auth, Server Actions, route handlers, and caching behavior.
- [ ] Verify headers, images, fonts, and sitemap on a preview deployment.
- [ ] Compare Lighthouse/CWV before and after.
- [ ] Keep a rollback path.
