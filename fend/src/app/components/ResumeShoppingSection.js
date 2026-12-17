"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Box, Stack, Typography } from "@mui/material";
import { getRecentlyViewed } from "../lib/recentProducts";
import ProductCard from "./ProductCard";

export default function ResumeShoppingSection({ products = [] }) {
  const [recent, setRecent] = useState([]);

  useEffect(() => {
    const readHistory = () => setRecent(getRecentlyViewed());
    readHistory();
    window.addEventListener("weluxo:recent-products-updated", readHistory);
    window.addEventListener("storage", readHistory);
    return () => {
      window.removeEventListener("weluxo:recent-products-updated", readHistory);
      window.removeEventListener("storage", readHistory);
    };
  }, []);

  const recentProducts = useMemo(() => {
    return recent.filter((item) => item.slug);
  }, [recent]);

  if (!products.length || !recentProducts.length) return null;

  return (
    <Box sx={{ maxWidth: 1200, mx: "auto", px: { xs: 2, md: 4 }, py: 4, color: "#111827" }}>
      <Box sx={{ mb: 2 }}>
        <Typography variant="h5" sx={{ fontWeight: 900 }}>Pick Up Where You Left Off</Typography>
        <Typography sx={{ color: "#526074", mt: 0.4, fontSize: 14 }}>
          Continue exploring products you viewed recently.
        </Typography>
        <Typography sx={{ mt: 0.4, color: "#526074", fontSize: 14 }}>
          <Link href="/signin" style={{ color: "var(--color-primary)" }}>Sign in</Link> to see more personalized suggestions for you.
        </Typography>
      </Box>

      {recentProducts.length > 0 && (
        <Stack direction="row" spacing={2} sx={{ overflowX: "auto", pb: 1, mb: 4 }}>
          {recentProducts.slice(0, 4).map((product) => (
            <ProductCard
              key={product.key || product.slug}
              href={`/product/${encodeURIComponent(product.slug)}`}
              image={product.image}
              title={product.title || product.name || product.Name || "Untitled product"}
              price={Number(product.price) > 0 ? `$${Number(product.price).toFixed(2)}` : null}
              sx={{ minWidth: { xs: 190, sm: 220 }, maxWidth: 250, flex: "1 0 0" }}
            />
          ))}
        </Stack>
      )}

    </Box>
  );
}
