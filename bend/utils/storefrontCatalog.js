const { storefrontProductSlug } = require("./storefrontProduct");
const { hideSupplierBranding } = require("./customerFacingText");
const { storefrontImage } = require("./catalogImages");

const MAX_PRODUCT_ID = 2147483647;

function cacheCatalogMetadata(load, ttl = 30_000) {
  const values = new WeakMap();
  return (pool) => {
    const current = values.get(pool);
    if (current && current.expiresAt > Date.now()) return current.value;
    const entry = { expiresAt: Infinity };
    entry.value = load(pool).then(
      (value) => {
        entry.expiresAt = Date.now() + ttl;
        return value;
      },
      (error) => {
        values.delete(pool);
        throw error;
      },
    );
    values.set(pool, entry);
    return entry.value;
  };
}

function readInteger(value, max) {
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) return null;
  const number = Number(value);
  return number <= max ? number : null;
}

function parseCatalogFilters(query) {
  const { search = "", category = "", sort = "newest", collection = "all", limit = "12", after, before } = query;
  if (typeof search !== "string" || search.length > 100 || typeof category !== "string" || category.length > 255 ||
      !["newest", "oldest"].includes(sort) || !["all", "trending"].includes(collection) || (after != null && before != null)) return null;
  const size = readInteger(limit, 24);
  const cursor = readInteger(before ?? after, MAX_PRODUCT_ID);
  if (size == null || ((before != null || after != null) && cursor == null)) return null;
  return { search: search.trim(), category: category.trim(), sort, collection, limit: size, cursor, previous: before != null };
}

function storefrontPrice(value) {
  if (typeof value !== "number" && (typeof value !== "string" || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim()))) return null;
  const price = Number(value);
  return Number.isFinite(price) && price >= 0 ? price : null;
}

