function variantIdKey(value) {
  return typeof value === "string" && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value)
    ? value.toLowerCase()
    : null;
}

function parseVariantEdits(variants) {
  if (!Array.isArray(variants) || !variants.length) {
    throw new Error("Provide at least one variant update.");
  }

  const seen = new Set();
  return variants.map((variant) => {
    const id = variantIdKey(variant?.id);
    if (!id || seen.has(id)) throw new Error("Each variant update must have a valid, unique ID.");
    seen.add(id);

    const update = { id };
    if (Object.hasOwn(variant, "name")) {
      const name = typeof variant.name === "string" ? variant.name.trim() : "";
      if (!name || name.length > 255) throw new Error("Variant names must be between 1 and 255 characters.");
      update.name = name;
    }
    for (const field of ["salePrice", "buyPrice"]) {
      if (!Object.hasOwn(variant, field)) continue;
      const value = variant[field];
      const amount = typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
      if (!/^(?:\d{1,15}(?:\.\d{0,4})?|\.\d{1,4})$/.test(amount)) {
        throw new Error("Variant prices must be non-negative amounts with up to four decimal places.");
      }
      update[field] = amount;
    }
    if (Object.keys(update).length === 1) throw new Error("Provide a name or price to update for each variant.");
    return update;
  });
}

function findSelectedCartVariant(variantsByProduct, item) {
  const id = variantIdKey(item.variantId);
  if (!id) return undefined;
  return variantsByProduct.get(Number(item.productId))?.find((variant) => variantIdKey(variant.id) === id);
}

module.exports = { findSelectedCartVariant, parseVariantEdits, variantIdKey };
