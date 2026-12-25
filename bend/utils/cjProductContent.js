const sanitizeHtml = require("sanitize-html");

const MAX_CJ_IMAGE_URLS = 100;
const MAX_CJ_IMAGE_URL_LENGTH = 500;
const IMAGE_FIELDS = [
  "url", "imageUrl", "src", "path", "bigImage", "mainImage", "cover", "image", "img",
  "productImage", "images", "imageList", "productImages", "productImageList", "detailImages",
  "detailImageList", "variantImage", "variantImageUrl", "variantList", "variants",
  "buyerReviews", "buyerReviewList", "commentUrls", "flagIconUrl", "flagUrl",
];

function resolveCjProductName(reference, ...products) {
  const names = [
    ...products.flatMap((product) => [product?.productNameEn, product?.nameEn, product?.nameen]),
    ...products.flatMap((product) => [product?.name, product?.title, product?.productName]),
  ];
  const name = names.find((value) => typeof value === "string" && value.trim() && !/\p{Script=Han}/u.test(value));
  return name?.trim() || `CJ Product ${reference}`;
}

function firstCjName(...values) {
  return values.find((value) => typeof value === "string" && value.trim())?.trim() || null;
}

const CJ_BRAND_LABEL = /^(?:(?:product[\s_-]+)?brand(?:[\s_-]*name)?|品牌(?:名称|名)?)$/iu;
const CJ_BRAND_PLACEHOLDER = /^(?:your\s+store|generic|unbranded|no\s+brand|n\/?a|unknown|none|其他|无品牌)$/iu;

function firstReportedBrand(values) {
  return firstCjName(...values.filter(
    (value) => typeof value === "string" && !CJ_BRAND_PLACEHOLDER.test(value.trim())
  ));
}

function brandFromDescription(source) {
  if (typeof source !== "string" || !source.trim()) return null;
  const cells = source.matchAll(/<(th|td|dt)\b[^>]*>([\s\S]*?)<\/\1>\s*<(td|dd)\b[^>]*>([\s\S]*?)<\/\3>/gi);
  for (const [, , label, , value] of cells) {
    if (CJ_BRAND_LABEL.test(sanitizeCjDescription(label))) {
      const brand = firstReportedBrand([sanitizeCjDescription(value).replace(/&amp;/g, "&")]);
      if (brand) return brand;
    }
  }
  const text = sanitizeCjDescription(source);
  const labels = text.matchAll(/^[ \t]*(?:(?:product[ \t]+)?brand(?:[ \t]+name)?|品牌(?:名称|名)?)[ \t]*[:：][ \t]*([^:\r\n：]+)$/gimu);
  return firstReportedBrand(Array.from(labels, (match) => match[1].replace(/&amp;/g, "&")));
}

function resolveCjBrandName(description, ...products) {
  const records = [...new Set(products.filter(Boolean))];
  const structured = records.flatMap((product) => [
    product.brandNameEn, product.brandName, product.brand?.nameEn, product.brand?.name, product.brand,
    product.brandnameen, product.brandname,
  ]);
  const brand = firstReportedBrand(structured);
  if (brand) return brand;

  for (const product of records) {
    if (!Array.isArray(product.thirdAttributeList)) continue;
    for (const attribute of product.thirdAttributeList) {
      const labels = [
        attribute?.attributeNameEn, attribute?.attrNameEn, attribute?.nameEn, attribute?.attributeName,
        attribute?.attrName, attribute?.propertyName, attribute?.name, attribute?.key, attribute?.label,
      ];
      if (!labels.some((label) => typeof label === "string" && CJ_BRAND_LABEL.test(label.trim()))) continue;
      const value = firstReportedBrand([attribute.valueEn, attribute.attributeValueEn, attribute.attrValueEn,
        attribute.value, attribute.attributeValue, attribute.attrValue, attribute.propertyValue]);
      if (value) return value;
    }
  }
  const descriptions = new Set([description, ...records.flatMap((product) => [
    product.description, product.descriptionEn, product.productDescription,
    product.productDescriptionEn, product.desc, product.remark,
  ])]);
  for (const source of descriptions) {
    const labeledBrand = brandFromDescription(source);
    if (labeledBrand) return labeledBrand;
  }
  return null;
}

function cjVariantEnglishName(variant) {
  return firstCjName(variant?.variantNameEn, variant?.nameEn, variant?.nameen, variant?.variantKeyEn, variant?.variantkeyen);
}

function resolveCjVariantName(variant) {
  return cjVariantEnglishName(variant) ?? firstCjName(
    variant?.variantName, variant?.variantKey, variant?.variantkey, variant?.name, variant?.label, variant?.title
  );
}

