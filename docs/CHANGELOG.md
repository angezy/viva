# Development change history

Record a single dated entry for each completed, meaningful behavior, architecture, or workflow change. Include compatibility or migration implications when applicable and link to the relevant knowledge. Use Git for file-level detail.

## 2026-12-14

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
