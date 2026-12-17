const test = require("node:test");
const assert = require("node:assert/strict");
const {
  extractCjImageUrls,
  findCjVariantBySku,
  matchCjProductSearch,
  mergeCjVariantDetails,
  resolveCjBrandName,
  resolveCjProductName,
  resolveCjProductPrices,
  resolveCjStock,
  resolveCjVariantName,
  resolveCjVariantPrices,
  sanitizeCjDescription,
  sumCjStock,
} = require("../utils/cjProductContent");

test("CJ product details prefer the English name over the supplier name", () => {
  assert.equal(resolveCjProductName("123", {
    productName: '["便携风扇"]',
    productNameEn: " Portable Fan ",
  }), "Portable Fan");
});

test("CJ product lookup recognizes English names in alternate response fields", () => {
  assert.equal(resolveCjProductName("123", { nameEn: "USB Fan" }), "USB Fan");
  assert.equal(resolveCjProductName("123", { title: "Cooling Fan", nameEn: " " }, { nameen: "Desk Fan" }), "Desk Fan");
  assert.equal(resolveCjProductName("123", { title: "Cooling Fan" }), "Cooling Fan");
});

test("CJ product names fall back to the lookup reference when only Chinese text is supplied", () => {
  assert.equal(resolveCjProductName("CJ123", {
    nameEn: "便携风扇",
    title: "桌面风扇",
    productName: '["便携风扇"]',
  }), "CJ Product CJ123");
});

test("CJ brand reads structured names and explicit description labels without assuming a supplier is the brand", () => {
  assert.equal(resolveCjBrandName("Brand: Other", { brandNameEn: " Example Brand " }), "Example Brand");
  assert.equal(resolveCjBrandName("", { brand: { name: " Maker " } }), "Maker");
  const description = sanitizeCjDescription("<p><b>Brand name:</b> Example</p><p>Model: SA-166A</p>");
  assert.equal(resolveCjBrandName(description, { brandName: " ", supplierName: "Warehouse" }), "Example");
  assert.equal(resolveCjBrandName("Sold by Example", { supplierName: "Warehouse" }), null);
  assert.equal(resolveCjBrandName("Brand: Your Store", { brandName: " YOUR  STORE " }), null);
  assert.equal(resolveCjBrandName("Brand: Example", { brandName: "Your Store" }), "Example");
});

test("CJ brand can come from a product attribute or a labeled description table", () => {
  assert.equal(resolveCjBrandName("Overview", {
    brandName: "Generic",
    thirdAttributeList: [
      { attributeName: "Model", attributeValue: "SA-166A" },
      { nameEn: "Brand Name", value: "Example Maker" },
    ],
  }), "Example Maker");
  assert.equal(resolveCjBrandName("Overview", {
    thirdAttributeList: [{ propertyName: "品牌", propertyValue: "Example Brand" }],
  }), "Example Brand");
  assert.equal(resolveCjBrandName("", {
    description: "Overview",
    productDescriptionEn: "<table><tr><th>Brand</th><td> Example &amp; Co. </td></tr></table>",
  }), "Example & Co.");
  assert.equal(resolveCjBrandName("Brand:\nModel: SA-166A", {
    thirdAttributeList: [{ key: "Supplier", value: "Example Supplies" }],
  }), null);
});

test("CJ variant naming uses English aliases and falls back to the supplied option values", () => {
  assert.equal(resolveCjVariantName({ variantNameEn: " ", nameen: " White / EU ", variantKey: "White-EU" }), "White / EU");
  assert.equal(resolveCjVariantName({ variantNameEn: "White / EU", variantKeyEn: "White-EU" }), "White / EU");
  assert.equal(resolveCjVariantName({ variantNameEn: null, variantkey: "White-CH" }), "White-CH");
  assert.equal(resolveCjVariantName({ variantNameEn: " ", variantKey: "" }), null);
});

test("CJ variant detail enrichment keeps names matched to variant IDs", () => {
  const merged = mergeCjVariantDetails(
    [{ vid: "EU", variantKey: "White-EU" }, { vid: "ch", variantNameEn: "White / CH" }],
    [{ vid: "CH", variantNameEn: "Alternate label" }, { vid: "eu", nameen: "White / EU" }]
  );
  assert.deepEqual(merged.map(resolveCjVariantName), ["White / EU", "White / CH"]);
});