function cjSkuKey(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function findCjVariantBySku(variants, reference) {
  const sku = cjSkuKey(reference);
  return sku && Array.isArray(variants) ? variants.find((variant) =>
    [variant?.variantSku, variant?.variantSKU, variant?.sku].some((value) => cjSkuKey(value) === sku)
  ) : undefined;
}

function matchCjProductSearch(data, reference) {
  const sku = cjSkuKey(reference);
  if (!sku) return null;
  const pages = [data, data?.content, data?.list, data?.records].filter(Array.isArray).flat();
  if (Array.isArray(data?.productList)) pages.push(data);
  const products = pages.flatMap((page) => Array.isArray(page?.productList) ? page.productList : [page]);
  let prefixMatch = null;
  let prefixLength = 0;
  for (const product of products) {
    const productSkus = [product?.sku, product?.productSku, product?.spu].map(cjSkuKey).filter(Boolean);
    if (productSkus.includes(sku) || cjSkuKey(product?.variantSku) === sku || findCjVariantBySku(product?.variants, sku)) {
      return { product, exact: true };
    }
    for (const candidate of productSkus) {
      if (candidate.length > prefixLength && sku.startsWith(candidate)) {
        prefixMatch = product;
        prefixLength = candidate.length;
      }
    }
  }
  return prefixMatch ? { product: prefixMatch, exact: false } : null;
}

function priceRange(min = null, max = min) {
  const text = min === null ? null : min === max ? min.toFixed(2) : `${min.toFixed(2)} - ${max.toFixed(2)}`;
  return { min, max, text };
}

function firstCjPriceRange(...values) {
  for (const value of values) {
    if (Number.isFinite(value) && value >= 0) return priceRange(value);
    if (typeof value !== "string") continue;
    const text = value.replace(/\bUSD\b|\$/gi, "").trim();
    const match = text.match(/^(\d+(?:\.\d+)?|\.\d+)(?:\s*[-–—~]\s*(\d+(?:\.\d+)?|\.\d+))?$/);
    if (!match) continue;
    const start = Number(match[1]);
    const end = Number(match[2] ?? match[1]);
    if (Number.isFinite(start) && Number.isFinite(end)) return priceRange(Math.min(start, end), Math.max(start, end));
  }
  return priceRange();
}

function variantPriceRange(variants, field) {
  const quoted = variants.map((variant) => variant[field]).filter(({ min }) => min !== null);
  if (!quoted.length) return priceRange();
  return priceRange(Math.min(...quoted.map(({ min }) => min)), Math.max(...quoted.map(({ max }) => max)));
}

function isDistinctRrp(rrp, sourcePrice) {
  if (!(rrp.min > 0)) return false;
  if (rrp.text === sourcePrice.text) return false;
  return rrp.min !== rrp.max || rrp.text !== priceRange(sourcePrice.min).text;
}

function firstCjRrp(sourcePrice, ...values) {
  for (const value of values) {
    const quote = firstCjPriceRange(value);
    if (isDistinctRrp(quote, sourcePrice)) return quote;
  }
  return priceRange();
}

function resolveCjVariantPrices(variant) {
  const sourcePrice = firstCjPriceRange(
    variant.price, variant.nowPrice, variant.variantSellPrice, variant.sellPrice,
    variant.sellprice, variant.variantPrice, variant.costPrice, variant.variantCostPrice
  );
  return {
    sourcePrice,
    rrp: firstCjRrp(sourcePrice, variant.variantSugSellPrice, variant.suggestSellPrice),
  };
}

function firstStockCount(...values) {
  for (const value of values) {
    const count = typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value) : value;
    if (Number.isInteger(count) && count >= 0 && count <= 2147483647) return count;
  }
  return null;
}

function sumCjStock(counts) {
  if (!counts.length || counts.some((count) => count === null)) return null;
  return firstStockCount(counts.reduce((total, count) => total + count, 0));
}

function resolveCjStock(record) {
  const warehouses = Array.isArray(record?.inventories) ? record.inventories : record?.inventory;
  const warehouseTotal = Array.isArray(warehouses)
    ? sumCjStock(warehouses.map((warehouse) => firstStockCount(
      warehouse?.totalInventoryNum, warehouse?.totalInventory, warehouse?.storageNum
    )))
    : null;
  return warehouseTotal ?? firstStockCount(
    record?.totalInventoryNum, record?.totalInventory, record?.warehouseInventoryNum,
    record?.storageNum, record?.stock, record?.inventory, record?.quantity, record?.qty
  );
}

