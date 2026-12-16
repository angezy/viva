import test from "node:test";
import assert from "node:assert/strict";
import { catalogQuery, fetchCatalog, formatCatalogPrice, shopFilters } from "../src/app/lib/shopCatalog.mjs";

test("shop deep links round-trip filters and pagination safely", () => {
  const filters = shopFilters(new URLSearchParams("search=100%25+oak&category=Living+%26+Dining&sort=oldest&before=12"));
  assert.deepEqual(filters, { search: "100% oak", category: "Living & Dining", sort: "oldest", before: 12 });
  assert.equal(catalogQuery(filters), "search=100%25+oak&category=Living+%26+Dining&sort=oldest&before=12");
  assert.deepEqual(shopFilters(new URLSearchParams("sort=invalid&after=99999999999")), { search: "", category: "", sort: "newest" });
});

test("price formatting distinguishes numeric strings, zero and unavailable values", () => {
  assert.equal(formatCatalogPrice("14.5"), "$14.50");
  assert.equal(formatCatalogPrice(0), "$0.00");
  assert.equal(formatCatalogPrice("9", "eur"), "€9.00");
  for (const amount of [null, undefined, "", "  ", -2, "-3", "0x10", Infinity, NaN, "unknown", false, []]) {
    assert.equal(formatCatalogPrice(amount), null);
  }
});

test("shop distinguishes upstream failure and malformed pages from a true empty page", async (t) => {
  const product = { id: 5, name: "Oak desk", description: "Desk", slug: "oak-desk", img: null };
  let page = { products: [], previousCursor: null, nextCursor: null };
  let status = 200;
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url, "/api/shop/catalog?search=oak");
    return Response.json(page, { status });
  });
  assert.deepEqual(await fetchCatalog("search=oak"), page);
  for (const products of [[null], [{ ...product, name: 7 }], [product, product]]) {
    page = { products, previousCursor: null, nextCursor: null };
    await assert.rejects(fetchCatalog("search=oak"), /Unexpected catalog response/);
  }
  page = { products: [product], previousCursor: null, nextCursor: 4 };
  await assert.rejects(fetchCatalog("search=oak"), /Unexpected catalog response/);
  status = 503;
  await assert.rejects(fetchCatalog("search=oak"), /Catalog request failed/);
  status = 200;
  page.nextCursor = 5;
  assert.deepEqual(await fetchCatalog("search=oak"), page);
});
