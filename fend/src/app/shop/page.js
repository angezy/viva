
"use client";
import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Container,
  Typography,
  Grid,
  Card,
  CardContent,
  CardMedia,
  Button,
  Box,
  Chip,
  Stack,
  TextField,
  MenuItem,
  IconButton,
  Alert,
} from "@mui/material";
import EditIcon from "@mui/icons-material/Edit";
import { addToCart } from "../lib/apiClient";
import { toast } from "../lib/notifications";
import { showCartAddedToast } from "../components/CartAddedToast";
import { ProductGridSkeleton, ShopPageSkeleton } from "../components/LoadingSkeletons";
import { catalogQuery, fetchCatalog, formatCatalogPrice, shopFilters } from "../lib/shopCatalog.mjs";

const DEFAULT_SHOP_CONTENT = {
  hero: {
    title: "Shop the Collection",
    description: "Discover curated essentials, trending drops, and limited releases tailored to your lifestyle.",
    backgroundImage:
      "https://images.unsplash.com/photo-1498050108023-c5249f4df085?auto=format&fit=crop&w=1400&q=80",
    backgroundPosition: "center",
  },
  searchPlaceholder: "Search products",
  ctaText: "Start Shopping",
  catalogTitle: "Browse products",
  emptyMessage: "No products match your search.",
};

function shopHref(filters) {
  const query = catalogQuery(filters);
  return query ? `/shop?${query}` : "/shop";
}

function useCatalog(query, attempt, enabled = true) {
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    fetchCatalog(query, controller.signal).then(
      (page) => {
        if (!controller.signal.aborted) setResult({ query, attempt, status: "ready", page });
      },
      () => {
        if (!controller.signal.aborted) setResult({ query, attempt, status: "error" });
      },
    );
    return () => controller.abort();
  }, [query, attempt, enabled]);

  return enabled && result?.query === query && result.attempt === attempt ? result : { status: "loading" };
}

