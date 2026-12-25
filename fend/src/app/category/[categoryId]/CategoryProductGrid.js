"use client";

import { useMemo, useState } from "react";
import {
  Box,
  Grid,
  TextField,
  Typography,
} from "@mui/material";
import ProductCard from "../../components/ProductCard";

export default function CategoryProductGrid({ products = [], categoryName = "" }) {
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const filteredProducts = useMemo(
    () => products.filter((product) => {
      if (!query) return true;
      return `${product.title} ${product.brand} ${product.description}`.toLowerCase().includes(query);
    }),
    [products, query]
  );

  return (
    <Box component="section" aria-labelledby="category-products-title">
      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: { xs: "stretch", sm: "center" }, gap: 2, mb: 3, flexDirection: { xs: "column", sm: "row" } }}>
        <Box>
          <Typography id="category-products-title" component="h2" variant="h5" sx={{ fontWeight: 800 }}>
            Browse {categoryName} products
          </Typography>
          <Typography sx={{ color: "var(--color-text-secondary)", mt: 0.5 }}>
            {filteredProducts.length} {filteredProducts.length === 1 ? "product" : "products"} in this collection
          </Typography>
        </Box>
        <TextField
          label={`Search ${categoryName}`}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          size="small"
          sx={{ minWidth: { xs: "100%", sm: 280 }, backgroundColor: "#ffffff", borderRadius: 1, input: { color: "var(--color-text-primary)" }, label: { color: "var(--color-text-secondary)" }, fieldset: { borderColor: "var(--color-border)" } }}
        />
      </Box>

      {filteredProducts.length === 0 ? (
        <Box sx={{ p: 4, borderRadius: 3, border: "1px dashed var(--color-border)", bgcolor: "var(--color-surface-muted)" }}>
          <Typography sx={{ color: "var(--color-text-secondary)" }}>No products match your search in this category.</Typography>
        </Box>
      ) : (
        <Grid container spacing={3}>
          {filteredProducts.map((product, index) => (
            <Grid
              key={product.id}
              size={{
                xs: 12,
                sm: 6,
                md: 4
              }}>
              <ProductCard
                href={`/product/${product.slug}`}
                image={product.image}
                variants={product.imageVariants}
                sizes="(min-width: 1200px) 368px, (min-width: 900px) 33vw, (min-width: 600px) 50vw, calc(100vw - 32px)"
                eager={index === 0}
                alt={product.alt}
                title={product.title}
                price={`$${product.price.toFixed(2)}`}
              />
            </Grid>
          ))}
        </Grid>
      )}
    </Box>
  );
}
