# Viva project knowledge index

Viva, branded Weluxo in store content, is a Next.js storefront and staff dashboard backed by a single Express API and SQL Server. Use the closest task row, then verify the linked source. Check [frontend instructions](../../fend/AGENTS.md) for changes under `fend/`.

| Task | Read first | Start in source | Validation |
| --- | --- | --- | --- |
| Storefront UI, shared layout, page editor | [Frontend and content](../architecture.md#frontend-and-content) | [App Router](../../fend/src/app), [content routes](../../bend/routes/contentRoute.js) | [Frontend checks](../development.md#verification) |
| REST, GraphQL, or proxy | [Request routing](../architecture.md#request-routing) | [Express mounts](../../bend/server.js), [Next proxy](../../fend/src/app/lib/backendProxy.js), [GraphQL schema](../../bend/graphqlSchema.js) | Affected handler or consumer checks |
| Sign-in, account access, or staff permissions | [Identity and access](../architecture.md#identity-and-access) | [Sessions](../../bend/utils/sessionSecurity.js), [RBAC](../../bend/utils/rbac.js) | [RBAC tests](../../bend/test/rbac.test.js) |
| Catalog, cart, coupon, payment, or order | [Commerce](../commerce.md#storefront-and-checkout) | [Storefront handlers](../../bend/routes/homeroute.js), [Stripe webhook](../../bend/routes/stripeWebhookRoute.js) | [Static safeguards](../../bend/test/security-static.test.js) and focused checkout checks |
| Supplier, freight, tracking, or email automation | [Integrations](../commerce.md#fulfillment-and-email) | [CJ shipping](../../bend/utils/cjShipping.js), [HyperSKU](../../bend/utils/hyperSku.js), [Email worker](../../bend/utils/customerEmailAutomation.js) | [Backend tests](../../bend/test) |
| Dashboard analytics, reviews, support, or chat | [Staff and support](../architecture.md#staff-and-support) | [Dashboard screens](../../fend/src/app/dashboard), [Express routers](../../bend/routes) | Scoped frontend and API checks |
| Schema, persistence, install, or data migration | [Persistence](../persistence.md) | [Migration SQL](../../database/migrations), [Bootstrap runner](../../scripts/bootstrap_store.js) | [DB prerequisites](../development.md#verification) |
| Config, startup, deployment, or failing checks | [Development and operations](../development.md) | [Root scripts](../../package.json), [Server startup](../../bend/server.js), [Next config](../../fend/next.config.mjs) | [Verification matrix](../development.md#verification) |

Preserve backend authorization and ownership checks, server-verified commerce state, and migration-managed schema. Treat generated maps as historical references and confirm current relationships in source. Production schema, hosting, storage mounts, and external provider behavior require separate verification. See [change history](../CHANGELOG.md) when investigating drift.
