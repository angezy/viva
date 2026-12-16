const CATALOG_SLUG_BATCH_SIZE = 256;
const CATALOG_SLUG_MAX_BATCHES = 16;

function legacyProductSlug(value) {
  return String(value || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

async function findLegacyProductId(slug, readPage) {
  let afterId = null;
  for (let i = 0; i < CATALOG_SLUG_MAX_BATCHES; i++) {
    const rows = await readPage(afterId, CATALOG_SLUG_BATCH_SIZE + 1);
    for (const row of rows.slice(0, CATALOG_SLUG_BATCH_SIZE)) {
      const id = Number(row.PID);
      if (!Number.isInteger(id) || (afterId !== null && id <= afterId)) {
        throw new Error("Catalog product identity is not in ascending order");
      }
      if (legacyProductSlug(row.Name) === slug) return id;
      afterId = id;
    }
    if (rows.length <= CATALOG_SLUG_BATCH_SIZE) return null;
  }
  const error = new Error("Catalog slug lookup exceeded the scan limit");
  error.code = "CATALOG_SLUG_SCAN_LIMIT";
  throw error;
}

function createStorefrontProductHandler(loadProduct, reportError = console.error) {
  return async (req, res) => {
    const slug = String(req.params.slug || "").trim().toLowerCase();
    if (slug.length > 255 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      return res.status(400).json({ error: "Invalid product slug." });
    }
    try {
      const product = await loadProduct(slug);
      if (!product) {
        return res.status(404).json({ code: "PRODUCT_NOT_FOUND", error: "Product not found." });
      }
      return res.json(product);
    } catch (error) {
      reportError("Storefront product lookup failed:", error?.code || error?.name || "Error");
      return res.status(503).json({ error: "Unable to load product." });
    }
  };
}

const PRODUCT_FIELDS = [
  "id", "sku", "category", "brand", "name", "description", "price", "salePrice",
  "compareAtPrice", "currency", "alt", "img", "stock", "isTrending", "isCjProduct", "buyerReviewTotal",
];
const VARIANT_FIELDS = ["id", "sku", "name", "price", "currency", "stock", "image"];
const REVIEW_FIELDS = ["id", "author", "text", "rating", "date", "countryCode", "flagIconUrl"];
const RELATED_FIELDS = ["id", "name", "slug", "category", "img", "price", "currency"];

function publicScalars(value, fields) {
  return Object.fromEntries(fields.flatMap((field) => {
    const item = value?.[field];
    return item === null || typeof item === "string" || typeof item === "boolean" || Number.isFinite(item)
      ? [[field, item]]
      : [];
  }));
}

function publicImageList(value) {
  return Array.isArray(value) ? value.filter((image) => typeof image === "string") : [];
}

function publicStorefrontProduct(product, { canonicalVariants = false, relatedProducts = [] } = {}) {
  const visibleVariants = canonicalVariants ? VARIANT_FIELDS : VARIANT_FIELDS.filter((field) => field !== "price");
  return {
    ...publicScalars(product, PRODUCT_FIELDS),
    images: publicImageList(product.images),
    variants: (product.variants || []).map((variant) => publicScalars(variant, visibleVariants)),
    buyerReviews: (product.buyerReviews || []).map((review) => ({
      ...publicScalars(review, REVIEW_FIELDS),
      images: publicImageList(review?.images),
    })),
    relatedProducts: relatedProducts.slice(0, 4).map((item) => publicScalars(item, RELATED_FIELDS)),
  };
}

function createStorefrontCategoriesHandler(loadRows, reportError = console.error) {
  return async (_req, res) => {
    try {
      const rows = await loadRows();
      const categories = rows.map(({ Category }) => typeof Category === "string" ? Category.trim() : "");
      return res.json([...new Set(categories.filter(Boolean))]);
    } catch (error) {
      reportError("Storefront categories unavailable:", error?.code || error?.name || "Error");
      return res.status(503).json({ error: "Unable to load categories." });
    }
  };
}

module.exports = { createStorefrontCategoriesHandler, legacyProductSlug, findLegacyProductId, createStorefrontProductHandler, publicStorefrontProduct };
