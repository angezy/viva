const assert = require("node:assert/strict");
const test = require("node:test");
const {
  calculateCjFreight,
  extractCjShippingIdentifiers,
  normalizeFreightOptions,
  resetCjShippingCache,
  resolveCjFreightVariant,
  resolveCjVariantId,
} = require("../utils/cjShipping");
const { resetCjTrackingCache } = require("../utils/cjTracking");

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() { return payload; },
  };
}

test("normalizes, de-duplicates, and sorts CJ freight services", () => {
  const options = normalizeFreightOptions({ data: [
    { logisticName: "Fast Line", logisticAging: "3-5 days", logisticPrice: 12.345, totalPostageFee: 13.2 },
    { logisticName: "Budget Line", logisticAging: "8-12 days", logisticPrice: 4.1 },
    { logisticName: "fast line", logisticPrice: 99 },
    { logisticName: "Missing price" },
  ] });

  assert.deepEqual(options.map((option) => [option.logisticName, option.cost]), [
    ["Budget Line", 4.1],
    ["Fast Line", 13.2],
  ]);
});

test("extracts the original product SKU from a stored import payload", () => {
  assert.deepEqual(extractCjShippingIdentifiers({ data: { productSku: "CJYD1987029" } }, "CJYD198702901AZ"), {
    productSku: "CJYD1987029",
    vid: "",
  });
  assert.deepEqual(extractCjShippingIdentifiers({ variants: [{ productSku: "BASE", variantSku: "RED", vid: "VID-RED" }] }, "RED"), {
    productSku: "BASE",
    vid: "VID-RED",
  });
});

test("quotes legacy imports and prefers the current mapping when present", async () => {
  const item = { productId: 7, sku: "7" };
  const legacyMapping = {
    LegacyPid: "LEGACY-RED",
    Alt: "cj:OLDER-RED",
    RawJson: JSON.stringify({ data: [{ variantSku: "LEGACY-RED", vid: "legacy-vid" }, { variantSku: "CURRENT-RED", vid: "current-vid" }] }),
  };
  assert.deepEqual(await resolveCjFreightVariant(item, legacyMapping), { vid: "legacy-vid" });
  assert.deepEqual(await resolveCjFreightVariant(item, { ...legacyMapping, ImportPid: "CURRENT-RED" }), { vid: "current-vid" });
});

test("uses a retained CJ import reference and rejects products with no saved CJ link", async () => {
  resetCjShippingCache();
  const variant = await resolveCjFreightVariant({ productId: 7, sku: "7" }, { Alt: "cj:CJ-RED" }, {
    fetchImpl: async (url) => {
      assert.equal(new URL(url).searchParams.get("productSku"), "CJ-RED");
      return jsonResponse({ result: true, data: [{ variantSku: "CJ-RED", vid: "red-vid" }] });
    },
    env: { CJ_ACCESS_TOKEN: "test-token", CJ_REQUEST_MIN_INTERVAL_MS: "0" },
  });
  assert.equal(variant.vid, "red-vid");
  await assert.rejects(
    resolveCjFreightVariant({ productId: 7, sku: "CJ-RED" }, { Alt: "A red hat" }),
    { code: "CJ_VARIANT_MAPPING_MISSING" },
  );
});

test("a selected variant gets its own VID even if the import was keyed by a different variant", async () => {
  resetCjShippingCache();
  const item = { productId: 7, variantId: "local-blue", sku: "BLUE" };
  const mapping = { LegacyPid: "RED", RawJson: { variants: [{ variantSku: "RED", vid: "red-vid" }] } };
  const env = { CJ_ACCESS_TOKEN: "test-token", CJ_REQUEST_MIN_INTERVAL_MS: "0" };
  const fetchImpl = async (url) => {
    assert.equal(new URL(url).searchParams.get("variantSku"), "BLUE");
    return jsonResponse({ result: true, data: [{ variantSku: "RED", vid: "red-vid" }, { variantSku: "blue", vid: "blue-vid" }] });
  };
  await assert.rejects(resolveCjFreightVariant(item, mapping, {
    env,
    fetchImpl: async () => jsonResponse({ result: true, data: [{ variantSku: "RED", vid: "red-vid" }] }),
  }), { code: "CJ_VARIANT_MAPPING_MISSING" });
  assert.equal((await resolveCjFreightVariant(item, mapping, { env, fetchImpl })).vid, "blue-vid");
  assert.deepEqual(await resolveCjFreightVariant(item, {
    ImportPid: "RED",
    RawJson: { variants: [{ variantSku: "BLUE", vid: "stored-blue-vid" }] },
  }), { vid: "stored-blue-vid" });
  assert.deepEqual(await resolveCjFreightVariant({ ...item, sku: "CJ-RED" }, mapping), { vid: "red-vid" });
});

test("resolves a mapped variant SKU to its CJ VID", async () => {
  resetCjShippingCache();
  let requestedUrl = "";
  const fetchImpl = async (url) => {
    requestedUrl = String(url);
    return jsonResponse({ result: true, data: [{ vid: "variant-id-1", variantSku: "SKU-RED" }] });
  };
  const result = await resolveCjVariantId(
    { lookup: "SKU-RED", storefrontSku: "STORE-SKU" },
    { fetchImpl, env: { CJ_ACCESS_TOKEN: "test-token", CJ_REQUEST_MIN_INTERVAL_MS: "0" } },
  );

  assert.equal(result.vid, "variant-id-1");
  assert.match(requestedUrl, /product\/variant\/query/);
  assert.match(requestedUrl, /productSku=STORE-SKU/);
});

