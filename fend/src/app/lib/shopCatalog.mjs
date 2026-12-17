export function validateShopCatalog(data) {
  if (!Array.isArray(data) || data.some((product) => {
    if (!product || typeof product !== "object" || Array.isArray(product)) return true;
    const title = product.name || product.Name || product.title || "";
    const description = product.Description || product.description || "";
    const id = product.id ?? product.PID ?? product.ProductId ?? title;
    return typeof title !== "string" || typeof description !== "string" || !["string", "number"].includes(typeof id);
  })) {
    throw new TypeError("Unexpected catalog response");
  }
  return data;
}

function isProductId(value) {
  return Number.isInteger(value) && value > 0 && value <= 2147483647;
}

export function shopFilters(params) {
  const filters = {
    search: (params.get("search") || "").trim().slice(0, 100),
    category: (params.get("category") || "").trim().slice(0, 255),
    sort: params.get("sort") === "oldest" ? "oldest" : "newest",
  };
  for (const key of ["after", "before"]) {
    const value = params.get(key);
    if (value && /^[1-9]\d*$/.test(value) && isProductId(Number(value))) {
      filters[key] = Number(value);
      break;
    }
  }
  return filters;
}

export function catalogQuery({ search, category, sort, after, before, limit, collection } = {}) {
  const params = new URLSearchParams();
  if (search) params.set("search", search);
  if (category) params.set("category", category);
  if (sort === "oldest") params.set("sort", sort);
  if (after) params.set("after", after);
  if (before) params.set("before", before);
  if (limit) params.set("limit", limit);
  if (collection === "trending") params.set("collection", collection);
  return params.toString();
}

export async function fetchCatalog(query, signal, origin = "") {
  const response = await fetch(`${origin}/api/shop/catalog${query ? `?${query}` : ""}`, { signal, cache: "no-store" });
  if (!response.ok) throw new Error("Catalog request failed");
  const data = await response.json();
  const { products, previousCursor, nextCursor } = data || {};
  if (!Array.isArray(products) || products.length > 24 || products.some((product) =>
    !isProductId(product?.id) || typeof product.name !== "string" || typeof product.description !== "string" ||
    (product.slug !== null && (typeof product.slug !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(product.slug))) ||
    (product.img !== null && typeof product.img !== "string")) ||
    new Set(products.map(({ id }) => id)).size !== products.length ||
    (previousCursor !== null && (!isProductId(previousCursor) || previousCursor !== products[0]?.id)) ||
    (nextCursor !== null && (!isProductId(nextCursor) || nextCursor !== products.at(-1)?.id))) {
    throw new TypeError("Unexpected catalog response");
  }
  return data;
}

let pendingCategories;

export function fetchShopCategories() {
  pendingCategories ??= fetch("/api/shop/categories", { cache: "no-store" })
    .then((response) => response.ok ? response.json() : [])
    .finally(() => { pendingCategories = undefined; });
  return pendingCategories;
}

export function formatCatalogPrice(value, currency = "USD") {
  if (typeof value === "string") {
    value = value.trim();
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) return null;
    value = Number(value);
  }
  if (!Number.isFinite(value) || value < 0) return null;
  const code = typeof currency === "string" && /^[a-z]{3}$/i.test(currency.trim()) ? currency.trim().toUpperCase() : "USD";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: code }).format(value === 0 ? 0 : value);
}
