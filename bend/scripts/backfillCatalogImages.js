const sql = require("mssql");
const { getPool, closePool } = require("../utils/dbConnection");
const { extractCjImageUrls } = require("../utils/cjProductContent");
const { imageSource, optimizeCatalogImage } = require("../utils/catalogImages");

async function main() {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== "--apply" && !arg.startsWith("--after="))) {
    throw new Error("Usage: node bend/scripts/backfillCatalogImages.js [--apply] [--after=PID]");
  }
  const apply = args.includes("--apply");
  let after = args.find((arg) => arg.startsWith("--after="))?.slice("--after=".length) || "";
  if (after.length > 120) throw new Error("The cursor exceeds the CJ PID length");
  const pool = await getPool();
  const schema = await pool.request().query(`
    SELECT CASE
      WHEN OBJECT_ID(N'Commerce.StorefrontProductImages', N'U') IS NOT NULL THEN N'[Commerce].[StorefrontProductImages]'
      WHEN OBJECT_ID(N'dbo.ProductImages_tbl', N'U') IS NOT NULL THEN N'[dbo].[ProductImages_tbl]'
    END AS [ImageTable],
      OBJECT_ID(N'Commerce.ProductImages', N'U') AS [CanonicalImages],
      OBJECT_ID(N'Commerce.LegacyProductInventoryMappings', N'U') AS [CanonicalMappings];
  `);
  const { ImageTable: imageTable, CanonicalImages, CanonicalMappings } = schema.recordset[0];
  const canonicalImages = CanonicalImages ? `(
    SELECT i.[Url] FROM [Commerce].[ProductImages] i
    JOIN [Commerce].[Products] cp ON cp.[Id] = i.[ProductId]
    WHERE cp.[Slug] = CONCAT(N'legacy-', p.[PID])
      ${CanonicalMappings ? `OR EXISTS (
        SELECT 1 FROM [Commerce].[LegacyProductInventoryMappings] link
        WHERE link.[ProductId] = cp.[Id] AND link.[LegacyProductId] = p.[PID]
      )` : ""}
    FOR JSON PATH
  )` : "NULL";
  let failures = 0;

  for (;;) {
    const { recordset } = await pool.request().input("After", sql.NVarChar(120), after).query(`
      SELECT TOP (25) m.[Pid], m.[RawJson], p.[Img],
        ${imageTable ? `(SELECT i.[ImagePath] FROM ${imageTable} i
          WHERE i.[ProductId] = p.[PID] ORDER BY i.[ImageId] FOR JSON PATH)` : "NULL"} AS [Gallery],
        ${canonicalImages} AS [CanonicalGallery]
      FROM [Integration].[CjImportMappings] m
      JOIN [dbo].[Products_tbl] p ON p.[PID] = m.[ProductId]
      WHERE m.[Pid] > @After
      ORDER BY m.[Pid];
    `);
    if (!recordset.length) break;

    for (const row of recordset) {
      let supplier = [];
      try {
        if (row.RawJson) supplier = extractCjImageUrls(JSON.parse(row.RawJson));
      } catch {
        // Legacy rows can have truncated supplier JSON. Covers and gallery still work.
      }
      const gallery = JSON.parse(row.Gallery || "[]").map(({ ImagePath }) => ImagePath);
      const variants = JSON.parse(row.CanonicalGallery || "[]").map(({ Url }) => Url);
      const unique = [...new Set([row.Img, ...gallery, ...variants, ...supplier].filter(Boolean))];
      const sources = unique.filter(imageSource);
      let failed = 0;
      if (apply) {
        for (const source of sources) {
          try {
            await optimizeCatalogImage(source);
          } catch {
            failed += 1;
          }
        }
      }
      failures += failed;
      console.log(JSON.stringify({ pid: row.Pid, sources: sources.length, skipped: unique.length - sources.length, failed, apply }));
      after = row.Pid;
    }
  }
  if (failures) process.exitCode = 1;
}

main().catch((error) => {
  console.error("Catalog image backfill failed:", error.code || error.message);
  process.exitCode = 1;
}).finally(closePool);
