const test = require("node:test");
const assert = require("node:assert/strict");
const { createStorefrontCatalogHandler, readStorefrontCatalogRows } = require("../utils/storefrontCatalog");

function requestCatalog(handler, query = {}) {
  const result = { status: 200 };
  return handler({ query }, {
    status(code) { result.status = code; return this; },
    json(body) { return { ...result, body }; },
  });
}

test("catalog cursors work in both sort orders and do not repeat product IDs between pages", async () => {
  const rows = Array.from({ length: 5 }, (_, index) => ({ PID: index + 1, Name: "Lamp", Price: "10.50" }));
  const handler = createStorefrontCatalogHandler(async ({ sort, previous, cursor, limit }) => {
    const ascending = (sort === "oldest") !== previous;
    return rows.filter(({ PID }) => cursor == null || (ascending ? PID > cursor : PID < cursor))
      .sort((a, b) => ascending ? a.PID - b.PID : b.PID - a.PID).slice(0, limit + 1);
  }, async (page) => {
    assert.ok(page.length <= 2);
    return new Map();
  });

  for (const [sort, ids] of [["oldest", [1, 2, 3, 4, 5]], ["newest", [5, 4, 3, 2, 1]]]) {
    const filters = { sort, limit: "2" };
    const first = (await requestCatalog(handler, filters)).body;
    const middle = (await requestCatalog(handler, { ...filters, after: String(first.nextCursor) })).body;
    const last = (await requestCatalog(handler, { ...filters, after: String(middle.nextCursor) })).body;

    assert.deepEqual([...first.products, ...middle.products, ...last.products].map(({ id }) => id), ids);
    assert.equal(first.previousCursor, null);
    assert.equal(last.nextCursor, null);
    assert.deepEqual((await requestCatalog(handler, { ...filters, before: String(last.previousCursor) })).body, middle);
    assert.deepEqual((await requestCatalog(handler, { ...filters, before: String(middle.previousCursor) })).body, first);
  }
});

test("catalog exposes one cover and valid public pricing while omitting internal detail", async () => {
  const rows = [
    { PID: 1, Name: "Café Lamp", Description: "<b>Oak</b> lamp", Cover: "/uploads/cover.jpg", Price: "60", BuyPrice: 4, RawJson: "private" },
    { PID: 2, Name: "Wall lamp", Img: "/old.jpg", Price: "19.95" },
    { PID: 3, Name: "Desk lamp", Price: " " },
    { PID: 4, Name: "Sample", Price: 0 },
    { PID: 5, Name: "Damaged lamp", Price: -1 },
  ];
  const handler = createStorefrontCatalogHandler(async () => rows, async () => new Map([[1, { salePrice: 42.25, currency: "EUR" }]]));
  const { body } = await requestCatalog(handler);
  assert.deepEqual(body.products[0], {
    id: 1, name: "Café Lamp", slug: "cafe-lamp", category: "", description: "Oak lamp", img: "/uploads/cover.jpg", price: 42.25, currency: "EUR",
  });
  assert.deepEqual(body.products.map(({ price }) => price), [42.25, 19.95, null, 0, null]);
  assert.equal(body.products[1].img, "/old.jpg");
});

test("catalog rejects unbounded or ambiguous requests and keeps outages distinct from empty pages", async () => {
  let failure = false;
  const handler = createStorefrontCatalogHandler(async () => {
    if (failure) throw new Error("database unavailable");
    return [];
  }, async () => new Map(), () => {});

  for (const filters of [{ limit: "25" }, { sort: "invalid" }, { collection: "invalid" }, { search: ["one", "two"] },
    { category: "x".repeat(256) }, { before: "2", after: "1" }, { after: "2147483648" }]) {
    assert.equal((await requestCatalog(handler, filters)).status, 400);
  }
  assert.deepEqual(await requestCatalog(handler), { status: 200, body: { products: [], previousCursor: null, nextCursor: null } });
  failure = true;
  assert.equal((await requestCatalog(handler)).status, 503);
});

test("catalog binds filters literally and selects one cover after limiting rows", async () => {
  const inputs = {};
  const schema = { SalePrice: 1, IsTrending: 1, CanonicalTrending: 1, Mappings: 1 };
  let statement;
  const pool = {
    request: () => ({
      input(name, _type, value) { inputs[name] = value; return this; },
      async query(query) {
        if (query.includes("COL_LENGTH")) return { recordset: [schema] };
        statement = query;
        return { recordset: [] };
      },
    }),
  };
  const sql = { Int: "int", NVarChar: (size) => `nvarchar(${size})` };
  await readStorefrontCatalogRows(pool, sql, {
    limit: 12, sort: "newest", previous: false, cursor: 37, category: "Dining & Bar", search: "a_%[b]~", collection: "trending",
  }, "[Commerce].[StorefrontProductImages]");
  assert.deepEqual(inputs, { Take: 13, Cursor: 37, Category: "Dining & Bar", Search: "%a~_~%~[b~]~~%" });
  assert.match(statement, /PID\] < @Cursor/);
  assert.match(statement, /LIKE @Search ESCAPE N'~'/);
  assert.match(statement, /LTRIM\(p\.\[Category\]\) = @Category/);
  assert.match(statement, /LegacyProductInventoryMappings/);
  assert.match(statement, /TOP \(@Take\)[\s\S]+OUTER APPLY \(\s+SELECT TOP \(1\)/);
  assert.doesNotMatch(statement, /Dining & Bar|BuyPrice|RawJson/);
});
