# SEO

## Baseline metadata

```tsx
// app/layout.tsx
import type { Metadata } from "next";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://example.com"),
  title: {
    default: "Example — Product",
    template: "%s | Example",
  },
  description: "A concise description of the product and its audience.",
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    url: "/",
    title: "Example — Product",
    description: "A concise description of the product and its audience.",
    images: [{ url: "/og.jpg", width: 1200, height: 630, alt: "Example" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Example — Product",
    description: "A concise description of the product and its audience.",
    images: ["/og.jpg"],
  },
  robots: { index: true, follow: true },
};
```

- `metadataBase` makes relative canonical and Open Graph URLs absolute.
- Each important page should override title, description, canonical, and Open Graph data.
- Do not use `next/head` in the App Router; use the metadata API.
- Do not set `noindex` on public production pages.

## Dynamic routes (Next.js 15+)

```tsx
export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const post = await getPost(slug);
  if (!post) return { title: "Not found", robots: { index: false } };

  return {
    title: post.title,
    description: post.excerpt,
    alternates: { canonical: `/blog/${slug}` },
    openGraph: { title: post.title, description: post.excerpt, images: [post.cover] },
  };
}
```

Canonical URLs should identify the preferred URL, not every filter/sort combination. Paginated pages need a deliberate strategy (self-canonical plus prev/next links, or noindex on deep filter combinations).

## Sitemap

```ts
// app/sitemap.ts
import type { MetadataRoute } from "next";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const posts = await getPublishedPosts();
  return [
    { url: "https://example.com", lastModified: new Date(), changeFrequency: "weekly", priority: 1 },
    ...posts.map((post) => ({
      url: `https://example.com/blog/${post.slug}`,
      lastModified: post.updatedAt,
      changeFrequency: "monthly" as const,
      priority: 0.7,
    })),
  ];
}
```

Include canonical, indexable URLs only. Do not list private, draft, or redirecting pages.

## Robots

```ts
// app/robots.ts
import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/admin", "/api"] }],
    sitemap: "https://example.com/sitemap.xml",
  };
}
```

Block private paths, not the whole site. Staging/preview environments should be noindex, but production should not inherit that setting.

## Headings and content

- One H1 per page, matching the page's primary intent.
- Use H2/H3 for structure, not for visual size.
- Write descriptive link text; avoid "click here".
- Add alt text for informative images; `alt=""` for decorative images.
- Use semantic HTML (`main`, `nav`, `article`, `section`) before ARIA.

## Structured data

Add JSON-LD only when the page matches the schema:

```tsx
const jsonLd = {
  "@context": "https://schema.org",
  "@type": "Product",
  name: product.name,
  image: product.images,
  description: product.description,
  offers: {
    "@type": "Offer",
    priceCurrency: "USD",
    price: product.price,
    availability: "https://schema.org/InStock",
  },
};

<script
  type="application/ld+json"
  dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
/>
```

Validate with a schema validator. Do not mark up content that is not visible on the page.

## URL-only checks

- Title, description, canonical, Open Graph.
- H1 count, lang attribute, viewport.
- `robots.txt`, `sitemap.xml`, `X-Robots-Tag`, meta robots.
- `noindex` on production.
- Root status code and redirect chain.

The URL scanner cannot see whether a page is reachable from internal links, whether content is duplicated across locales, or whether the sitemap is complete. Review the route inventory in the repository as well.

## Common failures

| Symptom | Likely cause |
| --- | --- |
| Generic title on every page | Root metadata only; no `generateMetadata` |
| Relative OG image URLs | Missing `metadataBase` |
| Sitemap 404 | No `app/sitemap.ts` and no static `public/sitemap.xml` |
| Crawl blocked | `robots.txt` disallows `/` or a proxy adds `X-Robots-Tag: noindex` |
| Wrong canonical | Canonical hardcoded to the homepage |
| Duplicate content | Filter/sort/pagination URLs indexable without canonical policy |
