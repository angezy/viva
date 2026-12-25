const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");

test("HTTP request code contains no active DDL", () => {
  const files = [
    "bend/routes/homeroute.js",
    "bend/routes/supportRoute.js",
    "bend/routes/chatRoute.js",
    "bend/routes/dashboardRoute.js",
    "bend/utils/coupons.js",
    "bend/utils/storefrontCatalog.js",
  ];
  for (const file of files) {
    assert.doesNotMatch(read(file), /\b(?:CREATE|ALTER|DROP)\s+(?:TABLE|INDEX|SCHEMA)\b/i, file);
  }
});

test("commerce authority is durable and legacy checkout is disabled", () => {
  const home = read("bend/routes/homeroute.js");
  assert.doesNotMatch(home, /session(?:Carts|Payments|Orders|CartCoupons|SavedCartItems)/);
  assert.match(home, /loadDurableCheckout/);
  assert.match(home, /payment_status\]\s*=\s*N'Paid'/);
  assert.match(home, /Legacy checkout is disabled/);
});

test("payment and order creation require a customer session while carts support guests", () => {
  const home = read("bend/routes/homeroute.js");
  assert.match(home, /const requireAuth = requireSession\("customer", "user"\)/);
  for (const endpoint of ["/api/payment/create", "/api/payment/confirm", "/api/orders/create"]) {
    assert.ok(home.includes(`router.post("${endpoint}", requireAuth,`), endpoint);
  }
  assert.match(home, /router\.get\("\/api\/cart", requireCartIdentity,/);
});

test("paid recovery shares order claims and repeated confirmations preserve checkout state", () => {
  const home = read("bend/routes/homeroute.js");
  const webhook = read("bend/routes/stripeWebhookRoute.js");
  const server = read("bend/server.js");
  assert.match(home, /CASE WHEN \[payment_status\] = N'Paid' THEN \[checkout_status\] ELSE N'Paid' END/);
  assert.match(webhook, /CASE WHEN \[payment_status\] = N'Paid' OR \[order_id\] IS NOT NULL THEN \[checkout_status\] ELSE N'Paid' END/);
  assert.match(home, /claimDurableCheckoutForOrder\(checkoutPool, durable.id\)/);
  const recovery = home.split("async function recoverPaidCheckoutOrders(pool)")[1].split("router.post(")[0];
  assert.match(recovery, /\[payment_status\] = N'Paid' AND \[checkout_status\] = N'Paid'/);
  assert.match(recovery, /createPaidCheckoutOrder\(String\(checkout.user_key\), String\(checkout.provider_session_id\)\)/);
  assert.match(server, /PAID_CHECKOUT_RECOVERY_ENABLED === "true"/);
});

test("cart addition resolves an active catalog variant within the requested product", () => {
  const addToCart = read("bend/routes/homeroute.js")
    .split('router.post(["/api/cart", "/api/cart/items"], requireCartIdentity,')[1]
    .split("router.put(")[0];
  assert.match(addToCart, /p\.\[Id\] = @CanonicalProductId\s+AND v\.\[Status\] = N'Active'/);
  assert.match(addToCart, /@VariantId IS NOT NULL AND v\.\[Id\] = @VariantId/);
  assert.match(addToCart, /@VariantId IS NULL AND v\.\[SKU\] = @SKU/);
  assert.match(addToCart, /sku: String\(variant\.SKU\)/);
  assert.match(addToCart, /if \(requestedVariantId && !variant\)\s*\{\s*return res\.status\(409\)/);
});

test("CJ imports resolve inventory without matching independent product identities", () => {
  const home = read("bend/routes/homeroute.js");
  const resolver = home.split("async function findCanonicalProductForLegacy(")[1].split("async function")[0];
  assert.match(resolver, /m\.\[LegacyProductId\] = @LegacyProductId OR \(m\.\[ProductId\] IS NULL AND p\.\[Slug\] = @Slug\)/);
  assert.doesNotMatch(resolver, /p\.\[LegacyProductId\]|\[SKU\] = @SKU/);
  const variantWriter = home.split("async function persistSelectedCjVariants(")[1].split("async function")[0];
  assert.match(variantWriter, /await findCanonicalProductForLegacy\(/);
});

test("ownership predicates bind customer identity on IDOR-sensitive resources", () => {
  const home = read("bend/routes/homeroute.js");
  const support = read("bend/routes/supportRoute.js");
  for (const pattern of [
    /CustomerAccountAddresses[\s\S]{0,500}UserID\s*=\s*@UserId/,
    /StorefrontOrders[\s\S]{0,300}UserId\s*=\s*@UserId/,
    /SavedProducts_tbl[\s\S]{0,300}UserId\s*=\s*@UserId/,
    /SecureCheckoutSessions[\s\S]{0,500}user_key\]\s*=\s*@UserKey/,
  ]) assert.match(home, pattern);
  assert.match(support, /tickets[\s\S]{0,300}(?:user_id\s*=\s*@UserId|customer_email\s*=\s*@Email)/);
  assert.match(support, /UploadObjects[\s\S]{0,500}ticket_id\]\s*=\s*@TicketId/);
});

test("CSP protects executable script without unsafe-inline", () => {
  const proxy = read("fend/src/proxy.js");
  const scriptDirective = proxy.match(/`script-src[^`]+`/)?.[0] || "";
  assert.match(scriptDirective, /nonce-/);
  assert.match(scriptDirective, /strict-dynamic/);
  assert.doesNotMatch(scriptDirective, /unsafe-inline/);
  assert.match(proxy, /Content-Security-Policy-Report-Only/);
});

test("CSP permits the approved embedding origins", () => {
  const proxy = read("fend/src/proxy.js");
  assert.match(proxy, /frame-ancestors/);
  assert.match(proxy, /https:\/\/nickwebproject\.com/);
  assert.match(proxy, /https:\/\/www\.nickwebproject\.com/);
  assert.doesNotMatch(proxy, /frame-ancestors 'none'/);
  assert.doesNotMatch(read("fend/next.config.mjs"), /X-Frame-Options/);
});

test("application role explicitly denies DDL", () => {
  const role = read("database/production_app_role.sql");
  for (const permission of ["ALTER", "CONTROL", "CREATE TABLE", "VIEW DEFINITION"]) {
    assert.match(role, new RegExp(`DENY\\s+${permission.replace(" ", "\\s+")}`, "i"));
  }
});

test("legacy public uploads are database-whitelisted instead of anonymously static", () => {
  const server = read("bend/server.js");
  assert.match(server, /function referencedPublicUpload/);
  assert.match(server, /app\.use\("\/uploads", referencedPublicUpload/);
  assert.match(server, /StorefrontProductImages/);
});