test("CJ catalog search finds an exact SKU across grouped results", () => {
  const base = { id: "123", sku: "CJJF1922942" };
  const exact = { id: "456", spu: "CJJF192294213" };
  const data = { content: [{ productList: [base, { id: "789" }] }, { productList: [exact] }] };

  assert.deepEqual(matchCjProductSearch(data, " cjjf192294213 "), { product: exact, exact: true });
  assert.deepEqual(matchCjProductSearch(data, "CJJF192294214"), { product: base, exact: false });
  assert.equal(matchCjProductSearch(data, "CJJF199999999"), null);
});

test("CJ variant search requires the full SKU", () => {
  const variant = { variantSku: "CJJF192294213", vid: "123" };
  const variants = [null, { variantSku: "CJJF1922942" }, variant];

  assert.equal(findCjVariantBySku(variants, " cjjf192294213 "), variant);
  assert.equal(findCjVariantBySku(variants, "CJJF192294214"), undefined);
  assert.equal(findCjVariantBySku(variants, ""), undefined);
});

test("CJ product content strips HTML while retaining readable product details", () => {
  const description = '<p><b>Product information:</b><br/>Material: ABS</p><p><br/></p><b>Packing list:</b><br/>1 x cooling fan&nbsp;</p><b>Product Image:</b><img src="https://cf.cjdropshipping.com/a.jpg"/>';

  assert.equal(
    sanitizeCjDescription(description),
    "Product information:\nMaterial: ABS\n\nPacking list:\n1 x cooling fan"
  );
});

test("CJ product content collects description and gallery image URLs once", () => {
  const images = extractCjImageUrls({
    mainImage: "https://cf.cjdropshipping.com/main.jpg",
    productImage: ["https://cf.cjdropshipping.com/one.jpg", "https://cf.cjdropshipping.com/two.jpg"],
    description: '<p>Details</p><img src="https://cf.cjdropshipping.com/two.jpg"/><img src="https://cf.cjdropshipping.com/three.jpg"/>',
  });

  assert.deepEqual(images, [
    "https://cf.cjdropshipping.com/main.jpg",
    "https://cf.cjdropshipping.com/one.jpg",
    "https://cf.cjdropshipping.com/two.jpg",
  ]);
  assert.deepEqual(
    extractCjImageUrls('<img src="https://cf.cjdropshipping.com/two.jpg"/><img src="https://cf.cjdropshipping.com/three.jpg"/>'),
    ["https://cf.cjdropshipping.com/two.jpg", "https://cf.cjdropshipping.com/three.jpg"]
  );
});

test("CJ product pricing uses the source and suggested retail fields independently", () => {
  const variants = [resolveCjVariantPrices({ variantSellPrice: 4.25, variantSugSellPrice: 12 })];
  assert.deepEqual(resolveCjProductPrices(variants, {
    price: " ",
    nowPrice: null,
    sellPrice: "4.25-6.10",
    suggestSellPrice: "$12.00 – $18.00",
  }), {
    sourcePrice: { min: 4.25, max: 6.1, text: "4.25 - 6.10" },
    rrp: { min: 12, max: 18, text: "12.00 - 18.00" },
  });
});

test("CJ product SKU lookup can derive source and retail ranges from variants alone", () => {
  const variants = [
    resolveCjVariantPrices({ variantSellPrice: "4.25", variantSugSellPrice: 12 }),
    resolveCjVariantPrices({ variantSellPrice: 6.1, variantSugSellPrice: "18.99" }),
    resolveCjVariantPrices({ variantSellPrice: "", variantSugSellPrice: null }),
  ];
  assert.deepEqual(resolveCjProductPrices(variants, { productSku: "CJ-EXAMPLE" }), {
    sourcePrice: { min: 4.25, max: 6.1, text: "4.25 - 6.10" },
    rrp: { min: 12, max: 18.99, text: "12.00 - 18.99" },
  });
});

