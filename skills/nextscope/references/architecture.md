# Architecture

## Identify the shape

- Router: `app/`, `pages/`, both, or `src/app` / `src/pages`.
- Next.js major, React major, TypeScript, package manager.
- Deployment: Vercel, Node server, Docker, static export, edge.
- Rendering: static, ISR, dynamic, streaming, client-heavy.
- Data layer: Server Components, route handlers, Server Actions, external API.

Both routers are supported during migration, but every new feature should have one owner. Mixed routing makes caching, layouts, and metadata behavior harder to reason about.

## App Router boundaries

| File | Role |
| --- | --- |
| `layout.tsx` | Shared UI; must remain a Server Component unless there is a strong reason. |
| `page.tsx` | Route entry; can be async and fetch data. |
| `loading.tsx` | Instant loading fallback for the segment. |
| `error.tsx` | Client error boundary. |
| `not-found.tsx` | 404 boundary. |
| `route.ts` | Route handler; no JSX. |
| `middleware.ts` / `proxy.ts` | Request boundary; not a data-authorization layer. |
| `sitemap.ts`, `robots.ts`, `manifest.ts` | Metadata routes. |

Do not use `next/router`, `next/head`, `getServerSideProps`, `getStaticProps`, or `getStaticPaths` in App Router files. Use `next/navigation`, the `metadata` API, Server Component fetches, and `generateStaticParams`.

## Async request APIs (Next.js 15+)

`params`, `searchParams`, `cookies()`, `headers()`, and `draftMode()` are async.

```tsx
// Next.js 15+
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ q?: string }>;
}) {
  const { slug } = await params;
  const { q } = await searchParams;
  return <h1>{slug} {q}</h1>;
}
```

```ts
import { cookies } from "next/headers";
const store = await cookies();
```

Next.js 16 continues this model. Synchronous access is deprecated and should be treated as a migration blocker, not a style preference.

## Middleware → Proxy (Next.js 16+)

```ts
// proxy.ts
import { NextResponse } from "next/server";

export function proxy(request: Request) {
  const response = NextResponse.next();
  response.headers.set("x-request-id", crypto.randomUUID());
  return response;
}

export const config = { matcher: ["/dashboard/:path*"] };
```

Rename `middleware.ts` to `proxy.ts` and the exported function from `middleware` to `proxy`. Remove `runtime: "nodejs"` from the config where the new convention does not accept it. On a pre-16 version, `proxy.ts` is not recognized.

Middleware/proxy is for redirects, rewrites, headers, and coarse routing. Enforce authorization per resource at the data boundary.

## Server Actions

- File-level `"use server"` or inline `"use server"` on an async function.
- Treat every action as a public HTTP endpoint.
- Authenticate, authorize, validate, and rate-limit.
- Return serializable data; do not leak internal errors.
- Revalidate the affected path/tag after mutation.

## Route handlers

- `app/api/**/route.ts` exports `GET`, `POST`, `PUT`, `PATCH`, `DELETE`.
- Node runtime by default; `export const runtime = "edge"` opts into edge constraints.
- Do not import `fs`, `path`, `child_process`, Prisma, bcrypt, or Node-only libraries in edge routes.
- Validate input, check auth, and set explicit cache headers.

## Static export

`output: "export"` cannot support Server Actions, dynamic route handlers, middleware/proxy, or the default image optimizer. If export is required, remove or relocate those features and verify `next build` produces the expected `out/` directory.

## Monorepos

Audit each Next.js application separately. Shared packages can contain secrets, unsafe utilities, or client-boundary violations that the app-level scan will not attribute correctly. Record the app root and the package manager used at that root.

## Architecture review questions

1. Which routes are static, ISR, dynamic, and streaming?
2. Where does authentication happen, and where is authorization enforced?
3. Which modules are server-only, and can a client import them accidentally?
4. Is there one source of truth for headers, caching, and redirects?
5. Are route handlers and Server Actions treated as public endpoints?
6. Does the deployment target support the features the code uses?
7. Is the migration between routers deliberate and bounded?