test("resolves an older variant-SKU mapping through CJ catalog search", async () => {
  resetCjShippingCache();
  const requestedUrls = [];
  const fetchImpl = async (url) => {
    const requestedUrl = String(url);
    requestedUrls.push(requestedUrl);
    if (requestedUrl.includes("product/listV2")) {
      return jsonResponse({ result: true, data: { content: [{ productList: [{ sku: "CJYD1987029" }] }] } });
    }
    if (requestedUrl.includes("productSku=7") || requestedUrl.includes("productSku=CJYD198702901AZ")) {
      return jsonResponse({ result: false, code: 1602001, message: "Product not found" });
    }
    return jsonResponse({ result: true, data: [{ vid: "1767474217676705792", variantSku: "CJYD198702901AZ" }] });
  };

  const result = await resolveCjVariantId(
    { lookup: "CJYD198702901AZ", storefrontSku: "7" },
    { fetchImpl, env: { CJ_ACCESS_TOKEN: "test-token", CJ_REQUEST_MIN_INTERVAL_MS: "0" } },
  );

  assert.equal(result.vid, "1767474217676705792");
  assert.ok(requestedUrls.some((url) => url.includes("product/listV2") && url.includes("keyWord=CJYD198702901AZ")));
  assert.ok(requestedUrls.some((url) => url.includes("productSku=CJYD1987029")));
});

test("sends CJ VID quantities and returns live freight choices", async () => {
  let requestBody;
  const fetchImpl = async (_url, init) => {
    requestBody = JSON.parse(init.body);
    return jsonResponse({ result: true, data: [{ logisticName: "Sandbox Line", logisticAging: "5-9 days", logisticPrice: 7.5 }] });
  };
  const options = await calculateCjFreight({
    startCountryCode: "CN",
    endCountryCode: "US",
    zip: "10001",
    products: [{ vid: "variant-id-1", quantity: 2 }],
  }, { fetchImpl, env: { CJ_ACCESS_TOKEN: "test-token", CJ_REQUEST_MIN_INTERVAL_MS: "0" } });

  assert.deepEqual(requestBody, {
    startCountryCode: "CN",
    endCountryCode: "US",
    zip: "10001",
    products: [{ quantity: 2, vid: "variant-id-1" }],
  });
  assert.equal(options[0].logisticName, "Sandbox Line");
  assert.equal(options[0].cost, 7.5);
});

test("freight recovers from one connection failure during authentication and during the quote", async () => {
  resetCjTrackingCache();
  const calls = [];
  const fetchImpl = async (url) => {
    const path = new URL(url).pathname;
    calls.push(path);
    if (calls.length === 1 || calls.length === 3) {
      throw new TypeError("fetch failed", { cause: { code: "UND_ERR_CONNECT_TIMEOUT" } });
    }
    if (path.endsWith("getAccessToken")) return jsonResponse({ result: true, data: { accessToken: "test-token" } });
    return jsonResponse({ result: true, data: [{ logisticName: "Budget Line", logisticPrice: 4.25 }] });
  };
  const options = await calculateCjFreight({
    startCountryCode: "CN", endCountryCode: "US", products: [{ vid: "test-vid", quantity: 1 }],
  }, { fetchImpl, env: { CJ_API_KEY: "test-key" } });

  assert.equal(calls.length, 4);
  assert.match(calls[0], /authentication\/getAccessToken$/);
  assert.equal(calls[0], calls[1]);
  assert.match(calls[2], /logistic\/freightCalculate$/);
  assert.equal(calls[2], calls[3]);
  assert.equal(options[0].cost, 4.25);
});

test("freight preserves the connection diagnostic after exhausting its single retry", async () => {
  resetCjTrackingCache();
  let attempts = 0;
  await assert.rejects(calculateCjFreight({
    startCountryCode: "CN", endCountryCode: "US", products: [{ vid: "test-vid", quantity: 1 }],
  }, {
    fetchImpl: async () => {
      attempts += 1;
      throw new TypeError("fetch failed", { cause: { code: "ECONNRESET" } });
    },
    env: { CJ_ACCESS_TOKEN: "test-token" },
  }), {
    name: "CjTrackingError",
    code: "CJ_TRANSPORT_ERROR",
    networkCode: "ECONNRESET",
    path: "logistic/freightCalculate",
  });
  assert.equal(attempts, 2);
});

test("a valid empty freight response means no service is available", async () => {
  resetCjTrackingCache();
  let attempts = 0;
  await assert.rejects(calculateCjFreight({
    startCountryCode: "CN", endCountryCode: "US", products: [{ vid: "test-vid", quantity: 1 }],
  }, {
    fetchImpl: async () => {
      attempts += 1;
      return jsonResponse({ result: true, data: [] });
    },
    env: { CJ_ACCESS_TOKEN: "test-token" },
  }), { code: "CJ_NO_SHIPPING_SERVICES" });
  assert.equal(attempts, 1);
});
