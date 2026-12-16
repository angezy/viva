const test = require("node:test");
const assert = require("node:assert/strict");
const { findSelectedCartVariant, parseVariantEdits } = require("../utils/catalogVariants");

const redId = "c64ef6a5-f742-4f99-bb57-9cf39f92d369";
const blueId = "d9b6b975-85aa-4ae2-a801-f3e5caf3b3ec";

test("variant edits preserve explicit zero, decimal precision, and omitted fields", () => {
  assert.deepEqual(parseVariantEdits([
    { id: redId.toUpperCase(), name: "  Cherry red ", salePrice: 0, sku: "DO-NOT-CHANGE", stock: 0 },
    { id: blueId, buyPrice: "4.1234" },
  ]), [
    { id: redId, name: "Cherry red", salePrice: "0" },
    { id: blueId, buyPrice: "4.1234" },
  ]);
});

test("variant edits reject ambiguous identifiers, invalid names, and invalid prices", () => {
  for (const badId of ["", null, "red-sku"]) {
    assert.throws(() => parseVariantEdits([{ id: badId, salePrice: 1 }]), /valid, unique ID/);
  }
  assert.throws(() => parseVariantEdits([
    { id: redId, salePrice: 1 }, { id: redId.toUpperCase(), buyPrice: 2 },
  ]), /valid, unique ID/);
  assert.throws(() => parseVariantEdits([{ id: redId, sku: "NEW-SKU" }]), /name or price/);
  assert.throws(() => parseVariantEdits([{ id: redId, name: " " }]), /Variant names/);
  for (const salePrice of [null, true, "", "-1", "1.00001", "1000000000000000", "Infinity", "0x10"]) {
    assert.throws(() => parseVariantEdits([{ id: redId, salePrice }]), /Variant prices/);
  }
});

test("cart pricing resolves the selected variant within its product and recognizes a zero price", () => {
  const red = { id: redId, sku: "RED", name: "Cherry red", price: 0, buyPrice: 5 };
  const blue = { id: blueId, sku: "BLUE", name: "Blue", price: 22, buyPrice: 7 };
  const variants = new Map([[42, [blue, red]], [43, [blue]]]);
  assert.deepEqual(findSelectedCartVariant(variants, { productId: "42", variantId: redId.toUpperCase(), price: 21 }), red);
  assert.equal(findSelectedCartVariant(variants, { productId: "43", variantId: redId }), undefined);
  assert.equal(findSelectedCartVariant(variants, { productId: "42" }), undefined);
});
