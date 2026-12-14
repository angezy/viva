# Viva storefront improvement plan

Date: 2026-12-14. Scope: the local Viva checkout (Weluxo storefront), mobile and desktop, public catalog and product pages, and the storefront API. No deployment, data migration, checkout charge, or production change is included.

## Evidence and priority

| Priority | Finding | Fix and acceptance |
| --- | --- | --- |
| P0 | The shop previously treated a failed catalog request like an empty store. The same-origin proxy could wait without a catalog deadline. | Separate retryable error from true empty results; bound the shop GET without retrying or changing checkout. Verify failure, malformed payload, retry, empty and populated responses. |
| P0 | A product detail page loads the full `/api/shop` response after hydration. Missing products and transport failures can both look like a client-side not-found view. | Add a public product-by-slug read contract, then render name/summary and metadata in a Next server page around the existing interactive purchase and gallery components. A valid slug should show useful HTML with JS off; a missing slug returns actual 404; an upstream failure is not cached or presented as missing. Preserve variant identifiers, pricing, stock and checkout invariants. |
| P1 | Shop and home load the entire catalog; Express populates media, descriptions, variants and other detail data for every item. | Introduce a compact, indexed, paginated list contract with deterministic sort and filters. Preserve legacy `/api/shop` while callers migrate. Compare payload bytes and query/request durations on a disposable fixture; check search/filter/sort, pagination, deduplication, and deep links. |
| P1 | The sitemap advertised a transactional URL and gave pages a fresh timestamp without evidence of changes. Product pages lack per-product server metadata. | Keep only unique public URLs and report lastmod only when known from a reliable source. After the product server split, add a unique canonical, descriptive title, OG image and truthful Product/Offer or ProductGroup data consistent with visible prices, currency, stock and variants. Verify initial HTML, status codes, and Google rich-results eligibility without promising a ranking gain. |
| P1 | Placeholder-only fields and focus-triggered menus weaken keyboard use. The product shipping choices lack clear associated labels, and the returns affordance is incomplete. | Give controls clear names and workable focus; label shipping controls and connect shoppers to the existing return policy. Remove or verify generic guarantees before showing them. Test 320, 390, 768 and 1440 px, keyboard tab/escape/activation, focus visibility, contrast and overflow. Preserve cart toast and gallery behavior. |
| P2 | Homepage catalog and gallery media can start nonessential image requests early. The dynamic shell and post-hydration catalog also delay useful content. | Keep the hero and first cards responsive, defer other media, then serve correctly sized image sources. Audit branding/content fetches before introducing public caching and invalidation; do not cache account, checkout or staff data. Test visual stability and ensure admin preview/settings keep updating. |
| P2 | DB readiness and public process liveness are not cleanly separated. | Audit external health consumers before adding a bounded readiness probe or changing statuses. Return only safe public information; preserve the existing contract until monitors migrate. |

## Delivery sequence

1. **Local first pass:** scoped reliability, crawl hygiene, accessible controls and below-fold media. Run focused tests and an independent code review; fix any regressions it finds.
2. **Product indexability and catalog efficiency:** implement and test the small product/detail and paginated browse contracts before migrating pages. Use stubbed or approved disposable data. Keep the old route during consumer migration.
3. **Conversion and mobile QA:** review home → browse → product/variant → cart → checkout entry. Use a controlled fixture and stop before sending payments, real emails, orders, or stock mutations. Test loading, no-results, outage and recovery.
4. **Measure then deploy separately:** cold-run the same home, browse and sample product pages several times with consistent mobile settings and a production-like build. Record median LCP/CLS and diagnostics, request/payload sizes and API latency; get actual INP and other p75 field data from CrUX/Search Console when available. Target Google’s good thresholds (LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1). Record test conditions; lab and field scores are not interchangeable. No ranking, conversion or speed gain is claimed until measured.

## References

- [Commerce flows and API contracts](commerce.md#storefront-and-checkout)
- [Local verification and safe fixtures](development.md#verification)
- [Google ecommerce SEO](https://developers.google.com/search/docs/specialty/ecommerce)
- [Google Core Web Vitals](https://developers.google.com/search/docs/appearance/core-web-vitals)
- [Google product variant structured data](https://developers.google.com/search/docs/appearance/structured-data/product-variants)
