import ShopView from "./ShopView";
import { catalogQuery, fetchCatalog, shopFilters } from "../lib/shopCatalog.mjs";
import { loadPublishedContent } from "../lib/storefrontContentServer";
import bundledShop from "../../../data/shop.json";

async function loadInitialCatalog(origin, query) {
  if (origin) {
    try {
      const page = await fetchCatalog(query, AbortSignal.timeout(3_000), origin);
      return { query, attempt: 0, status: "ready", page };
    } catch {
      // The existing shop retry button can recover after the upstream is ready.
    }
  }
  return { query, attempt: 0, status: "error" };
}

export default async function ShopPage({ searchParams }) {
  const queryParams = await searchParams;
  const parameters = new URLSearchParams();
  for (const [key, value] of Object.entries(queryParams || {})) {
    if (value != null) parameters.set(key, Array.isArray(value) ? value[0] : value);
  }
  const filters = shopFilters(parameters);
  const { before, after, ...base } = filters;
  const query = catalogQuery(filters);
  const origin = process.env.BACKEND_URL?.trim().replace(/\/$/, "");
  const [content, catalog, trending] = await Promise.all([
    loadPublishedContent(origin, "shop", bundledShop),
    loadInitialCatalog(origin, query),
    before || after ? null : loadInitialCatalog(origin, catalogQuery({ ...base, limit: 8, collection: "trending" })),
  ]);
  return <ShopView key={query} initialSearch={query} initialContent={content} initialCatalog={catalog} initialTrending={trending} />;
}
