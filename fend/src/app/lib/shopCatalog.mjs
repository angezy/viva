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
