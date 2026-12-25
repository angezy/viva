const { hideSupplierBranding, isSupplierSku, isSupplierCatalogProduct, customerVariantName } = require("./customerFacingText");
const { variantIdKey } = require("./catalogVariants");
const CATALOG_SLUG_SCAN_LIMIT = 4096;

function legacyProductSlug(value) {
  return String(value || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function storefrontProductSlug(name, id) {
  const raw = String(name ?? "").trim();
  const clean = hideSupplierBranding(raw);
  const slug = legacyProductSlug(clean);
  return raw !== clean || /^item-\d+(?:-|$)/.test(slug)
    ? [`item-${id}`, slug.slice(0, 230).replace(/-$/, "")].filter(Boolean).join("-")
    : slug;
}

function matchesStorefrontProductSlug(name, id, slug) {
  return storefrontProductSlug(name, id) === slug || legacyProductSlug(name) === slug;
}

async function findLegacyProductId(slug, readCandidates) {
  const rows = await readCandidates(CATALOG_SLUG_SCAN_LIMIT + 1);
  let previousId = null;
  let legacyMatch = null;
  const reserved = /^item-\d+(?:-|$)/.test(slug);
  const candidateCount = Math.min(rows.length, CATALOG_SLUG_SCAN_LIMIT);
  for (let index = 0; index < candidateCount; index++) {
    const row = rows[index];
    const id = Number(row.PID);
    if (!Number.isInteger(id) || (previousId !== null && id <= previousId)) {
      throw new Error("Catalog product identity is not in ascending order");
    }
    if (storefrontProductSlug(row.Name, id) === slug) return id;
    if (legacyProductSlug(row.Name) === slug) {
      if (!reserved) return id;
      legacyMatch ??= id;
    }
    previousId = id;
  }
  if (legacyMatch !== null || rows.length <= CATALOG_SLUG_SCAN_LIMIT) return legacyMatch;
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
  "id", "category", "brand", "name", "description", "price", "salePrice",
  "compareAtPrice", "currency", "alt", "img", "stock", "isTrending", "buyerReviewTotal",
];
const VARIANT_FIELDS = ["price", "currency", "stock", "image"];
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
  const name = hideSupplierBranding(product.name, "Untitled product");
  const supplierProduct = isSupplierCatalogProduct(product);
  return {
    ...publicScalars(product, PRODUCT_FIELDS),
    ...(!supplierProduct ? publicScalars(product, ["sku"]) : {}),
    slug: storefrontProductSlug(product.name, product.id),
    name,
    brand: hideSupplierBranding(product.brand, "Generic"),
    description: hideSupplierBranding(product.description),
    alt: hideSupplierBranding(product.alt, name),
    ...(product.isCjProduct ? { shippingEstimateAvailable: true } : {}),
    images: publicImageList(product.images),
    variants: (product.variants || []).map((variant, index) => {
      const hideSku = supplierProduct || isSupplierSku(variant.sku);
      const catalogVariantId = canonicalVariants ? variantIdKey(variant.id) : null;
      return {
        ...publicScalars(variant, visibleVariants),
        id: catalogVariantId || (hideSku ? `option-${index + 1}` : variant.id),
        ...(catalogVariantId ? { catalogVariantId } : {}),
        ...(!hideSku ? publicScalars(variant, ["sku"]) : {}),
        name: customerVariantName(variant.name, variant.sku, hideSku, `Option ${index + 1}`),
        ...(supplierProduct && /^CJ-\S+$/i.test(variant.sku) && /^default$/i.test(variant.name?.trim())
          ? { isDefaultPricingVariant: true } : {}),
      };
    }),
    buyerReviews: (product.buyerReviews || []).map((review, index) => ({
      ...publicScalars(review, REVIEW_FIELDS),
      id: /^cj[-_:]/i.test(review.id) ? `review-${index + 1}` : review.id,
      author: /^CJ customer$/i.test(String(review.author).trim()) ? "Buyer" : hideSupplierBranding(review.author, "Buyer"),
      text: hideSupplierBranding(review.text),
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

module.exports = { createStorefrontCategoriesHandler, legacyProductSlug, storefrontProductSlug, matchesStorefrontProductSlug, findLegacyProductId, createStorefrontProductHandler, publicStorefrontProduct };
