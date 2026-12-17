"use client";

import { useState } from "react";
import { Box, Grid } from "@mui/material";
import ProductCard from "./ProductCard";
import { showCartAddedToast } from "./CartAddedToast";
import { addToCart } from "../lib/apiClient";
import { toast } from "../lib/notifications";
import { formatCatalogPrice } from "../lib/shopCatalog.mjs";

// Normalize various image shapes to a usable URL (supports DB /uploads paths)
function resolveImage(value) {
  if (!value) return "";
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return "";
    if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) return trimmed;
    return trimmed;
  }
  if (typeof value === "object") {
    const candidate = value.url || value.uri || value.src || value.image || value.imageUrl || value.img || value.Img || value.path;
    return resolveImage(candidate);
  }
  return "";
}

function slugify(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function productHref(product, title) {
  const explicitSlug = product.slug || product.Slug || product.handle || product.Handle;
  const normalizedSlug = String(explicitSlug || "")
    .replace(/^\/product\//, "")
    .replace(/^\//, "")
    .replace(/\/$/, "");
  return `/product/${encodeURIComponent(slugify(normalizedSlug || title))}`;
}

export default function HomeProductGrid({ products, fromCatalog }) {
  const [addingProductId, setAddingProductId] = useState(null);

  async function handleAddToCart(item, title, image) {
    const productId = item.id ?? item.PID ?? item.ProductId ?? item.productId ?? title;
    setAddingProductId(String(productId));
    try {
      await addToCart({ productId, quantity: 1 });
      showCartAddedToast({ title, image });
    } catch (error) {
      toast.error(error.message === "unauthorized" ? "Cart session expired" : "Could not add item", {
        description: error.message === "unauthorized" ? "Please try adding the item again." : error.message || "Please try again.",
      });
    } finally {
      setAddingProductId(null);
    }
  }
  return (
    <Grid container spacing={2} justifyContent="center">
      {products.length === 0 && (
        <Grid size={12}>
          <Box
            sx={{
              borderRadius: 2,
              p: 3,
              bgcolor: "#ffffff",
              border: "1px dashed var(--color-border)",
              textAlign: "center",
              color: "var(--color-text-secondary)",
            }}
          >
            No products found. Add products in the dashboard to see them here.
          </Box>
        </Grid>
      )}
      {products.map((item, idx) => {
        const title = item.title || item.name || `Product ${idx + 1}`;
        const rawImages = Array.isArray(item.images) ? item.images : [];
        const primaryCandidate = item.image || item.img || item.imageUrl || item.Img;
        const image = rawImages.map(resolveImage).find(Boolean) || resolveImage(primaryCandidate);
        const rawPrice = item.price ?? item.Price;
        const amount = fromCatalog || typeof rawPrice !== "string"
          ? rawPrice : rawPrice.trim().replace(/^\$/, "");
        const price = formatCatalogPrice(amount, item.currency ?? item.Currency);
        const href = item.slug === null ? null : productHref(item, title);
        const adding = addingProductId === String(item.id ?? item.PID ?? item.ProductId ?? item.productId ?? title);

        return (
          <Grid
            key={item.id ?? title}
            sx={{ display: "flex", justifyContent: "center" }}
            size={{ xs: 12, sm: 6, md: 3 }}
          >
            <ProductCard
              title={title}
              image={image}
              alt={item.alt || item.name || title}
              variants={item.imageVariants}
              price={price}
              href={href}
              actionLabel={adding ? "Adding..." : "Add to cart"}
              onAction={() => handleAddToCart(item, title, image)}
              actionDisabled={price === null || adding}
              sx={{ maxWidth: 300 }}
            />
          </Grid>
        );
      })}
    </Grid>
  );
}
