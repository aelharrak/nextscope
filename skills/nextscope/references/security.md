# Security

## Threat model

The most common Next.js incidents are not exotic: leaked environment variables, an unprotected Server Action, a session cookie readable by JavaScript, a permissive image optimizer, and an outdated dependency. Start there.

## Secrets

Check:

- `.env*` files are ignored and untracked.
- `NEXT_PUBLIC_` variables contain no secret.
- `next.config` `env` block contains no secret.
- Docker `ARG`/`ENV` contains no secret.
- Source, tests, fixtures, and committed notebooks contain no live key.
- CI logs do not print secrets.

A `NEXT_PUBLIC_` value is embedded in client JavaScript. Renaming it later does not un-expose the old value; rotate it.

```ts
// bad: the browser can read this
process.env.NEXT_PUBLIC_STRIPE_SECRET_KEY;

// good: server-only module
import "server-only";
const key = process.env.STRIPE_SECRET_KEY;
```

Never print the value in a report. Report `file:line`, the pattern type, and `[redacted]`.

## Security headers

Baseline for an HTML app:

```js
// next.config.js
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  {
    key: "Strict-Transport-Security",
    value: "max-age=31536000; includeSubDomains",
  },
];

module.exports = {
  poweredByHeader: false,
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
};
```

CSP is deployment-specific. Start in report-only, remove `unsafe-eval`, prefer nonces or hashes over `unsafe-inline`, and list explicit script/style/connect/image sources. A CSP containing a bare `*` source is effectively no CSP.

If the platform or reverse proxy adds headers, verify the deployed response with `curl -I` and record both source and runtime evidence.

## Cookies

```ts
import { cookies } from "next/headers";

const store = await cookies();
store.set({
  name: "session",
  value: token,
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
  maxAge: 60 * 60 * 24 * 7,
});
```

- Session/authorization cookies: `httpOnly`, `secure` in production, `sameSite=lax` or `strict`.
- `sameSite: "none"` requires `secure`; modern browsers reject the combination otherwise.
- Do not store bearer tokens in `localStorage`; XSS can read them.
- CSRF: SameSite helps but is not sufficient for every flow; use origin checks or tokens for state-changing requests.

## Server Actions

Every mutating action needs authentication **and authorization**:

```ts
"use server";

import { auth } from "@/lib/auth";
import { z } from "zod";
import { db } from "@/lib/db";

const schema = z.object({ id: z.string().uuid() });

export async function deletePost(input: unknown) {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");

  const { id } = schema.parse(input);
  const post = await db.post.findUnique({ where: { id } });
  if (!post || post.authorId !== session.user.id) throw new Error("Forbidden");

  await db.post.delete({ where: { id } });
}
```

The scanner flags a mutating action with no common auth call. It is a heuristic: confirm the call path before reporting. Add `// nextscope:public-action` only when the action is intentionally public, with a comment explaining why.

Also:

- Validate input with a schema; do not trust TypeScript types at runtime.
- Return generic errors; do not leak stack traces or database details.
- Use `allowedOrigins` explicitly; never `*`.
- Rate-limit expensive or abuse-prone actions.

## Route handlers

```ts
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  // validate body, authorize the resource, then mutate
}
```

Mutating methods: `POST`, `PUT`, `PATCH`, `DELETE`. A public webhook is valid, but it must verify its signature and be marked `// nextscope:public-route` with a reason.

## Injection

- `dangerouslySetInnerHTML`: sanitize with a maintained allow-list library (DOMPurify, sanitize-html) or render JSX. Sanitization belongs on the server when the HTML is stored.
- `eval` / `new Function`: replace with parsing or a static dispatch table.
- `child_process`: keep out of request paths; use `execFile` with a fixed binary and argument array.
- SQL/ORM: use parameterized queries; never concatenate user input.
- SSRF: validate outbound URLs against an allow-list; block link-local, metadata, and private ranges.
- Open redirect: allow-list redirect targets or require relative paths.
- Path traversal: resolve and verify the path stays inside the intended root.

## Image optimizer

```js
// bad
images: {
  dangerouslyAllowSVG: true,
  remotePatterns: [{ protocol: "https", hostname: "**" }],
}

// good
images: {
  dangerouslyAllowSVG: false,
  remotePatterns: [
    { protocol: "https", hostname: "images.example.com", pathname: "/products/**" },
  ],
  contentSecurityPolicy: "default-src 'self'; script-src 'none'; sandbox;",
}
```

A wildcard hostname lets the optimizer fetch arbitrary remote images. With `dangerouslyAllowSVG`, a malicious SVG can become an active content risk. Restrict host, path, and SVG handling.

## Authentication and authorization

Look for:

- Middleware/proxy matcher gaps; a matcher that excludes `/api` or a new route group.
- Client-side role checks used as the only gate.
- IDOR: mutation uses an object ID without confirming ownership.
- JWT `decode` instead of `verify`; missing algorithm, issuer, audience, or expiry checks.
- Session fixation, missing rotation after login, long-lived tokens.
- Password reset tokens that are reusable or not expiry-bound.

Middleware is a routing layer, not a substitute for per-resource authorization. Enforce authorization at the data boundary too.

## Dependencies

Run `npm audit --omit=dev` when a `package-lock.json` exists. Review the advisory, reachable code path, and fix range. Do not run `npm audit fix --force` blindly. For pnpm/yarn/bun, use the native audit command and record that the scanner did not run it automatically.

## URL-only checks

Passive:

- Missing/weak CSP, HSTS, frame protection, nosniff, Referrer-Policy, Permissions-Policy.
- `Set-Cookie` flags.
- `X-Powered-By` and versioned `Server`.
- CORS `*` on the document.
- `http://` subresources.
- `noindex` headers/meta.
- Exposed `/.env`, `/.git/config`, `/package.json` only with `--probe` and authorization.

Do not run credential stuffing, fuzzing, exploit payloads, or authenticated destructive flows. This skill audits; it does not attack.