function ShopProductCard({ product, trending = false, onAdd, adding = false }) {
  const price = formatCatalogPrice(product.price, product.currency);
  const image = product.img || "https://placehold.co/400x300?text=Product";
  const link = product.slug ? { component: Link, href: `/product/${product.slug}`, "aria-label": `View ${product.name}` } : {};
  return (
    <Card
      sx={{
        ...(trending
          ? { flex: "0 0 260px", minHeight: 390 }
          : { width: "100%", maxWidth: 300, mx: { xs: "auto", md: 0 }, height: 500 }),
        borderRadius: 4,
        overflow: "hidden",
        backgroundColor: "#ffffff",
        color: "var(--color-text-primary)",
        border: "1px solid var(--color-border)",
        boxShadow: trending ? "0 16px 40px rgba(43,43,43,0.08)" : "0 20px 50px rgba(43,43,43,0.08)",
        display: "flex",
        flexDirection: "column",
        transition: "transform 180ms ease, box-shadow 180ms ease",
        "&:hover": { transform: "translateY(-4px)", boxShadow: "0 20px 42px rgba(43,43,43,0.13)" },
      }}
    >
      <Box {...link} sx={{ display: "flex", flex: 1, flexDirection: "column", color: "inherit", textDecoration: "none", "&:focus-visible": { outline: "3px solid var(--color-primary-light)", outlineOffset: -3 } }}>
        <CardMedia component="img" height={trending ? 180 : 220} image={image} alt={product.name} loading="lazy" sx={{ objectFit: "cover" }} />
        <CardContent sx={{ flexGrow: 1, display: "flex", flexDirection: "column", minHeight: trending ? 190 : 210 }}>
          {trending && <Chip label="Trending" size="small" sx={{ alignSelf: "flex-start", mb: 1.5, backgroundColor: "var(--color-accent-soft)", color: "var(--color-accent-dark)", fontWeight: 700 }} />}
          <Typography
            variant="h6"
            sx={{
              fontWeight: 700,
              display: "-webkit-box",
              WebkitBoxOrient: "vertical",
              WebkitLineClamp: 2,
              overflow: "hidden",
            }}
          >
            {product.name}
          </Typography>
          <Typography variant="body2" sx={{ color: "var(--color-text-secondary)", mb: 2, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
            {product.description}
          </Typography>
          <Typography variant="h6" color="primary.main" sx={{ mt: "auto", fontWeight: 800 }}>
            {price ?? "Price unavailable"}
          </Typography>
        </CardContent>
      </Box>
      <Box sx={{ px: 2, pb: 2 }}>
        <Button fullWidth variant="contained" color="primary" size={trending ? "small" : "medium"} sx={{ borderRadius: 999 }} onClick={() => onAdd(product, image)} disabled={adding || price === null}>
          {adding ? "Adding..." : "Add to Cart"}
        </Button>
      </Box>
    </Card>
  );
}

function PublicShop(props) {
  const filters = shopFilters(useSearchParams());
  return <ShopView {...props} filters={filters} updateFilters={(next) => window.history.pushState(null, "", shopHref(next))} />;
}

function ShopPreview(props) {
  const [filters, updateFilters] = useState({});
  return <ShopView {...props} filters={filters} updateFilters={updateFilters} />;
}

export default function ShopPage(props) {
  if (props.editable) return <ShopPreview {...props} />;
  return <Suspense fallback={<ShopPageSkeleton />}><PublicShop {...props} /></Suspense>;
}

function ShopView({ initialContent = null, editable = false, onEdit = {}, filters, updateFilters }) {
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  const [categories, setCategories] = useState([]);
  const [pageContent, setPageContent] = useState(initialContent || DEFAULT_SHOP_CONTENT);
  const [addingProductId, setAddingProductId] = useState(null);
  const { after, before, ...baseFilters } = filters;
  const { search = "", category = "", sort = "newest" } = baseFilters;
  const catalog = useCatalog(catalogQuery(filters), catalogAttempt);
  const firstPage = (!after && !before) || (catalog.page?.products.length > 0 && !catalog.page.previousCursor);
  const trending = useCatalog(catalogQuery({ ...baseFilters, limit: 8, collection: "trending" }), catalogAttempt, firstPage);
  const trendingProducts = trending.page?.products || [];

  useEffect(() => {
    if (initialContent) {
      queueMicrotask(() => setPageContent(initialContent));
      return undefined;
    }

    let mounted = true;
    fetch("/api/dashboard/shop")
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((data) => mounted && setPageContent(data))
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [initialContent]);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/shop/categories", { signal: controller.signal, cache: "no-store" })
      .then((response) => response.ok ? response.json() : null)
      .then((values) => {
        if (!controller.signal.aborted && Array.isArray(values)) {
          setCategories(values.filter((value) => typeof value === "string" && value.length <= 255));
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [catalogAttempt]);

  function focusCatalog() {
    document.getElementById("browse-products-heading")?.focus();
  }

  const shopContent = pageContent || DEFAULT_SHOP_CONTENT;
  const hero = { ...DEFAULT_SHOP_CONTENT.hero, ...(shopContent.hero || {}) };
  const categoryOptions = [...new Set([...categories, category].filter(Boolean))];

  async function handleAddProduct(product, image) {
    setAddingProductId(product.id);
    try {
      await addToCart({ productId: product.id, quantity: 1 });
      showCartAddedToast({ title: product.name, image });
    } catch (err) {
      if (err.message === "unauthorized") {
        toast.info("Cart session expired", { description: "Please try adding the item again." });
      } else {
        toast.error("Could not add item", { description: err.message || "Please try again." });
      }
    } finally {
      setAddingProductId(null);
    }
  }

  const editButton = (section, label) =>
    editable && typeof onEdit[section] === "function" ? (
      <IconButton
        aria-label={`Edit ${label}`}
        onClick={() => onEdit[section]()}
        size="small"
        sx={{
          position: "absolute",
          top: 16,
          right: 16,
          color: "#fff",
          backgroundColor: "rgba(15,23,42,0.72)",
          zIndex: 2,
          "&:hover": { backgroundColor: "rgba(15,23,42,0.95)" },
        }}
      >
        <EditIcon fontSize="small" />
      </IconButton>
    ) : null;

  function paginationLink(label, cursor = {}) {
    const next = { ...baseFilters, ...cursor };
    const props = editable
      ? { onClick: () => { updateFilters(next); focusCatalog(); } }
      : { component: Link, href: shopHref(next), scroll: false, prefetch: false, onNavigate: focusCatalog };
    return <Button {...props} variant="outlined">{label}</Button>;
  }

  return (
    <Box sx={{ backgroundColor: "var(--color-background)", minHeight: "100vh", color: "var(--color-text-primary)" }}>
      <Box
        sx={{
          position: "relative",
          backgroundImage: `linear-gradient(135deg, rgba(59,130,246,0.1), rgba(16,185,129,0.15)), url("${hero.backgroundImage}")`,
          backgroundSize: "cover",
          backgroundPosition: hero.backgroundPosition || "center",
          py: { xs: 8, md: 10 },
          textAlign: "center",
          color: "#ffffff",
        }}
      >
        {editButton("hero", "shop hero")}
        <Container maxWidth="md">
          <Typography variant="h3" sx={{ fontWeight: 800, mb: 2 }}>
            {hero.title || DEFAULT_SHOP_CONTENT.hero.title}
          </Typography>
          <Typography variant="body1" sx={{ opacity: 0.8, mb: 4 }}>
            {hero.description || DEFAULT_SHOP_CONTENT.hero.description}
          </Typography>
          <Stack component="form" role="search" aria-label="Shop catalog" direction={{ xs: "column", sm: "row" }} spacing={2} justifyContent="center" onSubmit={(event) => {
            event.preventDefault();
            const nextSearch = new FormData(event.currentTarget).get("search").trim();
            updateFilters({ ...baseFilters, search: nextSearch });
            focusCatalog();
          }}>
            <TextField
              key={search}
              name="search"
              label={shopContent.searchPlaceholder || DEFAULT_SHOP_CONTENT.searchPlaceholder}
              defaultValue={search}
              slotProps={{ htmlInput: { maxLength: 100 } }}
              variant="outlined"
              sx={{
                minWidth: { xs: "100%", sm: 320 },
                backgroundColor: "#ffffff",
                borderRadius: 2,
                input: { color: "var(--color-text-primary)" },
                fieldset: { borderColor: "var(--color-border)" },
              }}
            />
            <Button
              type="submit"
              variant="contained"
              color="primary"
              size="large"
              sx={{ borderRadius: 999 }}
            >
              {shopContent.ctaText || DEFAULT_SHOP_CONTENT.ctaText}
            </Button>
          </Stack>
        </Container>
      </Box>

      <Container id="shop-catalog" maxWidth="lg" sx={{ py: 6, position: "relative" }}>
        {editButton("catalog", "shop catalog")}
        {trendingProducts.length > 0 && (
          <Box component="section" aria-labelledby="trending-collection-title" sx={{ mb: 7 }}>
            <Typography id="trending-collection-title" variant="h4" sx={{ fontWeight: 800, mb: 0.5 }}>
              Trending collection
            </Typography>
            <Typography variant="body1" sx={{ color: "var(--color-text-secondary)", mb: 3 }}>
              The pieces everyone is talking about right now.
            </Typography>
            <Box sx={{ display: "flex", justifyContent: { xs: "safe center", md: "flex-start", lg: "safe center" }, gap: 2, overflowX: "auto", pb: 2, scrollbarWidth: "thin" }}>
              {trendingProducts.map((product) => (
                <ShopProductCard key={product.id} product={product} trending onAdd={handleAddProduct} adding={addingProductId === product.id} />
              ))}
            </Box>
          </Box>
        )}

        <Box id="browse-products" component="section" aria-labelledby="browse-products-heading" sx={{ scrollMarginTop: 24 }}>
          <Typography id="browse-products-heading" component="h2" variant="h5" tabIndex={-1} sx={{ fontWeight: 800, mb: 3, scrollMarginTop: 100 }}>
            {shopContent.catalogTitle || DEFAULT_SHOP_CONTENT.catalogTitle}
          </Typography>
          <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ mb: 3 }}>
            <TextField select label="Category" value={category} onChange={(event) => updateFilters({ ...baseFilters, category: event.target.value })} size="small" sx={{ minWidth: 160 }}>
              <MenuItem value="">All categories</MenuItem>
              {categoryOptions.map((value) => <MenuItem key={value} value={value}>{value}</MenuItem>)}
            </TextField>
            <TextField select label="Sort by" value={sort} onChange={(event) => updateFilters({ ...baseFilters, sort: event.target.value })} size="small" sx={{ minWidth: 160 }}>
              <MenuItem value="newest">Newest first</MenuItem>
              <MenuItem value="oldest">Oldest first</MenuItem>
            </TextField>
          </Stack>
          <Box aria-busy={catalog.status === "loading"}>
            {catalog.status === "loading" ? (
              <ProductGridSkeleton count={8} cardHeight={500} imageHeight={220} columns={3} gridSpacing={3} />
            ) : catalog.status === "error" ? (
              <Stack spacing={1.5} alignItems="flex-start">
                <Alert severity="error">We could not load the catalog. Your search is still here.</Alert>
                <Button type="button" variant="outlined" onClick={() => setCatalogAttempt((attempt) => attempt + 1)}>Try again</Button>
              </Stack>
            ) : catalog.page.products.length === 0 ? (
              <Stack spacing={1.5} alignItems="flex-start">
                <Typography role="status" color="text.secondary">{shopContent.emptyMessage || DEFAULT_SHOP_CONTENT.emptyMessage}</Typography>
                {(after || before) && paginationLink("First page")}
              </Stack>
            ) : (
              <>
                <Grid container spacing={3} justifyContent="center">
                  {catalog.page.products.map((product) => (
                    <Grid key={product.id} size={{ xs: 12, sm: 6, md: 4 }}>
                      <ShopProductCard product={product} onAdd={handleAddProduct} adding={addingProductId === product.id} />
                    </Grid>
                  ))}
                </Grid>
                {(catalog.page.previousCursor || catalog.page.nextCursor) && (
                  <Stack component="nav" aria-label="Catalog pages" direction="row" spacing={1.5} justifyContent="center" sx={{ mt: 4 }}>
                    {catalog.page.previousCursor && paginationLink("Previous page", { before: catalog.page.previousCursor })}
                    {catalog.page.nextCursor && paginationLink("Next page", { after: catalog.page.nextCursor })}
                  </Stack>
                )}
              </>
            )}
          </Box>
        </Box>
      </Container>
    </Box>
  );
}
