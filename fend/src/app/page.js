import { createHash } from "node:crypto";
import { Suspense } from "react";
import Section from "./components/section";
import BlogSection from "./components/blog";
import HomeProductGrid from "./components/HomeProductGrid";
import ResumeShoppingSection from "./components/ResumeShoppingSection";
import { ProductGridSkeleton } from "./components/LoadingSkeletons";
import { catalogQuery, fetchCatalog } from "./lib/shopCatalog.mjs";
import { loadPublishedContent } from "./lib/storefrontContentServer";
import bundledHome from "../../data/home.json";
import bundledBlog from "../../data/blog.json";
import heroAsset from "./lib/homeHeroAsset.json";

const productionHeroSource = "https://cf.cjdropshipping.com/a2e6e991-444d-4db2-8a31-29602ccaf8aa.jpg";

function withLocalHero(content) {
  const [hero, ...remaining] = Array.isArray(content.heroCards) ? content.heroCards : [];
  if (typeof hero?.image !== "string") return content;
  let asset;
  if (hero.image === productionHeroSource) {
    asset = heroAsset.production;
  } else if (hero.image.startsWith("data:image/png;base64,")) {
    const original = Buffer.from(hero.image.slice("data:image/png;base64,".length), "base64");
    if (createHash("sha256").update(original).digest("hex") === heroAsset.bundled.hash) asset = heroAsset.bundled;
  }
  if (!asset) return content;
  const alt = asset === heroAsset.production ? "Person wearing a pink eye mask" : hero.alt;
  return { ...content, heroCards: [{ ...hero, image: asset.path, alt }, ...remaining] };
}

async function HomeCatalog({ products, resume = false }) {
  const { items, fromCatalog } = await products;
  return resume
    ? <ResumeShoppingSection products={items} />
    : <HomeProductGrid products={items} fromCatalog={fromCatalog} />;
}

async function HomeJournal({ content }) {
  return <BlogSection initialContent={await content} belowFold />;
}

export default async function Home() {
  const origin = process.env.BACKEND_URL?.trim().replace(/\/$/, "");
  const home = loadPublishedContent(origin, "home", bundledHome);
  const blog = loadPublishedContent(origin, "blog", bundledBlog);
  const catalog = origin
    ? fetchCatalog(catalogQuery({ limit: 8 }), AbortSignal.timeout(8_000), origin).catch(() => null)
    : Promise.resolve(null);
  const products = Promise.all([catalog, home]).then(([result, published]) => ({
    items: result?.products.length ? result.products : Array.isArray(published.products) ? published.products : [],
    fromCatalog: Boolean(result?.products.length),
  }));

  return (
    <>
      <Section
        initialContent={withLocalHero(await home)}
        catalog={
          <Suspense fallback={<ProductGridSkeleton count={8} columns={4} gridSpacing={2} />}>
            <HomeCatalog products={products} />
          </Suspense>
        }
        resumeShopping={<Suspense fallback={null}><HomeCatalog products={products} resume /></Suspense>}
      />
      <Suspense fallback={null}>
        <HomeJournal content={blog} />
      </Suspense>
    </>
  );
}
