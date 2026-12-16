import { cache } from "react";
import { notFound } from "next/navigation";
import ProductDetailsClient from "./ProductDetailsClient";
import { getSiteSettingsServer, siteUrlFor } from "../../lib/siteSettingsServer";
import {
  buildProductJsonLd,
  fetchProductDetail,
  normalizeProductDetailSlug,
  productDetailPresentation,
  serializeProductJsonLd,
} from "../../lib/productDetail.mjs";

const loadProduct = cache(fetchProductDetail);
const loadSite = cache(getSiteSettingsServer);

async function loadPageData(params) {
  const { slug: requestedSlug } = await params;
  const slug = normalizeProductDetailSlug(requestedSlug);
  if (!slug) notFound();
  const product = await loadProduct(slug);
  if (!product) notFound();
  const presentation = productDetailPresentation(product, slug);
  const site = await loadSite();
  const canonical = siteUrlFor(site, "/product/" + encodeURIComponent(presentation.slug));
  return { product, presentation, canonical };
}

export async function generateMetadata({ params }) {
  const { product, presentation, canonical } = await loadPageData(params);
  const { name: title, description } = presentation;
  const [image] = buildProductJsonLd(product, presentation, canonical).image || [];
  return {
    title,
    ...(description ? { description } : {}),
    alternates: { canonical },
    openGraph: { type: "website", title, url: canonical, ...(description ? { description } : {}), ...(image ? { images: [image] } : {}) },
    twitter: { card: image ? "summary_large_image" : "summary", title, ...(description ? { description } : {}), ...(image ? { images: [image] } : {}) },
  };
}

export default async function ProductPage({ params }) {
  const { product, presentation, canonical } = await loadPageData(params);
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeProductJsonLd(buildProductJsonLd(product, presentation, canonical)) }}
      />
      <ProductDetailsClient key={presentation.slug} initialProduct={product} recommendedProducts={product.relatedProducts} />
    </>
  );
}
