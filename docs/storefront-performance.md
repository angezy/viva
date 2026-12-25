# Weluxo storefront performance audit

The audit ran December 16–17, 2026. Production measurements used read-only Chrome and Lighthouse navigations. The implementation was built and exercised separately against local fixtures. Production infrastructure, published content, catalog data and provider settings were left alone.

See the [December 25 runtime follow-up](#december-25-runtime-follow-up) for the subsequent implementation and matched local measurements.

## Architecture and findings

Weluxo uses the Next.js 16 App Router, React 19 and MUI with Emotion. Next applies a per-request CSP nonce and renders the storefront shell around route content. Browser APIs are same-origin. Express is the commerce and catalog authority and reads SQL Server for price, availability, inventory and session state. CJ import mappings retain supplier JSON and current product links. Covers, product galleries and variants mix supplier URLs with legacy upload paths. The public edge identified itself as Cloudflare. The active Nginx configuration, origin timings and volume mounts were unavailable. See [routing and ownership](architecture.md#request-routing).

| Finding | Evidence and implementation |
| --- | --- |
| Late visual change drove Speed Index | In the first live homepage filmstrip, the hero was visible at 31.2 s. At 35.7 s the welcome offer and dark backdrop changed most of the viewport. Two runs that captured this late change scored 37.8 and 43.1 s on Speed Index. The run that ended around 14.8 s after the main image arrived scored 15.1 s. The old [welcome offer](../fend/src/app/components/WelcomeOfferPopup.js) used a 30 s timer, then waited for a separate session request and ran an 850 ms entrance animation. The offer now starts after its session eligibility check and uses a 160 ms entrance, preserving the guest-only, first-visit behavior and coupon action. The original PSI report and trace were unavailable, so its 28.1 s value has no attributable filmstrip here. |
| Hero discovery followed hydration | The LCP selector was `img.MuiCardMedia-root` and the old alt was “Smart water bottle on a desk.” All three live traces used the same 800-pixel CJ JPEG, with no initial document discovery or high-priority hint. The read-only initial production HTML had neither this image nor the reported Base64 string. The [checked-in home document](../fend/data/home.json) contained the reported 327,486-character Base64 PNG. The [home server route](../fend/src/app/page.js) now fetches published content and starts catalog and journal reads concurrently. The [hero](../fend/src/app/components/section.js) renders an eager high-priority picture in initial HTML. Known legacy PNG and production JPEG artwork have same-origin derivatives. The 640px AVIF of the production image is 9,994 B versus its 86,568 B original. The current JPEG shows a person in an eye mask, and the known image now uses an alt that describes it. |
| Offscreen images competed for bandwidth | A CJ hair-tool cover from `oss-cf.cjdropshipping.com` transferred about 1.15 MB in each live home run. Other supplier and stock photos added hundreds of KB. Below-fold home and journal images use native lazy loading and async decoding. Action videos retain controls and use `preload=none`. The [catalog image worker](../bend/utils/catalogImages.js) creates responsive alternatives and [product media](../fend/src/app/components/ResponsiveImage.js) chooses them in the browser. |
| The browser duplicated storefront initialization | All three home traces showed at least two `/api/session` and two `/api/site-chrome` calls. Two runs showed a third session request when the offer opened. Header, chat, sign-in and the offer now share a pending browser session request. Header and footer share the pending chrome read, and shop and header share category reads. The [cart](../fend/src/app/cart/page.js) starts session and cart reads together and replaces its full catalog download with four compact cards. The [saved state endpoint](../bend/routes/homeroute.js) checks one user/product pair instead of hydrating the entire wishlist on a product page. The [product server route](../fend/src/app/product/%5Bslug%5D/page.js) prepares country labels for the shipping form server-side. |
| Catalog and fixed timing | SQL schema capabilities and public category labels use a 30-second process-local cache. Collection pages read a scoped projection and skip unrelated products, addresses and variant reads. Catalog prices, stock and transactional data remain request-owned. Scroll resets no longer run on timers after navigation. Customer sign-in navigates after success. The homepage does not mount the legacy Slick components. The shop trending row is already a CSS overflow row. |
| The trending row shifted the shop grid | The first fixture pass showed a 0.17 shift in the browse section when the trending row arrived after hydration. Live and fixture waterfalls also showed speculative product route requests. The [shop server route](../fend/src/app/shop/page.js) now loads the initial results, trending cards and editorial copy in parallel, and the interactive [shop view](../fend/src/app/shop/ShopView.js) starts with those results and URL filters. The initial results render without the route loading screen. Card links load product routes on navigation. The shop serves its existing published background as an eager responsive picture. Its 800px AVIF is 23,318 B. |
| Demo and placeholder inventory | Published home data still contains Nova bottle and preorder copy, Unsplash training and journal imagery, and generic warranty copy. The production hero differs from its editorial text. The dashboard owns publication, so this audit preserved those sections. Remaining placeholders include the CJ fallback for products with no supplier image, the cart fallback, and checkout’s missing-thumbnail URL. The [page editor](../fend/src/app/dashboard/pageEditor/page.js) can still embed a newly uploaded file as a data URL. The migration recognizes the known legacy homepage image. Other editor images need an editorial review and a normal media URL to gain separate browser caching. |

Lighthouse measures LCP from trace events and checks whether browsers can discover an image directly from the main document. [LCP request discovery](https://developer.chrome.com/docs/performance/insights/lcp-discovery) and [Lighthouse LCP](https://developer.chrome.com/docs/lighthouse/performance/lighthouse-largest-contentful-paint/).

## Release procedure

1. Install from the backend lockfile with Sharp optional platform packages enabled. Provision a persistent, backed-up directory for `CATALOG_IMAGE_STORAGE_DIR` outside ordinary uploads. Set the same directory for every backend that serves catalog assets and designate one writer with `CATALOG_IMAGE_WORKER_ENABLED=true`. Other instances can enqueue imports with the worker disabled. Large backfills use the same writer volume with the periodic worker paused.
2. On the approved staging target, run `node bend/scripts/backfillCatalogImages.js` for a read-only inventory. Run `node bend/scripts/backfillCatalogImages.js --apply` only after authorizing network and derivative writes for that environment. Restart the full backfill after a failure to retry unsuccessful sources, or use `--after=<CJ-PID>` to continue after a completed batch. The script reads live CJ mappings for its configured SQL target and writes only to the media volume. It does not require a schema migration. Originals and product URLs are retained. Copy the whole volume together so source manifests, originals and variants remain consistent.
3. Backfill existing supplier media before rollout when possible so first visits use responsive files. Deploy the backend, then the storefront. Stage several real imports and confirm price, variant, stock, same-origin image fallback and every media type. Review the [Nginx proposal](performance-nginx-review.md) separately. After release in an authorized window, rerun the same Lighthouse pages against the released version and compare field data when it becomes available.

The media processor accepts HTTPS from the two observed CJ image hosts without redirects. It also supports legacy CJ upload filenames. It limits each source to 12 MiB, 10 seconds for download and 24 million input pixels. Output widths are 160, 320, 480, 640, 800, 1200 and 1600 where the oriented source allows, plus the native width if it lies between breakpoints. Aspect ratio is preserved. Original source bytes are kept in private content-addressed storage. Generated AVIF and WebP files use immutable caching. Cards keep native lazy loading and use the largest WebP as the fallback for their responsive sources.

When an approved original has no derivatives, the catalog supplies a stable same-origin `/uploads/catalog-images/source/` URL. Its identifier comes from the catalog image source, and the source reference stays on the shared media volume. The image request validates and serves the original, caches it for an hour, and queues it for optimization by the existing worker. Product HTML and structured data can use the public image URL while processing is pending. Animated images remain available through the original URL. Sources of identical content share encodes. Completed source manifests let repeat imports and the backfill skip past successful sources, and persisted jobs retry conversion failures during normal worker operation.

An isolated conversion of the public CJ cover identified in the live trace generated twelve files from the 1,153,321 B original. The 480px AVIF was 19,192 B, and a second lookup reused the completed manifest. The backend lock refresh added Sharp and resolved the existing body-parser override to 1.20.9 with its corresponding qs version. The regenerated lock passed `npm ci --dry-run`.

## Measurement setup

- Live baseline is the existing public site through Cloudflare. Chrome Lighthouse 13.8.0 ran its default mobile navigation profile in fresh Chrome sessions. The local `weluxo-performance-audit` temporary directory contains JSON reports, Chrome traces, DevTools network logs, Lighthouse filmstrips and browser screenshots. Report prefixes are `production-` for the live baseline, `fixture-before-` for the committed fixture, `fixture-after-` for the early optimized fixture and `resumed-` for the latest build.
- Local before/after uses production builds of the committed baseline and the working tree, identical generated catalog data and fixture media, consistent Lighthouse mobile settings, and no SQL or external checkout calls. The baseline uses its checked-in Base64 image. This comparison characterizes the application changes under a controlled workload. It cannot establish production gains or field Core Web Vitals.
- Local CPU conditions varied across measurement batches. The first optimized homepage batch reported Lighthouse benchmark indices of 2,372–2,807. The later overlapping batch reported 930–1,288 and substantially higher TBT while LCP stayed close to 1.4 s. The route results retain their observed scores and record the batch when relevant.

In an isolated browser session, run Lighthouse against the chosen URLs and retain each run. Use three fresh mobile runs for a route median and `--preset=desktop` for a desktop observation.

```powershell
npx lighthouse https://weluxo.com/ --only-categories=performance,accessibility,best-practices,seo --output=json --output-path=report.json --save-assets
```

### Mobile homepage medians

Each column uses three runs. The first optimized fixture batch is shown here alongside the committed fixture and the production baseline.

| Metric | Live baseline | Fixture before | First optimized fixture | December 17 fixture | Target |
| --- | ---: | ---: | ---: | ---: | ---: |
| Performance | 64 | 61 | 99 | 70 | ≥ 90 |
| FCP | 2.16 s | 0.91 s | 0.92 s | 1.36 s | ≤ 1.50 s |
| LCP | 7.17 s | 5.79 s | 1.36 s | 1.47 s | ≤ 2.50 s |
| Speed Index | 37.80 s | 27.08 s | 1.96 s | 3.74 s | ≤ 3.40 s |
| TBT | 56 ms | 348 ms | 106 ms | 2,265 ms | ≤ 150 ms |
| CLS | 0.00 | 0.00 | 0.00 | 0.00 | ≤ 0.05 |
| Accessibility / Best Practices / SEO | 96 / 96 / 100 | 96 / 96 / 100 | 96 / 96 / 100 | 96 / 96 / 100 | 96 / 96 / 100 |
| Transferred payload | 2,593 KiB | 1,246 KiB | 501 KiB | 502 KiB | — |

The December 17 fixture batch returned CPU benchmark indices of 520–630. It used a 20-second load wait ceiling and the default mobile throttling profile. Its median Performance, TBT and Speed Index fell outside target. A reliable production claim requires a measurement on the deployed version and a consistent lab environment.

The single desktop fixture observations were 87 for the committed baseline, 99 for an earlier optimized build, and 82 on the December 17 build. That desktop run had 0.40 s LCP, 1.7 s Speed Index, 350 ms TBT and 0.036 CLS. Accessibility, Best Practices and SEO each held at 96, 96 and 100, respectively.

On the fixture homepage, script transfer was 303 KiB before and 304 KiB after. The change primarily removed the post-hydration content and image waterfall, large media transfers and late presentation work. Median main-thread work was 3.06 s before and 2.77 s after. In the first paired waterfall, browser session requests fell from three to one and site chrome reads fell from two to one. The live home's content and eight-card catalog GETs took approximately 0.3–1.1 s once requested. The live hero request started 5.23–13.95 s into the three traces. Its single transfer was about 75 KiB, so download size alone does not explain the LCP.

The existing Next.js package import optimizer already includes `@mui/material` and `@mui/icons-material`. The implementation keeps those defaults. Lighthouse recorded no reduction in the first homepage batch's total script transfer. The work instead moved CMS reads and image discovery before hydration, removed speculative product route requests, and moved preparation of shipping country options to the server. Main-thread blocking remains sensitive to available CPU and needs staging verification.

### Current live route baselines

These medians use three mobile runs per route. Values for checkout and sign-in are audits of public entry pages with an anonymous browser.

| Page | Performance | FCP | LCP | Speed Index | TBT | CLS | Accessibility / Best Practices / SEO |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Shop | 71 | 1.49 s | 4.74 s | 36.36 s | 137 ms | 0 | 96 / 96 / 100 |
| Collection | 46 | 7.83 s | 11.57 s | 39.91 s | 390 ms | 0 | 96 / 96 / 100 |
| Product | 55 | 5.53 s | 6.23 s | 39.26 s | 282 ms | 0 | 96 / 96 / 100 |
| Search | 68 | 1.44 s | 4.31 s | 34.21 s | 306 ms | 0 | 96 / 96 / 100 |
| Cart | 42 | 8.02 s | 13.79 s | 42.92 s | 520 ms | 0 | 96 / 96 / 100 |
| Checkout | 63 | 2.06 s | 3.82 s | 40.19 s | 618 ms | 0 | 96 / 96 / 54 |
| Sign-in | 61 | 1.85 s | 3.35 s | 44.86 s | 279 ms | 0 | 96 / 96 / 63 |

The live checkout and sign-in reports flagged crawlability. Checkout has [noindex metadata](../fend/src/app/checkout/layout.js), and the [robots rules](../fend/src/app/robots.js) disallow sign-in. The findings above focus on the indexable storefront pages for the SEO 100 target.

### Local route comparisons

The committed fixture and latest build each used three mobile runs per row. CPU availability differed between these batches, particularly for script execution and TBT.

| Page | Performance before → latest | LCP before → latest | Speed Index before → latest | TBT before → latest | CLS before → latest |
| --- | ---: | ---: | ---: | ---: | ---: |
| Shop | 48 → 70 | 3.96 → 1.49 s | 32.63 → 3.53 s | 1,295 → 2,343 ms | 0.18 → 0 |
| Product | 64 → 69 | 2.57 → 1.40 s | 34.48 → 3.42 s | 1,132 → 2,260 ms | 0 → 0 |

The latest shop and product medians both scored 96 for Accessibility, 96 for Best Practices and 100 for SEO.

The remaining routes each used three mobile runs on the local production build. The live baselines above used different catalog, checkout and network conditions. The cart figures below use the three `cart-headings-` retests after fixing its heading order. The first cart batch scored 95 for Accessibility, and the corrected build scored 96 with the heading audit passing in all three retests.

| Page | Performance | FCP | LCP | Speed Index | TBT | CLS | Accessibility / Best Practices / SEO |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Search | 70 | 1.19 s | 2.42 s | 3.23 s | 2,245 ms | 0 | 96 / 96 / 100 |
| Collection | 71 | 1.05 s | 4.01 s | 3.33 s | 2,253 ms | 0 | 96 / 96 / 100 |
| Cart | 70 | 0.92 s | 4.16 s | 1.66 s | 647 ms | 0 | 96 / 96 / 100 |
| Checkout | 70 | 0.86 s | 4.17 s | 1.82 s | 602 ms | 0 | 96 / 96 / 58 |
| Sign-in | 71 | 0.91 s | 4.14 s | 2.09 s | 577 ms | 0 | 96 / 96 / 63 |

### Functional verification

The production Next build, lint and TypeScript checks passed. The backend test suite passed 109 tests with six SQL integration tests skipped, and all 26 frontend tests passed. The backend lockfile passed an isolated npm CI dry run.

Chrome exercised homepage, shop filters, collection, product, cart, checkout entry and sign-in with fixture data. Chrome also confirmed add to cart, both controlled sign-in outcomes, and rendering of the home hero and filtered shop results with JavaScript disabled. A direct HTTP request confirmed a 404 for the typed fixture product miss. Homepage screenshots at 390 and 1,440 pixels had normalized mean absolute pixel differences of 0.32% and 0.12%, respectively. The retail catalog backfill, real supplier imports through the dashboard, production checkout payments and production post-release measurements remain pending.

### Change locations

- Homepage and shell changes live in `fend/src/app/page.js`, `components/section.js`, `HomeProductGrid.js`, `blog.js`, `WelcomeOfferPopup.js`, `ScrollToTop.js`, `Header.js`, and `HelpChatWidget.js`. The responsive hero manifests are `lib/homeHeroAsset.json` and `lib/shopHeroAsset.json`, with assets under `fend/public/images/` and the homepage editorial update in `fend/data/home.json`.
- Browser media and data changes live in `components/ResponsiveImage.js`, `ProductPhoto.js`, `ProductCard.js`, `lib/apiClient.js`, `siteChrome.js`, `shopCatalog.mjs`, `backendProxy.js`, and `fend/next.config.mjs`. Route changes cover shop, category page and grid, product page, detail client and gallery, cart, and customer sign-in.
- Backend changes live in `bend/routes/homeroute.js`, `bend/server.js`, `bend/utils/catalogImages.js`, `storefrontCatalog.js`, `bend/scripts/backfillCatalogImages.js`, and `bend/test/catalogImages.test.js`. Dependency, environment and storage changes are in `bend/package.json`, `bend/package-lock.json`, `bend/.env.example`, and `.gitignore`.
- The shop editor now imports the interactive preview from `fend/src/app/shop/ShopView.js`. Public server-rendered data loads start in `shop/page.js` and `lib/storefrontContentServer.js`.

## December 25 runtime follow-up

The committed storefront was remeasured with the same local catalog fixture before making further changes. The previous audit showed that image delivery and content discovery had improved while TBT varied substantially between runs.

- The [theme provider](../fend/src/app/components/SiteThemeProvider.js) previously created a new settings object immediately after every initial mount, invalidating the theme context throughout the entire MUI tree. It now retains the initial settings, skips equivalent published snapshots, and avoids redundant body custom-property and font-style writes. The new baseline home waterfalls each contained two chat configuration reads.
- [Product cards](../fend/src/app/components/ProductCard.js) and [photos](../fend/src/app/components/ProductPhoto.js) now use native elements with CSS Modules, including the established layout, button states, image fallbacks and focus styles. The [theme](../fend/src/app/theme.js) prepares the two contrast-aware action foreground colors for all cards. Collection cards also advertise their wider desktop image sizes.
- The [cart server page](../fend/src/app/cart/page.js) and product page share [server-prepared country options](../fend/src/app/lib/shippingCountriesServer.js). The [interactive cart](../fend/src/app/cart/CartPageClient.js) keeps its existing session, coupon, freight and mutation behavior.
- The [chat widget](../fend/src/app/components/HelpChatWidget.js) retains the launcher, conversation state and reply polling. It loads the [message panel](../fend/src/app/components/HelpChatPanel.js) when opened, with scrolling performed after the panel mounts.
- The mobile visual check found that the welcome offer's heading layer intercepted clicks on its close button. The [offer](../fend/src/app/components/WelcomeOfferPopup.js) now places that control above the heading layer.
- Two collection retests flagged a skipped heading level from the collection title to its product section. The [collection grid](../fend/src/app/category/%5BcategoryId%5D/CategoryProductGrid.js) uses a semantic second-level heading and retains the existing typography.

Browser verification used the local catalog and cart fixture. Product-card dimensions were identical at viewport widths of 390 and 1,440 pixels. The normalized mean absolute pixel differences between the representative card screenshots were 0.090% and 0.019%. Keyboard activation of Add to cart, product and collection navigation, cart country selection, chat reopening with visitor information retained, the dedicated chat route, live theme updates and mobile offer dismissal passed. The closed-chat homepage made one configuration request, and opening the panel requested one additional script. The production build, lint, TypeScript check and all 26 frontend tests passed during this follow-up.

### Follow-up measurements

The December 25 comparisons use three mobile Lighthouse runs on commit `f260b84` and three on the revised storefront for each route. Both builds used the same local fixture, mobile simulation and 20-second load ceiling. Reports and traces use the `dec25-before-` and `dec25-after-` prefixes.

| Page | Performance before → after | FCP before → after | LCP before → after | Speed Index before → after | TBT before → after |
| --- | ---: | ---: | ---: | ---: | ---: |
| Home | 77 → 95 | 1.07 → 0.92 s | 1.31 → 1.37 s | 3.03 → 1.88 s | 1,078 → 240 ms |
| Shop | 74 → 97 | 0.96 → 0.91 s | 1.48 → 2.39 s | 2.93 → 1.54 s | 1,421 → 97 ms |
| Collection | 77 → 89 | 0.93 → 0.92 s | 3.80 → 3.73 s | 2.12 → 1.73 s | 452 → 99 ms |
| Cart | 66 → 78 | 0.93 → 0.92 s | 4.40 → 3.81 s | 1.93 → 1.60 s | 824 → 426 ms |

All mobile runs held CLS at zero. Median transferred script size changed from 306 to 307 KiB on home, 297 to 296 KiB on shop, 292 to 291 KiB on collection, and 315 to 300 KiB on cart. Every baseline run made two chat configuration requests and every revised run made one. Desktop homepage Performance scored 100 in both single observations, with LCP near 0.34 s and TBT near zero.

CPU benchmark medians were 1,796, 919, 1,792 and 1,603 for the baseline routes in the table. They were 2,804, 2,856, 2,777 and 1,939 in the revised batch. The measured scores therefore reflect both the implementation and more available CPU. For example, the baseline and revised home runs with benchmark indices near 2,800 had nearly identical TBT of 239 and 240 ms. Shop LCP took longer in the revised mobile batch and remained within the 2.5 s target. The collection trace selected its initial heading as LCP with approximately 527 ms of actual render delay in the first revised trace, while Lighthouse simulated 3.75 s LCP. Home and cart still exceeded the 150 ms median TBT target, and collection and cart exceeded the 2.5 s median LCP target.

Accessibility, Best Practices and SEO scored 96, 96 and 100 respectively on home, shop and cart. Two collection runs scored 95 for Accessibility because of the heading hierarchy. After the semantic heading repair, all three targeted mobile accessibility retests scored 96 and passed the heading-order audit. The performance figures in the table precede this markup-only correction. Reports use the `dec25-collection-headings-` prefix. The measurements cover the captured frontend builds and fixture, with unrelated worktree changes appearing during the follow-up. Production deployment and measurements remain pending.
