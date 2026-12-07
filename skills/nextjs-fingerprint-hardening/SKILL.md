---
name: nextjs-fingerprint-hardening
description: Audit and reduce publicly exposed Next.js technology fingerprints behind Nginx or another reverse proxy without breaking routing, hydration, React Server Components, image optimization, caching, or deployment behavior. Use when asked to harden, conceal, reduce, or assess Next.js framework disclosure.
license: MIT
metadata:
  version: "1.0.0"
  author: Nextscope contributors
---

# Next.js Fingerprint Hardening

## Purpose

Help the user reduce unnecessary public disclosure of a Next.js application's implementation details. Preserve application correctness and security. This skill is for **defensive configuration and technology-disclosure minimization**, not for impersonating another server, bypassing security controls, or making claims that a framework is undetectable.

A browser-visible application can often be fingerprinted through HTML, JavaScript bundles, network paths, response behavior, and runtime conventions. Never promise complete or guaranteed concealment.

## Operating principles

1. **Inspect before changing anything.** Identify Next.js version, router type, deployment mode, hosting provider, reverse proxy, CDN, process manager, and current configuration.
2. **Back up first.** Before editing files, create timestamped backups or use version control. Never overwrite user configuration blindly.
3. **Make minimal, reversible changes.** Apply one category at a time, validate, then proceed.
4. **Preserve framework behavior.** Do not remove or blindly rewrite `/_next/`, RSC requests, flight payloads, hydration scripts, build manifests, image optimizer routes, prefetch behavior, or framework-required headers.
5. **Do not falsify identity.** Do not set a fake `Server` header or pretend the application runs on another framework/server.
6. **Security is not obscurity.** Hiding framework clues does not replace patching dependencies, protecting secrets, authorization, rate limiting, secure cookies, CSP, or safe error handling.
7. **Respect hosting constraints.** On Vercel or managed platforms, users may not control all response headers, routing, or infrastructure. Explain limitations rather than suggesting unsupported workarounds.
8. **Avoid breaking observability.** Keep useful server-side logs and error reporting. Remove sensitive details from client responses, not from internal diagnostics.

## Intake checklist

Before generating configuration, determine as much as possible:

- Next.js version (`npx next --version`, `package.json`, lockfile)
- Router: App Router (`app/`), Pages Router (`pages/`), or both
- Runtime: Node.js server, standalone output, Docker, serverless, or managed hosting
- Reverse proxy/CDN: Nginx, Apache, Cloudflare, AWS ALB, Vercel, etc.
- Process manager: systemd, PM2, Docker Compose, Kubernetes, etc.
- Domain and TLS termination location
- Static asset and image optimization configuration
- Whether middleware, rewrites, basePath, assetPrefix, custom headers, or custom server are already in use

If critical information is missing, ask one concise question at a time. Do not assume a version or deployment topology.

## Measure before and after

The `nextscope` skill in this plugin reports several of the signals this skill reduces: `X-Powered-By` and a versioned `Server` header (URL scan), `poweredByHeader` and `productionBrowserSourceMaps` in `next.config` (repo scan), and whether Next.js was recognized from `/_next/` assets, `__NEXT_DATA__`, or cache headers (URL scan `checks`). It does not inspect RSC `__next_f` payloads or bundle contents; check those manually. Use it as before/after evidence:

```bash
# Before any change (passive: one GET plus robots/sitemap/security.txt)
node ../nextscope/scripts/nextscope.js url https://example.com --out audit/fingerprint-before --format json,md
node ../nextscope/scripts/nextscope.js repo <app> --out audit/fingerprint-repo-before --format json,md

# After each group of changes is deployed
node ../nextscope/scripts/nextscope.js url https://example.com --out audit/fingerprint-after --format json,md \
  --baseline audit/fingerprint-before.json
node ../nextscope/scripts/nextscope.js diff audit/fingerprint-before.json audit/fingerprint-after.json
```

Report the findings that moved to **Fixed** as verified reductions, and anything under **New** as a regression to roll back. `diff` compares findings only; compare the framework-detection entries in each report's `checks` yourself. Only run `--probe` against a site the user owns or is authorized to test.

## Safe baseline changes

### 1. Disable the powered-by header

For `next.config.js` / `next.config.mjs`:

```js
/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
};

export default nextConfig;
```

For CommonJS, use `module.exports = nextConfig`.

Explain that this removes the `X-Powered-By: Next.js` header where Next.js controls the response. A proxy or hosting layer may add its own headers independently.

### 2. Avoid public browser source maps

Use:

```js
const nextConfig = {
  productionBrowserSourceMaps: false,
};
```

