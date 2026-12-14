const test = require("node:test");
const assert = require("node:assert/strict");
const { extractCjImageUrls, resolveCjProductName, sanitizeCjDescription } = require("../utils/cjProductContent");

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
