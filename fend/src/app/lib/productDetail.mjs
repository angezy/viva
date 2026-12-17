export class ProductDetailUnavailable extends Error {
  constructor() {
    super("Product details are temporarily unavailable.");
    this.name = "ProductDetailUnavailable";
  }
}

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

export function normalizeProductDetailSlug(value) {
  const slug = text(value).toLowerCase();
  return slug.length <= 255 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ? slug : null;
}

export function productDetailPresentation(product, requestedSlug) {
  const plain = (value) => text(value).replace(/<[^>]*>/g, " ").replace(/\bcj\s*dropshipping\b/gi, "").replace(/\s+/g, " ").trim();
  const slug = text(product.slug || product.Slug || product.handle || product.Handle)
    .replace(/^\/product\/|^\//, "").replace(/\/$/, "").toLowerCase();
  const rawImages = Array.isArray(product.images) ? product.images : [];
  const images = [product.img, product.Img, product.IMG, product.image, product.imageUrl, product.imageURL, ...rawImages]
    .map((image) => text(typeof image === "string" ? image : image?.url ?? image?.imageUrl ?? image?.src ?? image?.path))
    .filter(Boolean);
  return {
    slug: normalizeProductDetailSlug(slug) ?? normalizeProductDetailSlug(requestedSlug),
    name: plain(product.name || product.Name || product.title),
    description: plain(product.description || product.Description).slice(0, 160).trim(),
    images,
  };
}

export async function fetchProductDetail(slug, {
  backendUrl = process.env.BACKEND_URL, fetcher = globalThis.fetch, timeoutMs = 12000,
} = {}) {
  const base = text(backendUrl).replace(/\/+$/, "");
  const normalizedSlug = normalizeProductDetailSlug(slug);
  if (!normalizedSlug) return null;
  if (!base) throw new ProductDetailUnavailable();
  try {
    const response = await fetcher(base + "/api/shop/product/" + encodeURIComponent(normalizedSlug), {
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status === 404) {
      const failure = await response.json();
      if (failure?.code === "PRODUCT_NOT_FOUND") return null;
    }
    if (!response.ok) throw new ProductDetailUnavailable();
    const product = await response.json();
    if (!product || typeof product !== "object" || Array.isArray(product) ||
        !productDetailPresentation(product, slug).name) throw new ProductDetailUnavailable();
    return product;
  } catch {
    throw new ProductDetailUnavailable();
  }
}

export function buildProductJsonLd(product, presentation, canonical) {
  const images = [...new Set(presentation.images.flatMap((value) => {
    try {
      const url = new URL(value.startsWith("uploads/") ? "/" + value : value, canonical);
      return /^https?:$/.test(url.protocol) && !url.username && !url.password ? [url.href] : [];
    } catch {
      return [];
    }
  }))].slice(0, 8);
  const schema = {
    "@context": "https://schema.org", "@type": "Product", name: presentation.name, url: canonical,
    ...(presentation.description ? { description: presentation.description } : {}),
    ...(images.length ? { image: images } : {}),
  };
  const variants = product.variants ?? product.Variants;
  const amount = product.price ?? product.Price;
  const currency = text(product.currency ?? product.Currency).toUpperCase();
  const stock = product.stock ?? product.Stock ?? product.quantity ?? product.Quantity;
  // The visible price can depend on a variant. Never inject an unverified default offer or a made-up stock level.
  if ((variants == null || (Array.isArray(variants) && variants.length === 0)) &&
      (typeof amount === "number" || (typeof amount === "string" && amount.trim())) &&
      Number.isFinite(Number(amount)) && Number(amount) > 0 && /^[A-Z]{3}$/.test(currency)) {
    schema.offers = {
      "@type": "Offer", url: canonical, price: Number(amount), priceCurrency: currency,
      ...(stock !== "" && stock != null && Number.isInteger(Number(stock)) && Number(stock) >= 0
        ? { availability: Number(stock) > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock" }
        : {}),
    };
  }
  return schema;
}

export function serializeProductJsonLd(schema) {
  return JSON.stringify(schema).replace(/</g, "\\u003c");
}