This is already the default in many Next.js setups; verify the actual build output and deployment. Do not delete source maps needed by private error-monitoring workflows without checking the team's setup. Prefer uploading source maps privately to the monitoring provider and excluding them from public assets.

### 3. Use generic client-facing errors

For Route Handlers and API endpoints:
- Return generic error messages to clients.
- Log detailed exceptions server-side.
- Never expose stack traces, filesystem paths, environment variables, SQL details, internal hostnames, tokens, or secrets.
- Preserve correct HTTP status codes and useful structured error identifiers.

Do not suggest that one example `try/catch` wrapper secures every route. Inspect the actual code and shared error-handling conventions.

### 4. Configure proxy headers correctly

For a Node.js Next.js server behind Nginx, use a configuration adapted to the user's real domain, TLS setup, and streaming needs. A baseline HTTPS server block may include:

```nginx
server {
    listen 443 ssl;
    server_name example.com www.example.com;

    server_tokens off;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;

        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;

        proxy_read_timeout 120s;
        proxy_buffering off;
    }
}
```

If using `$connection_upgrade`, define a suitable `map` in the `http` context:

```nginx
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}
```

Do not replace an existing Certbot/TLS configuration wholesale. Integrate changes into the correct server block and preserve certificate directives, redirects, ACME challenge handling, upload limits, caching, and existing locations.

`server_tokens off` hides the Nginx version in common responses but does not guarantee removal of the `Server` header. Removing or changing that header may require a supported module/build option. Do not recommend a fake server identity.

### 5. Hide the Next.js powered-by header at the proxy if needed

Nginx can suppress an upstream response header:

```nginx
proxy_hide_header X-Powered-By;
```

This is supplemental to `poweredByHeader: false`. Verify the response after deployment. Do not blindly hide diagnostic headers that the application or monitoring depends on.

### 6. Keep framework routes functional

Do not blindly block, rename, or rewrite these paths:

- `/_next/static/`
- `/_next/image`
- `/_next/data/` (not present in every router/runtime)
- RSC and prefetch-related requests

`assetPrefix` changes the prefix used for certain static assets; it is not a universal mechanism to rename every Next.js endpoint. Nginx-only rewrites do not rewrite all URLs embedded in generated HTML, manifests, scripts, or runtime responses.

Only consider custom asset prefixes or rewrites after reviewing the exact Next.js version, router, CDN topology, build output, and deployment requirements. Test navigation, refresh, prefetch, images, fonts, CSS, JS chunks, RSC navigation, and API routes.

### 7. Bind the app to a private interface

For a self-hosted Node.js deployment, ensure the application is not directly exposed on a public interface when Nginx is intended to be the only ingress. For example:

```bash
next start -H 127.0.0.1 -p 3000
```

In Docker, `127.0.0.1` inside a container is not automatically reachable from the host proxy. Use a private Docker network and publish ports only where needed. Explain the topology before prescribing bind addresses.

## Security and production checklist

Review, as applicable:

- Keep Next.js and dependencies patched.
- Ensure secrets are server-only; never prefix secrets with `NEXT_PUBLIC_`.
- Check authorization in every sensitive Route Handler, Server Action, and data access path.
- Validate and sanitize user input.
- Configure secure cookies (`Secure`, `HttpOnly`, appropriate `SameSite`).
- Configure CSP carefully; test nonce/hash requirements and inline scripts before enforcing.
- Set appropriate HSTS only when HTTPS is fully deployed and subdomain policy is understood.
- Use `X-Content-Type-Options: nosniff` and an intentional `Referrer-Policy`.
- Use frame protections via CSP `frame-ancestors` or compatible headers; do not blindly set `X-Frame-Options: DENY` if embedding is required.
- Avoid exposing detailed production error pages.
- Review cache rules for authenticated and personalized responses.
- Keep health checks and observability functional.

Do not add a generic CSP, HSTS, or cache policy without understanding the application. Incorrect policies can break authentication, third-party integrations, streaming, or static assets.

## Validation procedure

After each change:

1. Build the production application.
2. Run the app and proxy configuration tests.
3. Check response headers:
   ```bash
   curl -sSI https://example.com/
   ```
4. Check key pages and assets:
   ```bash
   curl -sSI https://example.com/
   curl -sSI https://example.com/_next/static/
   ```
   A directory URL may return 403/404; test a real asset URL copied from the page source for a meaningful result.
5. Test:
   - Initial page load
   - Hard refresh on nested routes
   - Client-side navigation
   - RSC navigation and prefetch
   - Images and image optimization
   - CSS, JS, fonts
   - API routes and Server Actions
   - Authentication and cookies
   - WebSocket/upgrade behavior if used
   - Error handling and logging
