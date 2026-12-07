# Performance

## Measure first

| Metric | Good | Needs work | Poor |
| --- | ---: | ---: | ---: |
| LCP | ≤ 2.5s | 2.5–4.0s | > 4.0s |
| INP | ≤ 200ms | 200–500ms | > 500ms |
| CLS | ≤ 0.1 | 0.1–0.25 | > 0.25 |
| TTFB | ≤ 800ms | 0.8–1.8s | > 1.8s |

Use field data (CrUX/RUM) for user experience and Lighthouse for lab diagnosis. A URL scan without Lighthouse measures only the HTML response and payload shape; do not report it as a Core Web Vitals score.

## Server vs client components

`"use client"` is not a bug. It is a bundle boundary. The cost is the JavaScript shipped for that subtree and everything it imports.

Rules of thumb:

- Keep `app/layout.tsx` a Server Component. A client root layout forces the whole tree into the client bundle.
- Put `"use client"` on the smallest interactive leaf, not on the page.
- Fetch data in Server Components where possible; pass only serializable props.
- Use `next/dynamic` for heavy client-only widgets, charts, editors, maps, and modals that are not needed on first paint.
- Do not import server-only modules into client files. Use `import "server-only"` in server utilities to fail fast.

```tsx
// app/page.tsx (server)
import { ProductView } from "./product-view";

export default async function Page() {
  const product = await getProduct();
  return <ProductView product={product} />;
}
```

```tsx
// product-view.tsx (small client leaf)
"use client";
export function ProductView({ product }: { product: Product }) {
  return <button onClick={() => addToCart(product.id)}>Add to cart</button>;
}
```

## Images

- Use `next/image` with explicit dimensions or `fill` plus `sizes`.
- One `priority` image above the fold; everything else lazy by default.
- Serve AVIF/WebP; configure `images.formats`.
- Avoid `unoptimized` unless a CDN already handles resizing and format negotiation.
- Do not use a wildcard remote host; it is both a security and cache problem.
- Use `placeholder="blur"` for large hero images when a blur data URL is available.

```tsx
<Image
  src="/hero.jpg"
  alt="Team collaborating"
  width={1200}
  height={630}
  priority
  sizes="(max-width: 768px) 100vw, 1200px"
/>
```

## Fonts

Use `next/font` so fonts are self-hosted, preloaded, and metric-adjusted:

```tsx
import { Inter } from "next/font/google";
const inter = Inter({ subsets: ["latin"], display: "swap" });
```

External Google Fonts `<link>` or CSS `@import` adds a third-party connection and can delay text rendering. Avoid loading many weights; subset and preload only what is used.

## Bundles

Signals:

- Heavy dependencies reachable from client components.
- Barrel imports from large libraries.
- Many client components and a large shared chunk.
- Large `__NEXT_DATA__` or RSC payload.
- Too many third-party scripts.

Actions:

- Run `@next/bundle-analyzer` and inspect the client chunks for the route.
- Import per path (`lodash/merge`, `react-icons/fi`) instead of the barrel.
- Enable `experimental.optimizePackageImports` for known heavy packages.
- Dynamically import route-specific widgets.
- Remove duplicate UI libraries, moment/lodash full builds, and unused polyfills.
- Load analytics and chat widgets after interaction or idle.

```js
// next.config.js
experimental: {
  optimizePackageImports: ["@mui/icons-material", "lodash", "react-icons"],
}
```

Verify the actual bundle after the change; optimizer flags are not proof.

## Rendering and caching

- `dynamic = "force-dynamic"` and `revalidate = 0` disable caching. Use them only for personalized or real-time routes.
- Next.js 15 changed `fetch` caching defaults; be explicit with `cache` and `next.revalidate` on requests that need a policy.
- Use `generateStaticParams` for content routes whose slugs are known at build time.
- Use `revalidatePath`/`revalidateTag` for on-demand invalidation.
- Stream slow subtrees with `Suspense` and `loading.tsx`.
- Do not cache personalized data in a shared cache without a user-specific key.

```tsx
// static content, refresh hourly
export const revalidate = 3600;
```

```tsx
// stream a slow section
<Suspense fallback={<Skeleton />}>
  <Recommendations />
</Suspense>
```

## Third-party scripts

Every tag costs DNS, TLS, main-thread time, and privacy review. Use `next/script` with `afterInteractive` or `lazyOnload`; reserve `beforeInteractive` for consent or critical bootstrapping. Self-host small scripts where possible.

## URL-level checks

The URL scanner looks at:

- HTML size, compression, and cache policy.
- Number of scripts, stylesheets, images, and third-party origins.
- Raw vs optimized images.
- Inline script payload and serialized Next.js data.
- Response time (network-dependent; label it).
- Lighthouse scores and LCP/CLS/TBT/TTFB when `--lighthouse` is used.

It cannot see bundle composition, server render cost, database queries, or real-user INP. State that limitation.

## Fix order

1. Remove render-blocking and oversized resources on the LCP path.
2. Fix CLS from images, fonts, and embeds.
3. Reduce client JavaScript on the interaction path.
4. Cache or statically render routes that do not need per-request data.
5. Re-measure with the same tool/device/network and compare.
