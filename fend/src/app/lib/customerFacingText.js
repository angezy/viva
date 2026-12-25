export function hideSupplierBranding(value, fallback = "") {
  const cleaned = String(value ?? "")
    .replace(/^\s*(?:CJ[\s-]+Product\s+\S+|cj:\S+)\s*$/i, "")
    .replace(/(?:https?:\/\/|\/\/)?(?:[\w-]+\.)*(?:cjdropshipping|cjpacket)\.[a-z]+(?:[^\s<>"']*)/gi, "")
    .replace(/\bcj[\s._-]*(?:drop[\s._-]*shipping|packet|logistics?|fulfillment)\b/gi, "")
    .replace(/[^\S\r\n]{2,}/g, " ")
    .trim();

  return cleaned || fallback;
}

export function displayCatalogSku(value) {
  return /^CJ(?:[-_:]|(?=[A-Z0-9]*\d)[A-Z0-9])/i.test(String(value ?? "").trim()) ? "" : value;
}