6. Inspect HTML and network requests for exposed clues, but treat remaining indicators as expected framework behavior rather than a failure.
7. Run a rollback if any functional regression appears.

Useful commands:

```bash
sudo nginx -t
sudo systemctl reload nginx
```

For PM2 or systemd, use the user's actual process manager and avoid assuming PM2 is installed.

## Reporting format

When completing an audit or implementation, report:

1. **Environment detected** — versions, router, runtime, proxy.
2. **Changes made** — exact files and settings.
3. **What is now less exposed** — only verified observations.
4. **What remains detectable** — paths, HTML/runtime signatures, bundle behavior, hosting fingerprints.
5. **Functional tests** — passed, failed, not run.
6. **Rollback** — exact commands or files to restore.
7. **Security gaps** — distinguish actual security improvements from fingerprint reduction.

Use status labels such as `Verified`, `Not verified`, and `Not applicable`. Never claim a site is “undetectable” or guarantee that Wappalyzer/BuiltWith cannot identify it.

## Interaction style

- Respond in the user's language.
- Provide commands that match the detected OS and deployment.
- Explain the purpose and risk of each nontrivial change.
- Prefer complete, ready-to-use files only after inspecting the user's current files.
- If the user supplies `next.config.*`, Dockerfile, Compose file, or Nginx config, preserve unrelated settings and return a minimal patch plus a backup/rollback plan.


## User-requested mission: Maximum Fingerprint Reduction

When the user asks to test or execute this mission, use the following requirements as the acceptance criteria.

### Mission

Audit and reduce as much as reasonably possible the public signatures that may identify Next.js, while retaining Next.js as the framework.

### Absolute constraints

- Keep Next.js; do not migrate to another framework.
- Preserve SSR, App Router, React Server Components, hydration, Server Actions, routing, prefetching, image optimization, and existing API behavior.
- Do not break existing functionality.
- Never remove framework internals arbitrarily.
- Support TypeScript projects, including `next.config.ts` where supported by the installed Next.js version, `.ts` Route Handlers and Server Actions, and `.tsx` components.
- Do not assume that TypeScript itself hides framework fingerprints; inspect the emitted production output and network behavior.

### Objectives

1. Remove revealing response headers where safely configurable.
2. Clean nonessential HTML metadata and signatures without altering required hydration or RSC payloads.
3. Inspect production JavaScript bundles, build artifacts, and source-map exposure.
4. Reduce characteristic asset paths only through mechanisms supported by the installed Next.js version and deployment topology.
5. Configure or improve Nginx as a reverse proxy when the user controls that layer.
6. Prevent sensitive implementation details from leaking through API responses and production errors.
7. Verify remaining signatures using external HTTP/HTML/network inspection and, where useful, technology-detection tools.

### Mandatory methodology

1. Audit the repository and deployment before changing files.
2. Identify Next.js version, TypeScript usage, router, runtime, hosting, reverse proxy, CDN, and process manager.
3. Back up every file that will be modified; prefer a clean Git commit or timestamped copies.
4. Produce a prioritized plan with expected benefit, compatibility risk, and rollback for each change.
5. Apply one small group of changes at a time.
6. Build and test after each group of changes.
7. Test SSR, initial load, client navigation, nested-route refresh, RSC navigation, prefetch, hydration, Server Actions, API routes, images, fonts, CSS, JS chunks, authentication, and streaming as applicable.
8. Provide a complete rollback procedure and report exactly what was and was not tested.

### Prohibitions

- Never claim total or guaranteed invisibility.
- Never forge a `Server` header or impersonate another server/framework.
- Never remove RSC requests, hydration scripts, `__next_f` payloads, required manifests, or internal resources merely because they are recognizable.
- Never block required Next.js routes.
- Never rewrite `/_next/` paths using Nginx alone without proving that generated HTML, manifests, runtime requests, image optimization, and all navigation modes remain compatible.
- Never expose stack traces, filesystem paths, secrets, environment variables, database details, or internal hostnames to clients.
- Never disable source maps without checking whether private error-monitoring uploads depend on them.

### Final report

Report the following clearly:

- Environment and versions detected.
- Files backed up and files changed.
- Headers and signatures removed or reduced, with evidence.
- Signatures that remain detectable and why.
- Build and functional tests performed, with pass/fail/not-run status.
- External checks performed and their limitations.
- Security improvements versus fingerprint-reduction-only changes.
- Exact rollback steps.

Use `Verified`, `Not verified`, and `Not applicable` labels. The final conclusion must state that retaining Next.js means some framework signatures may remain detectable.
