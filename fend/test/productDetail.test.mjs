import test from "node:test";
import assert from "node:assert/strict";
import { buildProductJsonLd, fetchProductDetail, productDetailPresentation, serializeProductJsonLd } from "../src/app/lib/productDetail.mjs";
import { groupProductVariants, productVariantLabels, variantForModel } from "../src/app/product/[slug]/productVariantLabels.mjs";

const product = { Name: "Oak Chair", Slug: "/product/Oak-Chair", Price: 12.5, Currency: "USD", Stock: 0 };
const backendUrl = "https://backend.example/";

test("looks up only the normalized slug using a bounded, uncached request", async () => {
  let calls = 0;
  const result = await fetchProductDetail(" Oak-CHAIR ", { backendUrl, fetcher: async (url, options) => {
    calls += 1;
    assert.equal(url, "https://backend.example/api/shop/product/oak-chair");
    assert.equal(options.cache, "no-store");
    assert(options.signal instanceof AbortSignal);
    return Response.json(product);
  } });
  assert.equal(calls, 1);
  assert.deepEqual(result, product);
});

test("only a marked product miss is eligible for the not-found page", async () => {
  const fetcher = async () => Response.json({ code: "PRODUCT_NOT_FOUND" }, { status: 404 });
  assert.equal(await fetchProductDetail("gone", { backendUrl, fetcher }), null);
  for (const resp of [
    Response.json({}, { status: 404 }), new Response("<html>old route</html>", { status: 404 }),
    Response.json({ error: "upstream SQL private detail" }, { status: 500 }), Response.json([]),
    Response.json({ name: 42 }), new Response("not JSON"),
  ]) {
    await assert.rejects(fetchProductDetail("gone", { backendUrl, fetcher: async () => resp }), {
      name: "ProductDetailUnavailable", message: "Product details are temporarily unavailable.",
    });
  }
  await assert.rejects(fetchProductDetail("gone", { backendUrl, fetcher: async () => {
    throw new Error("connection refused");
  } }), { name: "ProductDetailUnavailable" });
});

test("renders only truthful product data and escapes script terminators", () => {
  const row = { ...product, Description: "<p>Comfortable oak.</p>", images: ["uploads/chair.jpg", "javascript:alert(1)"] };
  const shown = productDetailPresentation(row, "legacy-request");
  const canonical = "https://shop.example/product/oak-chair";
  const schema = buildProductJsonLd(row, shown, canonical);
  assert.equal(shown.slug, "oak-chair");
  assert.equal(schema.description, "Comfortable oak.");
  assert.deepEqual(schema.image, ["https://shop.example/uploads/chair.jpg"]);
  assert.equal(schema.offers.price, 12.5);
  assert.equal(schema.offers.availability, "https://schema.org/OutOfStock");
  assert.equal(buildProductJsonLd({ ...row, Variants: [{ id: 5 }] }, shown, canonical).offers, undefined);
  assert.equal(buildProductJsonLd({ ...row, Currency: "" }, shown, canonical).offers, undefined);
  assert(!serializeProductJsonLd({ name: "</script>" }).includes("<"));
});

test("normalizes a slug-less product canonical and skips invalid slugs without I/O", async () => {
  assert.equal(productDetailPresentation({ name: "Desk" }, " DESK ").slug, "desk");
  for (const value of [".", "..", "bad/slug", "bad--slug", "x".repeat(256), ""]) {
    assert.equal(await fetchProductDetail(value, { fetcher: () => {
      assert.fail("Invalid routes must not issue an upstream request");
    } }), null);
  }
});

test("shows option names without the product title or encoded whitespace", () => {
  const variants = [
    { name: "BEAUTY INSTRUMENT &#x20; AU Red&#x20;" },
    { name: "Beauty Instrument – AU Blue with Travel Case" },
    { name: "US White" },
  ];
  assert.deepEqual(productVariantLabels("Beauty Instrument", variants), [
    "AU Red", "AU Blue with Travel Case", "US White",
  ]);
  assert.equal(variants[0].name, "BEAUTY INSTRUMENT &#x20; AU Red&#x20;");
});

test("shortens a shared supplier title and retains the option qualifiers", () => {
  const variants = [{ name: "Beauty Instrument AU Red" }, { name: "Beauty Instrument AU Blue" }];
  assert.deepEqual(productVariantLabels("High Frequency Beauty Instrument Kit", variants), ["AU Red", "AU Blue"]);
  assert.deepEqual(productVariantLabels("Facial Wand", [variants[0], { name: "Beauty Instrument EU Red" }]), ["AU Red", "EU Red"]);
});

