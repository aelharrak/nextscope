# Infrastructure

## Docker

A production Next.js image should be multi-stage, reproducible, non-root, and minimal.

```dockerfile
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
RUN addgroup -S nextjs && adduser -S nextjs -G nextjs
COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nextjs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nextjs /app/.next/static ./.next/static
USER nextjs
EXPOSE 3000
ENV PORT=3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "server.js"]
```

Requires `output: "standalone"` in `next.config`. Add `.dockerignore`:

```text
.git
.gitignore
.env*
.next
node_modules
coverage
playwright-report
test-results
Dockerfile*
README.md
```

Rules:

- Use `npm ci` / `pnpm install --frozen-lockfile`, not an unpinned install.
- Never bake secrets into `ARG` or `ENV`; use BuildKit secrets or runtime injection.
- Run as a non-root user.
- Pin the Node major to match `engines`/`.nvmrc`.
- Add a health endpoint and a real health check.
- Keep build tools out of the runtime stage.

## CI

Required gates for a production Next.js app:

- Install with a frozen lockfile.
- Lint.
- Typecheck.
- Unit/integration tests.
- Build.
- Dependency audit (or a scheduled SCA job).
- Secret scanning.

Least privilege:

```yaml
permissions:
  contents: read
```

Avoid `pull_request_target` with checkout of untrusted PR code. If used, never expose repository secrets to fork code.

Pin third-party actions to a commit SHA where your security policy requires it. Do not echo secrets or derived credentials.

## Environment variables

- Keep server secrets out of `NEXT_PUBLIC_`.
- Validate env at startup with Zod/Valibot and fail fast.
- Provide a sanitized `.env.example`.
- Use separate values for preview/staging/production.
- Rotate any value that was committed, even if the commit was reverted.
- Do not expose secrets through `next.config` `env` or Docker build args.

```ts
// lib/env.ts
import "server-only";
import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().url(),
  SESSION_SECRET: z.string().min(32),
});

export const env = schema.parse(process.env);
```

## Edge and reverse proxy

At the CDN/proxy:

- Add or verify security headers.
- Enable Brotli/gzip.
- Cache immutable `/_next/static/*` assets for a year.
- Cache HTML only when the route policy allows it.
- Normalize redirects and avoid redirect chains.
- Set request/response size limits.
- Hide server version headers.
- Rate-limit authentication and mutation endpoints.

Nginx checklist:

- `server_tokens off;`
- `add_header X-Content-Type-Options nosniff always;`
- `add_header X-Frame-Options DENY always;`
- `add_header Referrer-Policy strict-origin-when-cross-origin always;`
- HSTS on HTTPS.
- gzip/brotli enabled.
- `proxy_cache` only for cacheable responses.
- Request body and header limits.

## Static export and image optimization

`output: "export"` disables the default image optimizer, Server Actions, dynamic route handlers, and middleware/proxy. If you use static export, configure a custom image loader/CDN and remove or relocate unsupported features.

## Observability

- Health endpoint that checks critical dependencies without leaking details.
- Structured logs with request IDs.
- Error tracking with source maps uploaded privately, not served publicly.
- Uptime checks from outside the platform.
- Alert on 5xx rate, latency, and saturation.

## Release checklist

- [ ] Build is reproducible from the lockfile.
- [ ] Image runs as non-root and has a health check.
- [ ] Secrets are injected at runtime.
- [ ] Headers verified on the deployed URL.
- [ ] Cache policy verified for HTML and static assets.
- [ ] CI gates lint/typecheck/test/build.
- [ ] Source maps are private.
- [ ] Rollback path is documented.
