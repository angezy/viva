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

**Card prices:** The shop and homepage format finite, nonnegative numeric strings and numbers in the catalog currency. Missing or invalid amounts show “Price unavailable.” Checkout uses server-derived prices.

## Delivery sequence

1. **Local first pass:** scoped reliability, crawl hygiene, accessible controls and below-fold media. Run focused tests and an independent code review; fix any regressions it finds.
2. **Product indexability and catalog efficiency:** implement and test the small product/detail and paginated browse contracts before migrating pages. Use stubbed or approved disposable data. Keep the old route during consumer migration.
3. **Conversion and mobile QA:** review home → browse → product/variant → cart → checkout entry. Use a controlled fixture and stop before sending payments, real emails, orders, or stock mutations. Test loading, no-results, outage and recovery.
4. **Measure then deploy separately:** cold-run the same home, browse and sample product pages several times with consistent mobile settings and a production-like build. Record median LCP/CLS and diagnostics, request/payload sizes and API latency; get actual INP and other p75 field data from CrUX/Search Console when available. Target Google’s good thresholds (LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1). Record test conditions; lab and field scores are not interchangeable. No ranking, conversion or speed gain is claimed until measured.

## Phase 2 execution plan

1. Define a compatible `GET /api/shop/product/:slug` lookup. Return one public product, a typed 404 only when absence is established, or an upstream error. Keep the existing full-catalog endpoint intact. Resolve legacy slugs consistently without a schema migration.
2. Render the product and its SEO metadata from that lookup in Next.js. Keep gallery, variants, freight, and cart interactions in the client component. Avoid fetching the whole catalog for detail or recommendations.
3. Exercise the route on an isolated fixture: successful product and initial HTML, missing product, upstream outage, and legacy backend without the new route. Compare actual HTTP status and browser output so streaming cannot conceal a soft 404. Check that the browser does not download the catalog.
4. Review the result for compatibility and document rollout order. Deploy the new API before the frontend in a future authorized release. Live database and field-speed measurement are separate checks.

### Phase 2 verification

- Frontend lint and 36 focused offline tests passed. Isolated Next responses were 200 for a product, 404 for a confirmed miss and 500 for both an upstream outage and an unrecognized upstream 404. Tested with ordinary and non-streaming crawler requests.
- A 390 px Chrome fixture showed the product and a related card, a specific not-found page, and the retry state for both outage cases. No horizontal overflow or full-catalog request after hydration. Initial HTML contained the heading, title, canonical, and Product structured data.
- Removing the generic root loading fallback prevents Next from sending an early 200 for missing or unavailable product pages. Existing route-specific loading fallbacks remain.
- Live SQL parity and catalog size, staged rollout, and production speed metrics are not yet verified.

### Catalog pagination

- Shop and home use the [compact catalog endpoint](commerce.md#storefront-and-checkout). The shop requests up to 12 cards at a time and links to previous and next pages with their search, category and sort. The trending row and homepage each request up to eight cards. Existing category landing pages, cart suggestions, sitemap and chat still use the legacy catalog.
- The query pages on the existing indexed product ID. Name substring search and normalized category filtering still evaluate matching rows in SQL Server. The browse response includes at most one cover and a short description per card.
- Frontend lint and 30 focused offline tests passed. Chrome at 390 px verified price states, product links, previous and next pages without repeated IDs, filters, sort, browser Back, empty results and retry after a 503. Shop and home made no legacy catalog request in the fixture. The homepage displayed eight cards.
- On a 40-product disposable HTTP fixture, the full response was 88,195 bytes and a 12-card page was 2,135 bytes. Median local response times were 3.01 ms and 2.25 ms across six warm requests each. The fixture used synthetic detail and in-memory rows. SQL Server plans, query duration and production payloads remain unmeasured.

## First-pass verification

- Frontend lint passed with no errors; 21 focused regression and backend safeguard tests passed.
- Isolated Chrome at 390 px: mock catalog 503 showed the retry message, retry after a mock 200 displayed the fixture product, and both views stayed within the viewport. No live SQL, order, or payment was used.
- Production-like page timings, Search Console indexing, and a full cross-viewport and checkout pass remain unmeasured.

## References

- [Commerce flows and API contracts](commerce.md#storefront-and-checkout)
- [Local verification and safe fixtures](development.md#verification)
- [Google ecommerce SEO](https://developers.google.com/search/docs/specialty/ecommerce)
- [Google Core Web Vitals](https://developers.google.com/search/docs/appearance/core-web-vitals)
- [Google product variant structured data](https://developers.google.com/search/docs/appearance/structured-data/product-variants)
