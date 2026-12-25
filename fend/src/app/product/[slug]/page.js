import { cache } from "react";
import { notFound, permanentRedirect } from "next/navigation";
import { Country } from "country-state-city";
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
const countryOptions = Country.getAllCountries()
  .map(({ isoCode, name }) => ({ code: isoCode, label: name }))
  .sort((a, b) => a.label.localeCompare(b.label));

async function loadPageData(params) {
  const { slug: requestedSlug } = await params;
  const slug = normalizeProductDetailSlug(requestedSlug);
  if (!slug) notFound();
  const sitePromise = loadSite();
  const product = await loadProduct(slug);
  if (!product) notFound();
  const presentation = productDetailPresentation(product, slug);
  if (presentation.slug !== slug) permanentRedirect("/product/" + encodeURIComponent(presentation.slug));
  const site = await sitePromise;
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
      <ProductDetailsClient key={presentation.slug} initialProduct={product} recommendedProducts={product.relatedProducts} countryOptions={countryOptions} />
    </>
  );
}
