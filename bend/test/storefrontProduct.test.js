const test = require("node:test");
const assert = require("node:assert/strict");
const { legacyProductSlug, findLegacyProductId, createStorefrontProductHandler } = require("../utils/storefrontProduct");

test("matches legacy URL slug conversion and keeps ascending collision precedence", async () => {
  assert.equal(legacyProductSlug("  Café — USB & Lamp  "), "cafe-usb-lamp");
  const rows = [{ PID: 2, Name: "Café" }, { PID: 5, Name: "Cafe!" }];
  assert.equal(await findLegacyProductId("cafe", async () => rows), 2);
});

test("a branded product gets a neutral canonical URL and its old URL still resolves", async () => {
  const { storefrontProductSlug } = require("../utils/storefrontProduct");
  const rows = [{ PID: 6, Name: "Desk Lamp" }, { PID: 7, Name: "CJ Dropshipping Desk Lamp" }];
  assert.equal(storefrontProductSlug(rows[1].Name, 7), "item-7-desk-lamp");
  assert.equal(storefrontProductSlug("CJ Product CJABC123", 8), "item-8");
  assert.equal(await findLegacyProductId("desk-lamp", async () => rows), 6);
  assert.equal(await findLegacyProductId("item-7-desk-lamp", async () => rows), 7);
  assert.equal(await findLegacyProductId("cj-dropshipping-desk-lamp", async () => rows), 7);
});

test("finds products beyond the former first batch in one candidate read", async () => {
  const rows = Array.from({ length: 270 }, (_, i) => ({ PID: i + 1, Name: i === 256 ? "Target" : "Other" }));
  const reads = [];
  const found = await findLegacyProductId("target", async (limit) => {
    reads.push(limit);
    return rows.slice(0, limit);
  });
  assert.equal(found, 257);
  assert.deepEqual(reads, [4097]);
});

test("a fully searched catalog returns null, but hitting a scan limit never means missing", async () => {
  assert.equal(await findLegacyProductId("missing", async () => [{ PID: 1, Name: "Other" }]), null);
  const readCandidates = async (limit) => Array.from({ length: limit }, (_, index) => ({
    PID: index + 1,
    Name: index === 4095 ? "Last Candidate" : index === 4096 ? "Lookahead" : "Other",
  }));
  assert.equal(await findLegacyProductId("last-candidate", readCandidates), 4096);
  await assert.rejects(findLegacyProductId("lookahead", readCandidates), { code: "CATALOG_SLUG_SCAN_LIMIT" });
});

async function invoke(loadProduct, slug = "target") {
  const out = { statusCode: 200 };
  await createStorefrontProductHandler(loadProduct, () => {})({ params: { slug } }, {
    status(code) { out.statusCode = code; return this; },
    json(body) { out.body = body; return this; },
  });
  return out;
}

test("handler returns raw product, distinguishes confirmed 404, and returns 5xx on failures", async () => {
  const product = { id: 42, name: "Target", variants: [], images: [] };
  assert.deepEqual(await invoke(async (slug) => {
    assert.equal(slug, "target");
    return product;
  }), { statusCode: 200, body: product });
  assert.deepEqual(await invoke(async () => null), {
    statusCode: 404,
    body: { code: "PRODUCT_NOT_FOUND", error: "Product not found." },
  });
  const failed = await invoke(async () => { throw new Error("DB unavailable"); });
  assert.equal(failed.statusCode, 503);
  assert.equal(failed.body.code, undefined);
  let queried = false;
  assert.equal((await invoke(async () => { queried = true; }, "bad/slugs")).statusCode, 400);
  assert.equal(queried, false);
});


test("detail projections omit internal fields in every object and suppress supplier fallback prices", () => {
  const { publicStorefrontProduct } = require("../utils/storefrontProduct");
  const variantId = "c64ef6a5-f742-4f99-bb57-9cf39f92d369";
  const product = {
    id: 5, name: "CJ Dropshipping Sample", brand: "CJ Dropshipping", alt: "cj:123", price: 25,
    description: "A lamp. https://cjdropshipping.com/product", buyPrice: 3, unitProfit: 22, marginPercent: 88,
    address: "private warehouse", cjPid: "internal", canonicalProductId: "internal",
    isCjProduct: true, sku: "CJ-123", images: ["/demo.png", { private: "hidden" }],
    variants: [{ id: variantId, sku: "supplier-blue", name: "Blue (supplier-blue)", price: 3, costPrice: 5, supplier: "internal" }],
    buyerReviews: [{ id: "cj-comment-0", author: "CJ customer", rating: 5, text: "Works", email: "private", images: ["/review.png"] }],
  };
  const cards = Array.from({ length: 5 }, (_, i) => ({ id: i, slug: "sample", name: "Sample", price: 15, buyPrice: 1 }));
  const dto = publicStorefrontProduct(product, { relatedProducts: cards });
  assert.deepEqual(dto, {
    id: 5, slug: "item-5-sample", name: "Sample", brand: "Generic", alt: "Sample",
    description: "A lamp.", price: 25, shippingEstimateAvailable: true, images: ["/demo.png"],
    variants: [{ id: "option-1", name: "Blue" }],
    buyerReviews: [{ id: "review-1", author: "Buyer", text: "Works", rating: 5, images: ["/review.png"] }],
    relatedProducts: cards.slice(0, 4).map(({ id, name, slug, price }) => ({ id, name, slug, price })),
  });
  assert.deepEqual(publicStorefrontProduct(product, { canonicalVariants: true }).variants[0], {
    id: variantId, catalogVariantId: variantId, name: "Blue", price: 3,
  });
});

test("legacy supplier markers mask the SKU and preserve default pricing identification", () => {
  const { publicStorefrontProduct } = require("../utils/storefrontProduct");
  const pricingId = "d9b6b975-85aa-4ae2-a801-f3e5caf3b3ec";
  const product = {
    id: 123, name: "Desk lamp", alt: "cj:123", sku: "A123",
    variants: [
      { id: pricingId, name: "Default", sku: "CJ-123", price: 25 },
      { id: "CJABC123", name: "CJABC123", sku: "CJABC123" },
    ],
  };
  const dto = publicStorefrontProduct(product, { canonicalVariants: true });
  assert.equal(dto.sku, undefined);
  assert.deepEqual(dto.variants, [
    { id: pricingId, catalogVariantId: pricingId, name: "Default", price: 25, isDefaultPricingVariant: true },
    { id: "option-2", name: "Option 2" },
  ]);
  assert.equal(publicStorefrontProduct({ id: 4, name: "Desk lamp", sku: "WLX-4" }).sku, "WLX-4");
});


test("compact category handler returns clean labels and a 503 on DB failure", async () => {
  const { createStorefrontCategoriesHandler } = require("../utils/storefrontProduct");
  const out = { statusCode: 200 };
  const response = {
    status(code) { out.statusCode = code; return this; },
    json(body) { out.body = body; return this; },
  };
  await createStorefrontCategoriesHandler(async () => [
    { Category: " Basics " }, { Category: null }, { Category: "Basics" }, { Category: "Tools" }, { Category: "" },
  ])({}, response);
  assert.deepEqual(out, { statusCode: 200, body: ["Basics", "Tools"] });
  await createStorefrontCategoriesHandler(async () => { throw new Error("Database unavailable"); }, () => {})({}, response);
  assert.deepEqual(out, { statusCode: 503, body: { error: "Unable to load categories." } });
});

