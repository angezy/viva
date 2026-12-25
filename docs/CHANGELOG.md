# Development change history

Record a single dated entry for each completed, meaningful behavior, architecture, or workflow change. Include compatibility or migration implications when applicable and link to the relevant knowledge. Use Git for file-level detail.

## 2026-12-25

- [Launch readiness] Added opt-in paid checkout recovery, preserved active order claims across repeated confirmations, made the return retry safe, used verified order currency for purchase tracking, and qualified general shipping and return promises. See [commerce](commerce.md#storefront-and-checkout) and [launch follow-up](launch-readiness-plan.md#december-25-checkout-follow-up).

- [Storefront performance] Avoided redundant theme publishing at hydration, moved shared card and photo presentation to native controls and CSS, prepared cart shipping country labels server-side, and loaded the chat panel when opened. [Follow-up performance audit](storefront-performance.md#december-25-runtime-follow-up).

## 2026-12-18

- [Storefront] Return `200` with an empty user for signed-out storefront session checks. See [identity and access](architecture.md#identity-and-access).

- [Storefront] Product photos with pending or missing responsive variants can use their original image through a same-origin URL. See [catalog image delivery](storefront-performance.md#release-procedure).

## 2026-12-17

- [Development] Scoped the backend dev watcher to Express source so catalog image queue writes and frontend builds no longer restart it. See [development commands](development.md#packages-and-commands).

- [Launch planning] Audited the local storefront and staff entry and documented customer trust gaps, owner workflows, and release and acquisition gates in the [Weluxo launch plan](launch-readiness-plan.md).

- [Storefront] Hide CJ SKUs from customer catalog, cart, and order responses. Cart additions use the selected catalog variant ID, and the server retains the supplier SKU for fulfillment. See [storefront and checkout](commerce.md#storefront-and-checkout).

- [Checkout] Require customer sign-in to check out, start or confirm payment, and create an order. Guest carts merge into the customer cart at sign-in, and an expired sign-in during Stripe payment can resume the original checkout return. See [storefront and checkout](commerce.md#storefront-and-checkout).

- [Storefront] Removed CJ branding from public catalog copy, product links, image sources, checkout and order tracking. Freight quotes use neutral service IDs and existing product links continue to resolve. Backfill existing supplier media before rollout. See [storefront and checkout](commerce.md#storefront-and-checkout).

- [Checkout] Retry transient CJ connection failures when checking live shipping rates. Return a temporary outage message for provider failures and include the failed API path and network code in backend logs. See [CJ Dropshipping](commerce.md#fulfillment-and-email).

- [Checkout] Restored live shipping lookup for products with legacy CJ import references and matched selected variants to their own CJ IDs. Unlinked items now produce a shipping error that directs shoppers to support. See [CJ Dropshipping](commerce.md#fulfillment-and-email).

- [Storefront] Reduced product detail latency by collapsing the legacy slug scan into one SQL query, overlapping detail reads and starting site settings alongside product details. The product request allows up to 12 seconds for slow upstream responses. See [storefront and checkout](commerce.md#storefront-and-checkout).

## 2026-12-16

- [API Products] Fixed Fetch Details for CJ SKUs that require an exact variant lookup or appear inside grouped search results. Search requires a matching SKU before preview or import. See [CJ Dropshipping](commerce.md#fulfillment-and-email).

- Audited the live storefront and moved published homepage content and hero image discovery to the server. Removed the fixed welcome-offer delay, added responsive CJ catalog image processing with a resumable backfill, trimmed collection and cart catalog reads, and shared duplicate storefront initialization requests. [Performance evidence and release procedure](storefront-performance.md).

- [Dashboard] Expanded notifications into a permission-scoped staff inbox with personal read state, incident triage, durable push retries, and business rules backed by Stripe, CJ, support, and recorded sales data. Apply migrations 025–027 before release. See [notification system and event coverage](notification-system.md).

- [Storefront] Product card overlays and actions now use the configured site colors. See [storefront and checkout](commerce.md#storefront-and-checkout).

- [Storefront] Made product cards full-photo with the name, price and action overlaid at the bottom. See [storefront and checkout](commerce.md#storefront-and-checkout).

- [Dashboard] Added a dedicated owner notification center with search, Inbox, Unread and Dismissed views, and restore actions. The bell previews recent alerts and push clicks open the relevant notification. See [staff and support](architecture.md#staff-and-support).

- [Storefront] Removed product-brand labels from product details, related and category cards, the cart, and saved products. See [storefront and checkout](commerce.md#storefront-and-checkout).

- [Storefront] Products with model and color variants show unique model buttons and color tiles. Each selection resolves to an existing catalog variant. See [storefront and checkout](commerce.md#storefront-and-checkout).

- [Storefront] Product pages show option names such as “AU Red” in the variant picker and provide tooltips for labels that may be truncated. See [storefront and checkout](commerce.md#storefront-and-checkout).

- [API Products] Fetch Details checks CJ's full product details for brand attributes and reads brand labels in specification tables and alternate descriptions. See [CJ Dropshipping](commerce.md#fulfillment-and-email).

- [API Products] Fetch Details returns `Generic` in the brand field when CJ supplies no brand or only a placeholder. See [CJ Dropshipping](commerce.md#fulfillment-and-email).

- [API Products] CJ lookup returns the reported product brand or an unavailable value. Imports use a generic catalog label when the brand is missing. See [CJ Dropshipping](commerce.md#fulfillment-and-email).

- [API Products] Fetch Details shows the product brand and supplier name from CJ and preserves variant names when combining product details with the variant list. See [CJ Dropshipping](commerce.md#fulfillment-and-email).

- [API Products] Fetch Details reads CJ warehouse inventory and looks up missing stock by product ID. The preview distinguishes unavailable inventory from zero, and reimports retain stored stock when CJ omits a count. See [CJ Dropshipping](commerce.md#fulfillment-and-email).

- [API Products] Fetch Details defaults selling prices to CJ RRP and keeps product and variant prices editable before import. See [CJ Dropshipping](commerce.md#fulfillment-and-email).

- [API Products] Reimporting a deleted CJ product can reuse its retained catalog and variant records. Imported product cards show the saved CJ RRP. Apply migration 024 to store the quote in dedicated columns. See [CJ Dropshipping](commerce.md#fulfillment-and-email).

- [API Products] Fetch Details checks CJ product details for a separate RRP when variant quotes repeat the supplier cost or omit RRP. Exact variant SKU lookups show that variant's RRP when available. See [CJ Dropshipping](commerce.md#fulfillment-and-email).

- [API Products] Fetch Details now fills the buy cost from CJ pricing, shows the source price and RRP, and handles product-SKU lookups that return variant quotes only. See [CJ Dropshipping](commerce.md#fulfillment-and-email).

- [API Products] Staff can edit names, selling prices, and buy costs on imported CJ variants. Checkout uses the selected variant's current price and reserves its inventory. The editor uses the existing catalog schema. See [CJ Dropshipping](commerce.md#fulfillment-and-email).

## 2026-12-14

- [Dashboard] Added an owner notification drawer with unread counts, event links, read and dismiss actions, and optional browser push. Apply migration 023 before deployment. See [dashboard notifications](architecture.md#staff-and-support) and [push setup](development.md#dashboard-browser-push).

- [Storefront] Shop and home now fetch compact catalog pages. The shop keeps search, category, sort and page links in the URL, and cards format numeric-string prices and show when pricing is unavailable. See [storefront and checkout](commerce.md#storefront-and-checkout).

- [Storefront] Restored all variant choices on product pages so shoppers can select a variant and see its price, stock, SKU, and photo. See [storefront and checkout](commerce.md#storefront-and-checkout).

- [Storefront] Server-rendered product pages now use a single-product API and emit canonical metadata and Product structured data. The header uses a small category-only API. See [storefront and checkout](commerce.md#storefront-and-checkout) for the required backend-first rollout.

- [Storefront] Distinguished shop outages from empty results, bounded catalog requests, improved menu and field accessibility, linked cart policies, deferred noncritical homepage media, and corrected sitemap/indexing behavior. See the [storefront improvement plan](storefront-improvement-plan.md).

- [CJ Dropshipping] Fixed imports that collided with another product's inventory mapping and made local import writes retryable as one transaction. See [catalog persistence](persistence.md#data-ownership).
- [Dashboard] Removed the storefront header overlay from the page editor, added a themed Header workspace with responsive and mobile previews, and limited saves to changed documents with retryable failures. See [frontend and content](architecture.md#frontend-and-content).
- [CJ Dropshipping] Fixed product previews and imports to prefer CJ's English title and use the lookup reference when the supplier only provides a Chinese title. See [fulfillment and email](commerce.md#fulfillment-and-email).

## 2026-12-13

- [Storefront] Kept the product gallery visible below the header while scrolling the desktop product summary, including on shorter windows at normal zoom. See the [product gallery](commerce.md#storefront-and-checkout).
- [Frontend] Removed the global button spinner and inline button spinners. Buttons with pending labels continue to show them during requests. See [frontend and content](architecture.md#frontend-and-content).
- [Storefront] Fixed product photo selection on products with variants, improved mobile and desktop fit, and added a keyboard-accessible image viewer and missing-photo states. See the [product gallery](commerce.md#storefront-and-checkout).
- [Storefront] Redesigned the add-to-cart confirmation across the homepage, shop, and product pages with storefront colors, a product thumbnail, and room for longer product names. See [storefront and checkout](commerce.md#storefront-and-checkout).
- [Identity] Fixed Google sign-in navigation, checkout return paths, error messages, and button branding. Migration 022 stores Google account links, and existing customers confirm their Viva password to connect Google. See [identity and access](architecture.md#identity-and-access).
- [Storefront] Centered shop product cards on mobile and kept the trending collection scrollable when cards overflow. See the [catalog layout](commerce.md#storefront-and-checkout).
- [Project knowledge] Established the [project index](ai/INDEX.md) and incremental repository guidance. Mapped the two applications, checkout and integrations, persistence, and verification. This documentation change requires no application migration.