test("preserves names that cannot be shortened and falls back to the SKU", () => {
  const variants = [
    { name: "Oakwood" }, { name: "Oak" }, { name: "Light Blue" }, { name: "  ", sku: "SKU-4" },
  ];
  assert.deepEqual(productVariantLabels("Oak", variants), ["Oakwood", "Oak", "Light Blue", "SKU-4"]);
  assert.deepEqual(productVariantLabels("Shirt", [{ name: "Light Blue" }, { name: "Light Green" }]), ["Light Blue", "Light Green"]);
});

test("groups model and catheter color choices by their actual purchasable variants", () => {
  const title = "Beauty Instrument";
  const variants = [
    { id: "au-red", name: "Beauty Instrument AU Red&#x20;", sku: "AU-R", image: "red-au.jpg", stock: 4 },
    { id: "au-blue", name: "Beauty Instrument AU Blue", sku: "AU-B", stock: 3 },
    { id: "eu-red", name: "Beauty Instrument EU RED", sku: "EU-R", image: "red-eu.jpg", stock: 0 },
    { id: "eu-blue", name: "Blue / EU", sku: "EU-B", image: "blue.jpg", stock: 5 },
    { id: "uk-white", name: "White-UK", sku: "UK-W", image: "white.jpg", stock: 0 },
    { id: "uk-blue", name: "UK Blue", sku: "UK-B", image: "blue.jpg", stock: 2 },
    { id: "us-red", name: "US Red", sku: "US-R", image: "red-us.jpg", stock: 1 },
  ];
  const labels = productVariantLabels(title, variants);
  const groups = groupProductVariants(title, variants.map((variant, index) => ({ ...variant, label: labels[index] })));

  assert.equal(groups.colorHeading, "Catheter color");
  assert.deepEqual([...groups.models.keys()], ["AU", "EU", "UK", "US"]);
  assert.deepEqual([...groups.colors.keys()], ["red", "blue", "white"]);
  assert.deepEqual(groups.colors.get("red"), { name: "Red", image: "red-au.jpg" });
  assert.equal(groups.colors.get("blue").image, "blue.jpg");
  assert.deepEqual(groups.selections.get("eu-blue"), { model: "EU", color: "blue" });
  assert.equal(groups.models.get("AU").has("white"), false);
  assert.equal(variantForModel(groups.models.get("EU"), "red").sku, "EU-R");
  assert.equal(variantForModel(groups.models.get("UK"), "red").sku, "UK-B");
  assert.equal(variantForModel(groups.models.get("US"), "blue").sku, "US-R");
});

test("retains a shared model when trimming the supplier title", () => {
  const variants = [{ id: "red", name: "Beauty Instrument AU Red" }, { id: "blue", name: "Beauty Instrument AU Blue" }];
  const title = "Facial Wand";
  const labels = productVariantLabels(title, variants);
  const groups = groupProductVariants(title, variants.map((variant, index) => ({ ...variant, label: labels[index] })));
  assert.deepEqual(labels, ["AU Red", "AU Blue"]);
  assert.deepEqual([...groups.models.keys()], ["AU"]);
  assert.deepEqual([...groups.colors.keys()], ["red", "blue"]);
});

test("keeps individual variant choices when model and color cannot identify every SKU", () => {
  const red = { id: "1", label: "AU Red" };
  assert.equal(groupProductVariants("Product", [red, { id: "2", label: "AU RED" }]), null);
  assert.equal(groupProductVariants("Product", [red, { id: "2", label: "EU Standard" }]), null);
  assert.equal(groupProductVariants("Shirt", [{ id: "1", label: "Small Red" }, { id: "2", label: "Large Blue" }]), null);
});

test("grouped CJ options exclude the generated product-level pricing row", () => {
  const base = { id: "default", sku: "CJ-PRODUCT", name: "Default", label: "Default", stock: 100 };
  const red = { id: "au-red", sku: "PRODUCT-AU-Red", name: "Beauty Instrument AU Red", label: "AU Red" };
  const purple = { id: "uk-purple", sku: "PRODUCT-UK-Purple", name: "Beauty Instrument UK Purple", label: "UK Purple" };
  const variants = [base, red, purple];
  const title = "Beauty Instrument";
  assert.deepEqual(groupProductVariants(title, variants, { isCjProduct: true }).variants, [red, purple]);
  assert.deepEqual(groupProductVariants(title, [
    { ...base, sku: "", isDefaultPricingVariant: true }, { ...red, sku: "" }, { ...purple, sku: "" },
  ]).variants.map(({ id }) => id), [red.id, purple.id]);
  assert.equal(groupProductVariants(title, variants), null);
  assert.equal(groupProductVariants(title, [base], { isCjProduct: true }), null);
  assert.equal(groupProductVariants(title, [{ ...base, sku: "STOCK-DEFAULT" }, red, purple], { isCjProduct: true }), null);
});