test("CJ pricing distinguishes missing amounts from a reported zero", () => {
  const variants = [resolveCjVariantPrices({ variantSellPrice: "-1", variantSugSellPrice: "Not supplied" })];
  assert.deepEqual(resolveCjProductPrices(variants, { wholesalePrice: { tier: 15 } }), {
    sourcePrice: { min: null, max: null, text: null },
    rrp: { min: null, max: null, text: null },
  });
  assert.equal(resolveCjProductPrices(variants, { sellPrice: 0 }).sourcePrice.text, "0.00");
});

test("CJ product-SKU pricing treats a repeated supplier price as an unavailable RRP", () => {
  const variants = [
    { variantSku: "CJBJMRMB00038-White-CH", variantSellPrice: "11.44", variantSugSellPrice: 11.44 },
    { variantSku: "CJBJMRMB00038-White-EU", variantSellPrice: "11.54", variantSugSellPrice: "11.540" },
  ].map(resolveCjVariantPrices);
  assert.deepEqual(variants.map(({ rrp }) => rrp.text), [null, null]);
  for (const suggestSellPrice of ["11.44-11.54", "11.44", "0"]) {
    const pricing = resolveCjProductPrices(variants, { productSku: "CJBJMRMB00038", suggestSellPrice });
    assert.equal(pricing.sourcePrice.text, "11.44 - 11.54");
    assert.equal(pricing.rrp.text, null);
  }
  const detail = resolveCjProductPrices(variants, { sellPrice: "11.44-11.54", suggestSellPrice: "39.95-40.95" });
  assert.equal(detail.rrp.text, "39.95 - 40.95");
});

test("CJ product-level RRP can recover from valid variant quotes when it repeats source pricing", () => {
  const variants = [
    resolveCjVariantPrices({ variantSellPrice: 5, variantSugSellPrice: 5 }),
    resolveCjVariantPrices({ variantSellPrice: 8, variantSugSellPrice: 18.99 }),
  ];
  const pricing = resolveCjProductPrices(variants, { sellPrice: "5-8", suggestSellPrice: "5-8" });
  assert.equal(pricing.rrp.text, "18.99");
});

test("CJ supplemental variants retain prices and stock supplied only by product detail", () => {
  const variants = [
    { vid: "red", variantSellPrice: 4.25, variantSugSellPrice: 4.25 },
    { vid: "blue", variantSellPrice: "", variantSugSellPrice: 18.99 },
  ];
  const merged = mergeCjVariantDetails(variants, [
    { vid: "red", variantSellPrice: 4.1, variantSugSellPrice: 12, inventories: [{ totalInventory: 95 }] },
    { vid: "blue", variantSellPrice: 6.1, variantSugSellPrice: 18 },
  ]);
  assert.deepEqual(merged, [
    { vid: "red", variantSellPrice: 4.25, variantSugSellPrice: 12, totalInventoryNum: 95 },
    { vid: "blue", variantSellPrice: 6.1, variantSugSellPrice: 18.99 },
  ]);
});

test("CJ stock sums warehouse totals without adding the same sub-warehouse stock twice", () => {
  assert.equal(resolveCjStock({
    stock: 0,
    inventories: [
      { countryCode: "CN", totalInventory: 120, cjInventory: 0, stock: [{ inventory: 0, factoryInventory: 120 }] },
      { countryCode: "US", totalInventoryNum: "12" },
    ],
  }), 132);
  assert.equal(resolveCjStock({ inventory: [{ totalInventory: 0 }, { totalInventory: 0 }] }), 0);
  assert.equal(resolveCjStock({ totalInventoryNum: 0, storageNum: 12 }), 0);
});

test("CJ stock distinguishes missing or partial inventory from a reported zero", () => {
  assert.equal(resolveCjStock({ stock: "", inventory: [], quantity: null }), null);
  assert.equal(resolveCjStock({ inventories: [{ totalInventory: 3 }, { totalInventory: null }] }), null);
  assert.equal(resolveCjStock({ inventories: [{ totalInventory: 3 }, {}], totalInventoryNum: 5 }), 5);
  assert.equal(sumCjStock([0, 5]), 5);
  assert.equal(sumCjStock([5, null]), null);
  assert.equal(sumCjStock([]), null);
});