function storefrontCard(row, pricing) {
  const name = hideSupplierBranding(row.Name, "Untitled product");
  const slug = storefrontProductSlug(row.Name, row.PID);
  return {
    id: row.PID,
    name,
    slug: slug && slug.length <= 255 ? slug : null,
    category: row.Category?.trim() || "",
    description: hideSupplierBranding((row.Description || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ")),
    img: row.Cover?.trim() || row.Img?.trim() || null,
    price: storefrontPrice(pricing?.salePrice ?? row.SalePrice ?? row.SellingPrice ?? row.Price),
    currency: pricing?.currency || row.Currency || "USD",
  };
}

function createStorefrontCatalogHandler(loadRows, loadPricing, reportError = console.error, loadImage) {
  return async (req, res) => {
    const filters = parseCatalogFilters(req.query);
    if (!filters) return res.status(400).json({ error: "Invalid catalog filters." });

    try {
      const rows = await loadRows(filters);
      const page = rows.slice(0, filters.limit);
      if (filters.previous) page.reverse();
      const [pricing, images] = await Promise.all([
        loadPricing(page),
        loadImage ? Promise.all(page.map((row) => loadImage(row.Cover?.trim() || row.Img?.trim()))) : [],
      ]);
      const hasMore = rows.length > filters.limit;
      return res.json({
        products: await Promise.all(page.map(async (row, index) => {
          const card = storefrontCard(row, pricing.get(row.PID));
          card.img = await storefrontImage(card.img, images[index]);
          return images[index] ? { ...card, imageVariants: images[index] } : card;
        })),
        previousCursor: (filters.previous ? hasMore : filters.cursor != null) ? page[0]?.PID ?? null : null,
        nextCursor: (filters.previous ? filters.cursor != null : hasMore) ? page.at(-1)?.PID ?? null : null,
      });
    } catch (error) {
      reportError("Storefront catalog unavailable:", error?.code || error?.name || "Error");
      return res.status(503).json({ error: "Unable to load the catalog." });
    }
  };
}

const loadCatalogColumns = cacheCatalogMetadata(async (pool) => (
  await pool.request().query(`
    SELECT COL_LENGTH(N'dbo.Products_tbl', N'SalePrice') AS [SalePrice],
           COL_LENGTH(N'dbo.Products_tbl', N'SellingPrice') AS [SellingPrice],
           COL_LENGTH(N'dbo.Products_tbl', N'Currency') AS [Currency],
           COL_LENGTH(N'dbo.Products_tbl', N'IsTrending') AS [IsTrending],
           COL_LENGTH(N'dbo.Products_tbl', N'Trending') AS [Trending],
           COL_LENGTH(N'Commerce.Products', N'IsTrending') AS [CanonicalTrending],
           OBJECT_ID(N'Commerce.LegacyProductInventoryMappings', N'U') AS [Mappings];
  `)
).recordset[0]);

async function readStorefrontCatalogRows(pool, sql, filters, imageTable) {
  const schema = await loadCatalogColumns(pool);
  const asc = (filters.sort === "oldest") !== filters.previous;
  const order = asc ? "ASC" : "DESC";
  const request = pool.request().input("Take", sql.Int, filters.limit + 1);
  const where = ["p.[PID] > 0"];

  if (filters.cursor != null) {
    request.input("Cursor", sql.Int, filters.cursor);
    where.push(`p.[PID] ${asc ? ">" : "<"} @Cursor`);
  }
  if (filters.search) {
    const pattern = filters.search.replace(/[~%_[\]]/g, "~$&");
    request.input("Search", sql.NVarChar(202), `%${pattern}%`);
    where.push("p.[Name] COLLATE Latin1_General_100_CI_AS LIKE @Search ESCAPE N'~'");
  }
  if (filters.category) {
    request.input("Category", sql.NVarChar(255), filters.category);
    where.push("LTRIM(p.[Category]) = @Category");
  }

  if (filters.collection === "trending") {
    const legacy = ["IsTrending", "Trending"].filter((column) => schema[column])
      .map((column) => `CASE WHEN LOWER(LTRIM(RTRIM(CONVERT(nvarchar(16), p.[${column}])))) IN (N'1', N'true', N'yes', N'on') THEN 1 WHEN p.[${column}] IS NOT NULL THEN 0 END`);
    const sources = schema.CanonicalTrending ? [
      ...(schema.Mappings ? [`(SELECT c.[IsTrending] FROM [Commerce].[LegacyProductInventoryMappings] m
                               JOIN [Commerce].[Products] c ON c.[Id] = m.[ProductId] WHERE m.[LegacyProductId] = p.[PID])`] : []),
      `(SELECT c.[IsTrending] FROM [Commerce].[Products] c WHERE c.[Slug] = CONCAT(N'legacy-', p.[PID])
        ${schema.Mappings ? "AND NOT EXISTS (SELECT 1 FROM [Commerce].[LegacyProductInventoryMappings] m WHERE m.[ProductId] = c.[Id])" : ""})`,
    ] : [];
    const flags = [...sources, ...legacy];
    where.push(flags.length ? `COALESCE(${flags.join(", ")}, 0) = 1` : "1 = 0");
  }

  const optional = ["SalePrice", "SellingPrice", "Currency"].filter((column) => schema[column]).map((column) => `p.[${column}]`);
  const result = await request.query(`
    WITH page AS (
      SELECT TOP (@Take) p.[PID], p.[Name], p.[Category], LEFT(CONVERT(nvarchar(max), p.[Description]), 240) AS [Description],
             p.[IMG] AS [Img], p.[Price]${optional.length ? `, ${optional.join(", ")}` : ""}
      FROM [dbo].[Products_tbl] p
      WHERE ${where.join(" AND ")}
      ORDER BY p.[PID] ${order}
    )
    SELECT page.*${imageTable ? ", image.[ImagePath] AS [Cover]" : ""}
    FROM page
    ${imageTable ? `OUTER APPLY (
      SELECT TOP (1) i.[ImagePath] FROM ${imageTable} i
      WHERE i.[ProductId] = page.[PID] AND LTRIM(RTRIM(i.[ImagePath])) <> N''
      ORDER BY i.[ImageId] ASC
    ) image` : ""}
    ORDER BY page.[PID] ${order};
  `);
  return result.recordset;
}

module.exports = { cacheCatalogMetadata, createStorefrontCatalogHandler, readStorefrontCatalogRows };