function mergeCjVariantDetails(variants, detailVariants) {
  if (!Array.isArray(detailVariants) || !detailVariants.length) return variants;
  const variantId = (variant) => firstCjName(variant?.vid, variant?.variantId, variant?.id)?.toLowerCase();
  const detailsById = new Map(detailVariants.map((variant) => [variantId(variant), variant]).filter(([id]) => id));
  return variants.map((variant) => {
    const detail = detailsById.get(variantId(variant));
    if (!detail) return variant;
    const current = resolveCjVariantPrices(variant);
    const fallback = resolveCjVariantPrices(detail);
    const detailStock = resolveCjStock(detail);
    const detailEnglishName = cjVariantEnglishName(detail);
    const detailName = resolveCjVariantName(detail);
    return {
      ...variant,
      ...(!cjVariantEnglishName(variant) && detailEnglishName ? { variantNameEn: detailEnglishName } : {}),
      ...(!resolveCjVariantName(variant) && !detailEnglishName && detailName ? { variantName: detailName } : {}),
      ...(current.sourcePrice.min === null ? { variantSellPrice: fallback.sourcePrice.min } : {}),
      ...(current.rrp.min === null ? { variantSugSellPrice: fallback.rrp.min } : {}),
      ...(resolveCjStock(variant) === null && detailStock !== null ? { totalInventoryNum: detailStock } : {}),
    };
  });
}

function resolveCjProductPrices(variants, ...products) {
  const records = products.filter(Boolean);
  const productSourcePrice = firstCjPriceRange(...records.flatMap((product) => [
    product.price, product.nowPrice, product.sellPrice, product.wholesalePrice, product.costPrice,
    product.goodsPrice, product.salePrice, product.variantSellPrice, product.variantPrice,
  ]));
  const sourcePrice = productSourcePrice.min === null ? variantPriceRange(variants, "sourcePrice") : productSourcePrice;
  const rrp = firstCjRrp(sourcePrice, ...records.flatMap((product) => [product.suggestSellPrice, product.variantSugSellPrice]));
  const variantRrp = variantPriceRange(variants, "rrp");
  return {
    sourcePrice,
    rrp: rrp.min === null && isDistinctRrp(variantRrp, sourcePrice) ? variantRrp : rrp,
  };
}

function normalizeCjImageUrl(value) {
  if (typeof value !== "string") return "";
  const input = value.trim();
  if (!input || input.length > MAX_CJ_IMAGE_URL_LENGTH) return "";

  try {
    const url = new URL(input);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return "";
    return url.href;
  } catch (_error) {
    return "";
  }
}

function extractCjImageUrls(value, limit = MAX_CJ_IMAGE_URLS) {
  const images = [];
  const seen = new Set();
  const max = Math.max(1, Math.min(Number(limit) || MAX_CJ_IMAGE_URLS, MAX_CJ_IMAGE_URLS));

  function add(value) {
    if (images.length >= max) return;
    const url = normalizeCjImageUrl(value);
    if (url && !seen.has(url)) {
      seen.add(url);
      images.push(url);
    }
  }

  function visit(item, depth = 0) {
    if (images.length >= max || item === null || item === undefined || depth > 5) return;
    if (typeof item === "string") {
      const sourceRegex = /<img\b[^>]*\bsrc\s*=\s*(?:["']([^"']+)["']|([^\s>]+))/gi;
      let match;
      while ((match = sourceRegex.exec(item)) !== null) add(match[1] || match[2]);

      add(item);
      item.split(/[|,\n]/).forEach(add);
      return;
    }
    if (Array.isArray(item)) {
      item.forEach((entry) => visit(entry, depth + 1));
      return;
    }
    if (typeof item === "object") {
      IMAGE_FIELDS.forEach((field) => visit(item[field], depth + 1));
    }
  }

  visit(value);
  return images;
}

function sanitizeCjDescription(value) {
  if (value === null || value === undefined) return "";
  const withLineBreaks = String(value)
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\s*\/(?:p|div|li|h[1-6]|tr|table|ul|ol)\s*>/gi, "\n")
    .replace(/<\s*(?:p|div|li|h[1-6]|tr|table|ul|ol)\b[^>]*>/gi, "\n");
  const text = sanitizeHtml(withLineBreaks, {
    allowedTags: [],
    allowedAttributes: {},
    nonTextTags: ["script", "style", "textarea", "option"],
  });

  return text
    .replace(/\u00a0/g, " ")
    .replace(/\bcj\s*dropshipping\b/gi, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/^\s*(?:product\s+)?images?\s*:\s*$/gim, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

module.exports = {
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
};
