const { createHash } = require("node:crypto");

const supplierName = /\bcj[\s._-]*(?:drop[\s._-]*shipping|packet|logistics?|fulfillment)\b/gi;
const supplierUrl = /(?:https?:\/\/|\/\/)?(?:[\w-]+\.)*(?:cjdropshipping|cjpacket)\.[a-z]+(?:[^\s<>"']*)/gi;

function hideSupplierBranding(value, fallback = "") {
  return String(value ?? "")
    .replace(/^\s*(?:CJ(?:[\s-]+Product\s+\S+)?|cj:\S+)\s*$/i, "")
    .replace(supplierUrl, "")
    .replace(supplierName, "")
    .replace(/[^\S\r\n]{2,}/g, " ")
    .trim() || fallback;
}

function isSupplierSku(value) {
  return /^CJ(?:[-_:]|(?=[A-Z0-9]*\d)[A-Z0-9])/i.test(String(value ?? "").trim());
}

function isSupplierCatalogProduct(product) {
  return Boolean(product?.isCjProduct || /^\s*cj:/i.test(product?.alt) || isSupplierSku(product?.sku));
}

function customerVariantName(name, sku, hideSku, fallback) {
  const label = hideSupplierBranding(name);
  if (!hideSku || !sku) return label || fallback;
  const code = String(sku).trim();
  if (!code) return label || fallback;
  const escaped = code.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const cleaned = label.replace(new RegExp(`(?<!\\w)${escaped}(?!\\w)`, "gi"), "");
  if (cleaned === label) return label || fallback;
  return cleaned.replace(/\(\s*\)|\[\s*\]/g, "")
    .replace(/^[\s:|_-]+|[\s:|_-]+$/g, "").replace(/ {2,}/g, " ").trim() || fallback;
}

function customerShippingServiceId(value) {
  const name = String(value ?? "").trim();
  if (!name || /^service-[a-f0-9]{64}$/.test(name)) return name;
  return "service-" + createHash("sha256").update(name.toLowerCase()).digest("hex");
}

function customerShippingServiceLabel(value) {
  const name = String(value ?? "").trim();
  return /^service-[a-f0-9]{64}$/.test(name) ? "Shipping service" : hideSupplierBranding(name, "Shipping service");
}

function publicShippingOption({ logisticName, label, cost, currency, window, fromCountryCode }) {
  const serviceId = customerShippingServiceId(logisticName);
  return {
    method: serviceId,
    logisticName: serviceId,
    label: customerShippingServiceLabel(label || logisticName),
    window: hideSupplierBranding(window),
    cost, currency, fromCountryCode,
  };
}

function matchesShippingService(name, selection) {
  if (!name || !selection) return false;
  const requested = selection.toLowerCase();
  return name.toLowerCase() === requested || customerShippingServiceId(name) === requested;
}

module.exports = {
  hideSupplierBranding, isSupplierSku, isSupplierCatalogProduct, customerVariantName,
  customerShippingServiceId, customerShippingServiceLabel, matchesShippingService, publicShippingOption,
};
