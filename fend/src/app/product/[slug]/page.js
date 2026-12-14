"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  Alert,
  Box,
  Breadcrumbs,
  Button,
  Card,
  CardContent,
  Chip,
  Container,
  Divider,
  Grid,
  IconButton,
  MenuItem,
  Radio,
  RadioGroup,
  Skeleton,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { Country } from "country-state-city";
import {
  AddRounded,
  ArrowForwardRounded,
  CheckCircleRounded,
  FavoriteBorderRounded,
  FavoriteRounded,
  KeyboardArrowRightRounded,
  LocalShippingOutlined,
  LockOutlined,
  RemoveRounded,
  ReplayRounded,
  SecurityRounded,
  ShareRounded,
  StarBorderRounded,
  StarRounded,
} from "@mui/icons-material";
import { addToCart, estimateCartShipping, fetchSavedProducts, removeSavedProduct, saveProduct } from "../../lib/apiClient";
import { readCheckoutState, updateCheckoutState } from "../../checkout/components/checkoutState";
import { showCartAddedToast } from "../../components/CartAddedToast";
import { hideSupplierBranding } from "../../lib/customerFacingText";
import { toast } from "../../lib/notifications";
import { rememberProduct } from "../../lib/recentProducts";
import ProductGallery, { ProductGallerySkeleton, ProductPhoto } from "./ProductGallery";

const galleryColumnSx = {
  // The fixed desktop header takes 163px, with a gap below it.
  "--product-gallery-sticky-top": "177px",
  position: { md: "sticky" },
  top: { md: "var(--product-gallery-sticky-top)" },
};

const galleryActionSx = {
  width: 44,
  height: 44,
  border: "1px solid var(--color-border)",
  "&.Mui-focusVisible": { outline: "2px solid var(--color-primary)", outlineOffset: -2 },
};

function slugify(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function normalizeSlug(value) {
  return String(value || "")
    .trim()
    .replace(/^\/product\//, "")
    .replace(/^\//, "")
    .replace(/\/$/, "")
    .toLowerCase();
}

function getProductSlug(product) {
  const explicitSlug = product.slug || product.Slug || product.handle || product.Handle;
  return normalizeSlug(explicitSlug || slugify(product.name || product.Name || product.title));
}

function getImageValue(value) {
  const raw = typeof value === "string" ? value : value?.url || value?.imageUrl || value?.src || value?.path;
  const image = typeof raw === "string" ? raw.trim() : "";
  return image.startsWith("uploads/") ? `/${image}` : image;
}

function normalizeProductVariants(value) {
  const list = Array.isArray(value) ? value : [];
  return [...new Map(list.map((variant, index) => {
    if (!variant || typeof variant !== "object") return null;
    const image = getImageValue(variant.image || variant.imageUrl || variant.variantImage || variant.variantImageUrl);
    const id = String(variant.id ?? variant.vid ?? variant.variantId ?? variant.sku ?? index).trim();
    const sku = String(variant.sku ?? variant.variantSku ?? variant.productSku ?? id).trim();
    const name = String(variant.name ?? variant.title ?? variant.variantName ?? variant.variantNameEn ?? sku ?? `Variant ${index + 1}`).trim();
    const numericPrice = Number(variant.price ?? variant.salePrice ?? variant.shopPrice);
    const numericStock = Number(variant.stock ?? variant.quantity ?? variant.inventory);
    return [id || sku || String(index), {
      id: id || sku || String(index),
      sku,
      name,
      image,
      price: Number.isFinite(numericPrice) ? numericPrice : null,
      stock: Number.isFinite(numericStock) ? numericStock : null,
    }];
  }).filter(Boolean))].map(([, variant]) => variant);
}

function formatMoney(value, currency = "USD") {
  const amount = Number(value) || 0;
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amount);
  } catch (_error) {
    return `$${amount.toFixed(2)}`;
  }
}

function deliveryWindow(value) {
  const window = String(value || "").trim();
  return /^\d+\s*[-–]\s*\d+$/.test(window) ? `${window.replace(/\s*-\s*/, "–")} business days` : window || "Delivery estimate available";
}

function normalizeProductComments(value) {
  const list = Array.isArray(value) ? value : Array.isArray(value?.list) ? value.list : [];

  return list
    .filter((entry) => entry && typeof entry === "object")
    .map((entry, index) => {
      const rawImages = entry.images ?? entry.commentUrls ?? entry.imageList ?? [];
      const images = (Array.isArray(rawImages) ? rawImages : [rawImages])
        .map(getImageValue)
        .filter(Boolean);
      const rating = Number(entry.rating ?? entry.score ?? entry.star ?? entry.stars);

      return {
        id: String(entry.id ?? entry.commentId ?? `comment-${index}`),
        author: String(entry.author ?? entry.commentUser ?? entry.userName ?? entry.username ?? "Verified customer").trim() || "Verified customer",
        text: String(entry.text ?? entry.comment ?? entry.content ?? entry.message ?? "").trim(),
        rating: Number.isFinite(rating) ? Math.max(0, Math.min(5, rating)) : null,
        date: String(entry.date ?? entry.commentDate ?? entry.createdAt ?? entry.createTime ?? "").trim(),
        countryCode: String(entry.countryCode ?? entry.country ?? "").trim(),
        flagIconUrl: getImageValue(entry.flagIconUrl ?? entry.flagUrl),
        images: [...new Set(images)],
      };
    })
    .filter((entry) => entry.text || entry.images.length);
}

function formatReviewDate(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString();
}

function ProductReviewList({ reviews, emptyMessage, heading }) {
  if (!reviews.length) {
    return <Typography sx={{ color: "var(--color-text-secondary)", lineHeight: 1.8 }}>{emptyMessage}</Typography>;
  }

  return (
    <Stack spacing={2.5} sx={{ maxWidth: 900 }}>
      <Typography component="h2" sx={{ fontSize: 21, fontWeight: 900, letterSpacing: "-0.02em" }}>{heading}</Typography>
      {reviews.map((review) => {
        const meta = [review.countryCode, formatReviewDate(review.date)].filter(Boolean).join(" · ");
        return (
          <Box key={review.id} sx={{ pb: 2.5, borderBottom: "1px solid var(--color-border)" }}>
            <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={2}>
              <Stack direction="row" spacing={1} alignItems="center">
                {review.flagIconUrl && <Box component="img" src={review.flagIconUrl} alt={review.countryCode ? `${review.countryCode} flag` : ""} sx={{ width: 18, height: 13, objectFit: "cover", borderRadius: 0.5 }} />}
                <Typography sx={{ fontWeight: 850 }}>{review.author}</Typography>
              </Stack>
              {review.rating !== null && (
                <Stack direction="row" spacing={0.1} aria-label={`${review.rating} out of 5 stars`}>
                  {[1, 2, 3, 4, 5].map((star) => star <= Math.round(review.rating)
                    ? <StarRounded key={star} sx={{ color: "var(--color-accent)", fontSize: 18 }} />
                    : <StarBorderRounded key={star} sx={{ color: "var(--color-text-secondary)", fontSize: 18 }} />)}
                </Stack>
              )}
            </Stack>
            {meta && <Typography sx={{ mt: 0.35, color: "var(--color-text-secondary)", fontSize: 13 }}>{meta}</Typography>}
            {review.text && <Typography sx={{ mt: 1.15, color: "var(--color-text-secondary)", lineHeight: 1.75, whiteSpace: "pre-line" }}>{review.text}</Typography>}
            {review.images.length > 0 && (
              <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" sx={{ mt: 1.5 }}>
                {review.images.map((image, index) => <Box key={`${review.id}-${image}`} component="img" src={image} alt={`Review photo ${index + 1}`} loading="lazy" sx={{ width: 76, height: 76, borderRadius: 1.5, border: "1px solid var(--color-border)", objectFit: "cover" }} />)}
              </Stack>
            )}
          </Box>
        );
      })}
    </Stack>
  );
}

function normalizeProduct(product = {}) {
  const title = hideSupplierBranding(product.name || product.Name || product.title, "Untitled product");
  const rawImages = Array.isArray(product.images) ? product.images : [];
  const images = [
    product.img,
    product.Img,
    product.IMG,
    product.image,
    product.imageUrl,
    product.imageURL,
    ...rawImages,
  ]
    .map(getImageValue)
    .filter(Boolean);
  const uniqueImages = [...new Set(images)];
  const variants = normalizeProductVariants(product.variants || product.Variants);
  const rawPrice = product.price ?? product.Price ?? 0;
  const rawCompareAtPrice = product.compareAtPrice ?? product.CompareAtPrice ?? product.originalPrice ?? product.OriginalPrice;
  const rawStock = product.stock ?? product.Stock ?? product.quantity ?? product.Quantity;
  const numericPrice = Number(rawPrice);
  const numericCompareAtPrice = Number(rawCompareAtPrice);
  const numericStock = rawStock === undefined || rawStock === null || rawStock === "" ? null : Number(rawStock);
  const price = Number.isFinite(numericPrice) ? numericPrice : 0;
  const buyerReviews = normalizeProductComments(product.buyerReviews ?? product.BuyerReviews ?? product.productComments);
  const reportedBuyerReviewTotal = Number(product.buyerReviewTotal ?? product.BuyerReviewTotal ?? product.reviewTotal);

  return {
    id: product.id ?? product.PID ?? product.ProductId ?? product.productId ?? title,
    slug: getProductSlug(product),
    title,
    description: hideSupplierBranding(product.description || product.Description, "No description available."),
    category: product.category || product.Category || "",
    brand: hideSupplierBranding(product.brand || product.Brand, "Weluxo"),
    price,
    salePrice: Number.isFinite(Number(product.salePrice ?? product.SalePrice)) ? Number(product.salePrice ?? product.SalePrice) : price,
    compareAtPrice: Number.isFinite(numericCompareAtPrice) && numericCompareAtPrice > price ? numericCompareAtPrice : null,
    currency: product.currency || product.Currency || "USD",
    sku: product.sku || product.SKU || product.ProductCode || "",
    stock: Number.isFinite(numericStock) ? numericStock : null,
    isTrending: Boolean(product.isTrending ?? product.IsTrending ?? product.trending ?? product.Trending),
    alt: hideSupplierBranding(product.alt || product.Alt, title),
    address: product.address || product.Address || "",
    images: uniqueImages,
    variants,
    isCjProduct: Boolean(product.isCjProduct ?? product.IsCjProduct ?? product.cjPid ?? product.CjPid),
    buyerReviews,
    buyerReviewTotal: Number.isFinite(reportedBuyerReviewTotal) ? Math.max(buyerReviews.length, reportedBuyerReviewTotal) : buyerReviews.length,
  };
}

function ProductLoading() {
  const skeletonColor = "#eee8df";
  const panelSx = {
    bgcolor: "var(--color-surface)",
    border: "1px solid var(--color-border)",
    borderRadius: 3,
  };

  return (
    <Box
      component="main"
      aria-busy="true"
      aria-label="Loading product details"
      sx={{ backgroundColor: "var(--color-background)", minHeight: "100vh", color: "var(--color-text-primary)", py: { xs: 3, md: 5 } }}
    >
      <Container maxWidth="xl" sx={{ px: { xs: 2.5, sm: 4, lg: 6 } }}>
        <Skeleton variant="text" width={180} height={20} sx={{ bgcolor: skeletonColor, mb: { xs: 3, md: 4 } }} />
        <Grid container spacing={{ xs: 3, md: 5 }} alignItems="flex-start">
          <Grid size={{ xs: 12, md: 7 }} sx={galleryColumnSx}>
            <ProductGallerySkeleton color={skeletonColor} />
          </Grid>
          <Grid
            size={{
              xs: 12,
              md: 5
            }}>
            <Stack spacing={2.5}>
              <Stack direction="row" spacing={1}>
                <Skeleton variant="rounded" width={84} height={24} sx={{ bgcolor: skeletonColor, borderRadius: 999 }} />
                <Skeleton variant="rounded" width={68} height={24} sx={{ bgcolor: skeletonColor, borderRadius: 999 }} />
              </Stack>
              <Box>
                <Skeleton variant="text" height={48} sx={{ bgcolor: skeletonColor }} />
                <Skeleton variant="text" width="68%" height={48} sx={{ bgcolor: skeletonColor }} />
              </Box>
              <Skeleton variant="text" width="34%" height={36} sx={{ bgcolor: skeletonColor }} />
              <Box>
                <Skeleton variant="text" height={20} sx={{ bgcolor: skeletonColor }} />
                <Skeleton variant="text" height={20} sx={{ bgcolor: skeletonColor }} />
                <Skeleton variant="text" width="82%" height={20} sx={{ bgcolor: skeletonColor }} />
              </Box>
              <Box sx={{ ...panelSx, p: { xs: 2, md: 2.5 } }}>
                <Stack spacing={1.25}>
                  <Stack direction="row" justifyContent="space-between">
                    <Skeleton variant="text" width={105} sx={{ bgcolor: skeletonColor }} />
                    <Skeleton variant="text" width={85} sx={{ bgcolor: skeletonColor }} />
                  </Stack>
                  <Divider sx={{ borderColor: "var(--color-border)", my: 0.75 }} />
                  <Stack direction="row" spacing={1.5}>
                    <Skeleton variant="rounded" width={40} height={40} sx={{ bgcolor: skeletonColor, borderRadius: 1.5 }} />
                    <Skeleton variant="rounded" width={40} height={40} sx={{ bgcolor: skeletonColor, borderRadius: 1.5 }} />
                    <Skeleton variant="rounded" height={40} sx={{ flex: 1, bgcolor: skeletonColor, borderRadius: 999 }} />
                  </Stack>
                </Stack>
              </Box>
            </Stack>
          </Grid>
        </Grid>

        <Box sx={{ mt: { xs: 6, md: 8 } }}>
          <Skeleton variant="text" width={210} height={34} sx={{ bgcolor: skeletonColor }} />
          <Grid container spacing={3} sx={{ mt: 0.5 }}>
            {[0, 1, 2, 3].map((item) => (
              <Grid
                key={item}
                size={{
                  xs: 12,
                  sm: 6,
                  md: 3
                }}>
                <Box sx={{ ...panelSx, overflow: "hidden" }}>
                  <Skeleton variant="rectangular" height={160} sx={{ bgcolor: skeletonColor }} />
                  <Box sx={{ p: 2 }}>
                    <Skeleton variant="text" height={28} sx={{ bgcolor: skeletonColor }} />
                    <Skeleton variant="text" width="36%" sx={{ bgcolor: skeletonColor }} />
                  </Box>
                </Box>
              </Grid>
            ))}
          </Grid>
        </Box>
      </Container>
    </Box>
  );
}

function ProductNotFound({ error }) {
  return (
    <Container sx={{ py: 8 }}>
      <Card sx={{ p: 4, borderRadius: 4 }}>
        <Typography variant="h4" sx={{ fontWeight: 800, mb: 1 }}>
          Product not found
        </Typography>
        <Typography color="text.secondary" sx={{ mb: 3 }}>
          {error || "This product may have been removed or the link may be out of date."}
        </Typography>
        <Button component={Link} href="/shop" variant="contained" sx={{ borderRadius: 999 }}>
          Back to shop
        </Button>
      </Card>
    </Container>
  );
}

export default function ProductPage() {
  const router = useRouter();
  const params = useParams();
  const requestedSlug = Array.isArray(params?.slug) ? params.slug[0] : params?.slug;
  const normalizedRequestedSlug = normalizeSlug(requestedSlug);
  const [catalog, setCatalog] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [selectedVariantId, setSelectedVariantId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [adding, setAdding] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [activeInfoTab, setActiveInfoTab] = useState("details");
  const initialShipping = readCheckoutState().shipping || {};
  const [shippingCountry, setShippingCountry] = useState(initialShipping.country || "US");
  const [shippingPostalCode, setShippingPostalCode] = useState(initialShipping.postalCode || "");
  const [shippingOptions, setShippingOptions] = useState([]);
  const [selectedShippingName, setSelectedShippingName] = useState("");
  const [shippingLoading, setShippingLoading] = useState(false);
  const [shippingError, setShippingError] = useState("");
  const countryOptions = useMemo(() => Country.getAllCountries().map((country) => ({ code: country.isoCode, label: country.name })).sort((a, b) => a.label.localeCompare(b.label)), []);

  useEffect(() => {
    let active = true;

    async function loadProducts() {
      setLoading(true);
      setLoadError("");
      try {
        const response = await fetch("/api/shop", { cache: "no-store" });
        const data = await response.json().catch(() => []);
        if (!response.ok) throw new Error(data?.error || "Unable to load product details.");
        if (active) setCatalog(Array.isArray(data) ? data : []);
      } catch (error) {
        if (active) setLoadError(error.message || "Unable to load product details.");
      } finally {
        if (active) setLoading(false);
      }
    }

    loadProducts();
    return () => {
      active = false;
    };
  }, []);

  const products = useMemo(() => catalog.map(normalizeProduct), [catalog]);
  const product = useMemo(
    () =>
      products.find(
        (item) => item.slug === normalizedRequestedSlug || String(item.id) === String(normalizedRequestedSlug)
      ),
    [normalizedRequestedSlug, products]
  );

  const relatedProducts = useMemo(() => {
    if (!product) return [];
    return products
      .filter((item) => product.category && item.slug !== product.slug && item.category === product.category)
      .slice(0, 4);
  }, [product, products]);

  useEffect(() => {
    queueMicrotask(() => {
      setSelectedVariantId(product?.variants?.[0]?.id || "");
      setQuantity(1);
      setSaved(false);
      setSaving(false);
      setActiveInfoTab("details");
      setShippingOptions([]);
      setSelectedShippingName("");
      setShippingError("");
    });
  }, [product?.slug, product?.variants]);

  useEffect(() => {
    if (product) rememberProduct(product);
  }, [product]);

  useEffect(() => {
    if (!product?.id) return undefined;
    let active = true;
    fetchSavedProducts()
      .then((data) => {
        if (active) setSaved((data.items || []).some((item) => String(item.id) === String(product.id)));
      })
      .catch((error) => {
        if (error.message !== "unauthorized") console.error("Unable to load saved product state", error);
      });
    return () => {
      active = false;
    };
  }, [product?.id]);

  async function handleAddToCart() {
    if (!product || !displayedInStock) return;
    setAdding(true);
    const image = selectedVariant?.image || product.images[0] || "";
    try {
      await addToCart({
        productId: product.id,
        title: product.title,
        variantId: selectedVariant?.id || null,
        sku: displayedSku,
        variantName: selectedVariant?.name || null,
        price: displayedPrice,
        image,
        quantity,
      });
      showCartAddedToast({ title: product.title, image, quantity, variantName: selectedVariant?.name });
    } catch (error) {
      const isUnauthorized = error.message === "unauthorized";
      (isUnauthorized ? toast.info : toast.error)(isUnauthorized ? "Cart session expired" : "Could not add item", {
        description: isUnauthorized ? "Please try adding the item again." : error.message || "Please try again.",
      });
    } finally {
      setAdding(false);
    }
  }

  function invalidateShippingQuote() {
    setShippingOptions([]);
    setSelectedShippingName("");
    setShippingError("");
    const checkout = readCheckoutState();
    if (String(checkout.shipping?.sourceProductId || "") === String(product?.id || "")) {
      updateCheckoutState({ shipping: {
        ...checkout.shipping,
        method: "",
        logisticName: "",
        label: "",
        window: "",
        cost: null,
        fromCountryCode: "",
      } });
    }
  }

  function changeQuantity(amount) {
    setQuantity((value) => Math.max(1, value + amount));
    invalidateShippingQuote();
  }

  function chooseShippingOption(option) {
    const logisticName = option.logisticName || option.method;
    setSelectedShippingName(logisticName);
    const checkout = readCheckoutState();
    updateCheckoutState({ shipping: {
      ...checkout.shipping,
      country: shippingCountry,
      postalCode: shippingPostalCode,
      method: logisticName,
      logisticName,
      label: hideSupplierBranding(option.label || logisticName, "Shipping service"),
      window: option.window || "",
      cost: Number(option.cost) || 0,
      fromCountryCode: option.fromCountryCode || "",
      sourceProductId: String(product.id),
      sourceProductSlug: product.slug,
      sourceProductTitle: product.title,
    } });
  }

  async function handleShippingEstimate(event) {
    event.preventDefault();
    if (!shippingCountry || !shippingPostalCode.trim()) {
      setShippingError("Choose a country and enter a ZIP / postal code.");
      return;
    }
    setShippingLoading(true);
    setShippingError("");
    try {
      const result = await estimateCartShipping({
        productId: product.id,
        quantity,
        country: shippingCountry,
        postalCode: shippingPostalCode,
      });
      const options = Array.isArray(result.estimates) ? result.estimates : [];
      if (!options.length) throw new Error("No delivery service is available for this destination.");
      setShippingOptions(options);
      chooseShippingOption(result.selected || options[0]);
    } catch (error) {
      setShippingOptions([]);
      setSelectedShippingName("");
      setShippingError(error.message || "Unable to calculate shipping for this product.");
    } finally {
      setShippingLoading(false);
    }
  }

  async function handleToggleSaved() {
    if (!product || saving) return;
    setSaving(true);
    try {
      if (saved) {
        await removeSavedProduct(product.id);
        setSaved(false);
        toast.success("Removed from saved products", { description: `${product.title} is no longer saved.` });
      } else {
        await saveProduct(product.id);
        setSaved(true);
        toast.success("Saved for later", {
          description: `${product.title} is available from your account dashboard.`,
          action: { label: "View saved", onClick: () => router.push("/account/saved") },
        });
      }
    } catch (error) {
      if (error.message === "unauthorized") {
        toast.info("Sign in to save products", {
          description: "Your saved products are kept with your customer account.",
          action: { label: "Sign in", onClick: () => router.push("/signin") },
        });
      } else {
        toast.error("Could not update saved products", { description: error.message || "Please try again." });
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleShare() {
    const shareData = { title: product?.title, text: product?.description, url: window.location.href };
    try {
      if (navigator.share) {
        await navigator.share(shareData);
        return;
      }
      await navigator.clipboard?.writeText(window.location.href);
      toast.success("Link copied", { description: "The product link is ready to share." });
    } catch (_error) {
      // Sharing can be cancelled by the user; there is nothing else to do.
    }
  }

  if (loading) return <ProductLoading />;
  if (!product) return <ProductNotFound error={loadError} />;

  const selectedVariant = product.variants.find((variant) => variant.id === selectedVariantId) || product.variants[0] || null;
  const displayedPrice = selectedVariant?.price ?? product.price;
  const displayedSku = selectedVariant?.sku || product.sku;
  const displayedStock = selectedVariant?.stock ?? product.stock;
  const displayedInStock = displayedStock === null || displayedStock > 0;
  const hasDiscount = Boolean(product.compareAtPrice && product.compareAtPrice > displayedPrice);
  const discountPercent = hasDiscount ? Math.round(((product.compareAtPrice - displayedPrice) / product.compareAtPrice) * 100) : 0;
  const stockLabel = displayedStock === null ? "In stock" : displayedStock > 0 ? `${displayedStock} available` : "Out of stock";
  const infoTabs = [
    { id: "details", label: "Product details" },
    ...(product.isCjProduct ? [{ id: "buyer-reviews", label: `Buyer reviews (${product.buyerReviewTotal})` }] : []),
    { id: "shipping", label: "Shipping & returns" },
    { id: "care", label: "Care guide" },
  ];

  return (
    <Box component="main" sx={{ backgroundColor: "var(--color-background)", minHeight: "100vh", color: "var(--color-text-primary)", py: { xs: 3, md: 5 } }}>
      <Container maxWidth="xl" sx={{ px: { xs: 2.5, sm: 4, lg: 6 } }}>
        <Breadcrumbs
          separator={<KeyboardArrowRightRounded sx={{ fontSize: 18, color: "var(--color-text-secondary)" }} />}
          sx={{ mb: { xs: 3, md: 4 }, color: "var(--color-text-secondary)", fontSize: 13 }}
        >
          <Link href="/shop">Shop</Link>
          {product.category && <Link href={`/shop?category=${encodeURIComponent(product.category)}`}>{product.category}</Link>}
          <Typography sx={{ color: "var(--color-text-primary)", fontSize: "inherit", fontWeight: 700 }} noWrap>{product.title}</Typography>
        </Breadcrumbs>

        <Grid container spacing={{ xs: 3, md: 5 }} alignItems="flex-start">
          <Grid size={{ xs: 12, md: 7 }} sx={galleryColumnSx}>
            <ProductGallery
              key={`${product.id}:${selectedVariant?.id ?? ""}`}
              images={product.images}
              variantImage={selectedVariant?.image}
              alt={product.alt}
              badges={
                <Stack direction="row" spacing={0.75} useFlexGap flexWrap="wrap" sx={{ pt: 0.5 }}>
                  {product.isTrending && <Chip label="Trending" size="small" sx={{ bgcolor: "var(--color-accent)", color: "#fff", fontWeight: 850 }} />}
                  {hasDiscount && <Chip label={`${discountPercent}% off`} size="small" sx={{ bgcolor: "var(--color-primary)", color: "#fff", fontWeight: 850 }} />}
                </Stack>
              }
              actions={
                <Stack direction="row" spacing={0.75}>
                  <IconButton
                    type="button"
                    onClick={handleToggleSaved}
                    disabled={saving}
                    aria-label={saved ? "Remove from saved products" : "Save product"}
                    aria-pressed={saved}
                    sx={{ ...galleryActionSx, color: saved ? "var(--color-error)" : "var(--color-text-primary)" }}
                  >
                    {saved ? <FavoriteRounded /> : <FavoriteBorderRounded />}
                  </IconButton>
                  <IconButton
                    type="button"
                    onClick={handleShare}
                    aria-label="Share product"
                    sx={{ ...galleryActionSx, color: "var(--color-text-primary)" }}
                  >
                    <ShareRounded />
                  </IconButton>
                </Stack>
              }
            />
          </Grid>

          <Grid
            size={{
              xs: 12,
              md: 5
            }}>
            <Box component="section" aria-labelledby="product-title">
              <Stack spacing={2.5}>
                <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={2}>
                  <Typography sx={{ color: "var(--color-primary)", fontSize: 12, fontWeight: 900, letterSpacing: "0.16em", textTransform: "uppercase" }}>
                    {product.brand || "Weluxo"}
                  </Typography>
                  {displayedSku && <Typography sx={{ color: "var(--color-text-secondary)", fontSize: 11, letterSpacing: "0.04em" }}>SKU {displayedSku}</Typography>}
                </Stack>
                <Typography id="product-title" component="h1" sx={{ maxWidth: 650, fontSize: { xs: "1.8rem", md: "2.45rem" }, fontWeight: 950, letterSpacing: "-0.055em", lineHeight: 1 }}>
                  {product.title}
                </Typography>
                <Stack direction="row" alignItems="center" spacing={1.25} flexWrap="wrap" useFlexGap>
                  {product.category && <Chip label={product.category} size="small" sx={{ bgcolor: "var(--color-accent-soft)", color: "var(--color-accent-dark)", fontWeight: 850 }} />}
                  <Stack direction="row" spacing={0.6} alignItems="center" sx={{ color: "var(--color-text-secondary)", fontSize: 13 }}>
                    <CheckCircleRounded sx={{ fontSize: 17, color: "var(--color-success)" }} />
                    <Typography component="span" sx={{ fontSize: "inherit" }}>Quality checked</Typography>
                  </Stack>
                </Stack>

                <Stack direction="row" alignItems="baseline" spacing={1.5} flexWrap="wrap" useFlexGap>
                  <Typography sx={{ color: "var(--color-primary)", fontSize: { xs: 27, md: 31 }, fontWeight: 950, letterSpacing: "-0.04em" }}>
                    {formatMoney(displayedPrice, product.currency)}
                  </Typography>
                  {hasDiscount && <Typography sx={{ color: "var(--color-text-secondary)", fontSize: 18, textDecoration: "line-through" }}>{formatMoney(product.compareAtPrice, product.currency)}</Typography>}
                  {hasDiscount && <Typography sx={{ color: "var(--color-accent-dark)", fontSize: 13, fontWeight: 850 }}>Save {formatMoney(product.compareAtPrice - displayedPrice, product.currency)}</Typography>}
                </Stack>
                {product.variants.length > 0 && (
                  <Box component="section" aria-labelledby="product-variants-title">
                    <Typography id="product-variants-title" sx={{ mb: 1.1, fontSize: 14, fontWeight: 900 }}>
                      Choose a variant{selectedVariant ? `: ${selectedVariant.name}` : ""}
                    </Typography>
                    <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">
                      {product.variants.slice(0, 1).map((variant) => {
                        const active = variant.id === selectedVariant?.id;
                        return (
                          <Box
                            component="button"
                            type="button"
                            key={variant.id}
                            onClick={() => {
                              setSelectedVariantId(variant.id);
                              invalidateShippingQuote();
                            }}
                            aria-label={`Select ${variant.name}`}
                            aria-pressed={active}
                            sx={{ width: { xs: 66, sm: 76 }, minHeight: 76, p: 0.55, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "space-between", gap: 0.4, border: active ? "2px solid var(--color-primary)" : "1px solid var(--color-border)", borderRadius: 2, bgcolor: "var(--color-surface)", color: "var(--color-text-primary)", cursor: "pointer", overflow: "hidden", transition: "border-color 160ms ease, transform 160ms ease, box-shadow 160ms ease", "&:hover": { transform: "translateY(-2px)", boxShadow: "0 5px 14px rgba(43,43,43,0.12)" } }}
                          >
                            <ProductPhoto src={variant.image || product.images[0]} sx={{ height: 49, borderRadius: 1.2 }} />
                            <Typography sx={{ width: "100%", px: 0.2, fontSize: 10, fontWeight: 800, lineHeight: 1.1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {variant.name}
                            </Typography>
                          </Box>
                        );
                      })}
                    </Stack>
                  </Box>
                )}
                <Typography sx={{ color: "var(--color-text-secondary)", lineHeight: 1.7, fontSize: 14, whiteSpace: "pre-line" }}>
                  {product.description}
                </Typography>

                <Card sx={{ bgcolor: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: 3.5, boxShadow: "0 16px 42px rgba(43,43,43,0.07)" }}>
                  <CardContent sx={{ p: { xs: 2.25, md: 2.75 }, "&:last-child": { pb: { xs: 2.25, md: 2.75 } } }}>
                    <Stack spacing={2}>
                      <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={2}>
                        <Stack direction="row" spacing={1} alignItems="center">
                          <Box sx={{ width: 9, height: 9, borderRadius: "50%", bgcolor: displayedInStock ? "var(--color-success)" : "var(--color-error)", boxShadow: displayedInStock ? "0 0 0 5px rgba(46,139,87,0.12)" : "0 0 0 5px rgba(201,74,74,0.12)" }} />
                          <Typography sx={{ fontWeight: 850 }}>{stockLabel}</Typography>
                        </Stack>
                        {displayedStock !== null && displayedStock > 0 && displayedStock <= 5 && <Typography sx={{ color: "var(--color-accent-dark)", fontSize: 12, fontWeight: 850 }}>Low stock</Typography>}
                      </Stack>
                      {product.address && (
                        <Stack direction="row" spacing={1.25} alignItems="flex-start">
                          <LocalShippingOutlined sx={{ mt: 0.15, color: "var(--color-primary)", fontSize: 19 }} />
                          <Box>
                            <Typography sx={{ fontSize: 13, fontWeight: 800 }}>Ships from {product.address}</Typography>
                            <Typography sx={{ mt: 0.25, color: "var(--color-text-secondary)", fontSize: 12 }}>Delivery options are shown at checkout.</Typography>
                          </Box>
                        </Stack>
                      )}
                      <Divider sx={{ borderColor: "var(--color-border)" }} />
                      <Stack direction={{ xs: "column", sm: "row" }} spacing={1.25}>
                        <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ height: 48, px: 0.5, border: "1px solid var(--color-border)", borderRadius: 999, bgcolor: "var(--color-surface-muted)" }}>
                          <Button type="button" onClick={() => changeQuantity(-1)} disabled={!displayedInStock || quantity <= 1} aria-label="Decrease quantity" sx={{ minWidth: 40, width: 40, height: 40, p: 0, color: "var(--color-text-primary)" }}><RemoveRounded fontSize="small" /></Button>
                          <Typography sx={{ minWidth: 28, textAlign: "center", fontSize: 14, fontWeight: 850 }}>{quantity}</Typography>
                          <Button type="button" onClick={() => changeQuantity(1)} disabled={!displayedInStock} aria-label="Increase quantity" sx={{ minWidth: 40, width: 40, height: 40, p: 0, color: "var(--color-text-primary)" }}><AddRounded fontSize="small" /></Button>
                        </Stack>
                        <Button fullWidth variant="contained" onClick={handleAddToCart} disabled={!displayedInStock || adding} sx={{ minHeight: 48, px: 3, fontSize: 15, borderRadius: 999 }}>
                          {adding ? "Adding to cart..." : displayedInStock ? "Add to cart" : "Out of stock"}
                        </Button>
                      </Stack>
                      {product.isCjProduct && (
                        <Box component="form" onSubmit={handleShippingEstimate} sx={{ p: 1.75, border: "1px solid var(--color-border)", borderRadius: 2.5, bgcolor: "var(--color-surface-muted)" }}>
                          <Stack spacing={1.25}>
                            <Stack direction="row" spacing={1} alignItems="center"><LocalShippingOutlined sx={{ color: "var(--color-primary)", fontSize: 20 }} /><Typography sx={{ fontWeight: 900 }}>Live delivery options</Typography></Stack>
                            <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 1 }}>
                              <TextField select size="small" label="Country" value={shippingCountry} onChange={(event) => { setShippingCountry(event.target.value); invalidateShippingQuote(); }}>
                                {countryOptions.map((country) => <MenuItem key={country.code} value={country.code}>{country.label}</MenuItem>)}
                              </TextField>
                              <TextField size="small" label="ZIP / postal code" value={shippingPostalCode} onChange={(event) => { setShippingPostalCode(event.target.value); invalidateShippingQuote(); }} />
                            </Box>
                            <Button type="submit" variant="outlined" disabled={shippingLoading} sx={{ alignSelf: "flex-start", borderRadius: 999 }}>
                              {shippingLoading ? "Checking..." : "Get live shipping options"}
                            </Button>
                            {shippingError && <Alert severity="error">{shippingError}</Alert>}
                            {!!shippingOptions.length && (
                              <RadioGroup value={selectedShippingName} onChange={(event) => {
                                const option = shippingOptions.find((item) => (item.logisticName || item.method) === event.target.value);
                                if (option) chooseShippingOption(option);
                              }}>
                                {shippingOptions.map((option) => (
                                  <Box key={option.logisticName || option.method} sx={{ display: "flex", alignItems: "center", gap: 1, py: 0.75, borderBottom: "1px solid var(--color-border)" }}>
                                    <Radio value={option.logisticName || option.method} size="small" />
                                    <Box sx={{ flex: 1, minWidth: 0 }}><Typography sx={{ fontSize: 13, fontWeight: 800 }}>{hideSupplierBranding(option.label || option.logisticName, "Shipping service")}</Typography><Typography sx={{ color: "var(--color-text-secondary)", fontSize: 11.5 }}>{deliveryWindow(option.window)}</Typography></Box>
                                    <Typography sx={{ fontSize: 13, fontWeight: 850 }}>{formatMoney(option.cost, option.currency || "USD")}</Typography>
                                  </Box>
                                ))}
                              </RadioGroup>
                            )}
                          </Stack>
                        </Box>
                      )}
                      <Typography sx={{ color: "var(--color-text-secondary)", fontSize: 11.5, textAlign: "center" }}>Taxes and the selected delivery service are confirmed at checkout.</Typography>
                    </Stack>
                  </CardContent>
                </Card>

                <Grid container spacing={1.25}>
                  {[
                    { icon: <SecurityRounded />, title: "Secure payment", copy: "Protected checkout" },
                    { icon: <ReplayRounded />, title: "Easy support", copy: "Here when you need us" },
                    { icon: <LockOutlined />, title: "Order protection", copy: "Carefully packed" },
                  ].map((item) => (
                    <Grid key={item.title} size={4}>
                      <Stack alignItems="center" spacing={0.7} sx={{ height: "100%", px: { xs: 0.25, sm: 1 }, py: 1.25, textAlign: "center", border: "1px solid var(--color-border)", borderRadius: 2.5, bgcolor: "rgba(255,255,255,0.34)" }}>
                        <Box sx={{ color: "var(--color-primary)", lineHeight: 1 }}>{item.icon}</Box>
                        <Typography sx={{ fontSize: { xs: 10, sm: 11 }, fontWeight: 850, lineHeight: 1.2 }}>{item.title}</Typography>
                        <Typography sx={{ display: { xs: "none", sm: "block" }, color: "var(--color-text-secondary)", fontSize: 10.5, lineHeight: 1.2 }}>{item.copy}</Typography>
                      </Stack>
                    </Grid>
                  ))}
                </Grid>
              </Stack>
            </Box>
          </Grid>
        </Grid>

        <Box component="section" aria-label="Product information" sx={{ mt: { xs: 7, md: 10 }, p: { xs: 2, sm: 3, md: 4 }, borderRadius: { xs: 3, md: 4 }, bgcolor: "var(--color-surface)", border: "1px solid var(--color-border)" }}>
          <Stack direction={{ xs: "column", md: "row" }} spacing={{ xs: 0.5, md: 1 }} sx={{ mb: 3, borderBottom: "1px solid var(--color-border)" }}>
            {infoTabs.map((tab) => (
              <Button key={tab.id} type="button" onClick={() => setActiveInfoTab(tab.id)} sx={{ justifyContent: "flex-start", minHeight: 46, px: { xs: 1, md: 1.5 }, borderRadius: 0, color: activeInfoTab === tab.id ? "var(--color-primary)" : "var(--color-text-secondary)", borderBottom: activeInfoTab === tab.id ? "2px solid var(--color-primary)" : "2px solid transparent", fontWeight: 850, "&:hover": { bgcolor: "var(--color-primary-soft)" } }}>
                {tab.label}
              </Button>
            ))}
          </Stack>
          {activeInfoTab === "details" && (
            <Grid container spacing={{ xs: 3, md: 6 }}>
              <Grid
                size={{
                  xs: 12,
                  md: 7
                }}>
                <Typography component="h2" sx={{ fontSize: 21, fontWeight: 900, letterSpacing: "-0.02em", mb: 1.25 }}>Made for your everyday</Typography>
                <Typography sx={{ color: "var(--color-text-secondary)", lineHeight: 1.85, whiteSpace: "pre-line" }}>{product.description}</Typography>
              </Grid>
              <Grid
                size={{
                  xs: 12,
                  md: 5
                }}>
                <Stack spacing={1.25}>
                  {[
                    ...(product.category ? [["Category", product.category]] : []),
                    ["Brand", product.brand],
                    ...(displayedSku ? [["SKU", displayedSku]] : []),
                  ].map(([label, value]) => (
                    <Stack key={label} direction="row" justifyContent="space-between" spacing={2} sx={{ py: 1.25, borderBottom: "1px solid var(--color-border)" }}>
                      <Typography sx={{ color: "var(--color-text-secondary)", fontSize: 13 }}>{label}</Typography>
                      <Typography sx={{ maxWidth: "62%", textAlign: "right", fontSize: 13, fontWeight: 800 }}>{value}</Typography>
                    </Stack>
                  ))}
                </Stack>
              </Grid>
            </Grid>
          )}
          {activeInfoTab === "buyer-reviews" && (
            <Stack spacing={1.25}>
              <ProductReviewList
                heading="Buyer reviews"
                reviews={product.buyerReviews}
                emptyMessage="No buyer reviews are available for this product."
              />
              {product.buyerReviewTotal > product.buyerReviews.length && (
                <Typography sx={{ color: "var(--color-text-secondary)", fontSize: 13 }}>
                  Showing the first {product.buyerReviews.length} of {product.buyerReviewTotal} buyer reviews.
                </Typography>
              )}
            </Stack>
          )}
          {activeInfoTab === "shipping" && (
            <Stack spacing={1.5} sx={{ maxWidth: 760 }}>
              <Typography component="h2" sx={{ fontSize: 21, fontWeight: 900, letterSpacing: "-0.02em" }}>Shipping made simple</Typography>
              <Typography sx={{ color: "var(--color-text-secondary)", lineHeight: 1.85 }}>Your available delivery options and estimated arrival date are shown during checkout based on your destination.</Typography>
              <Stack direction="row" spacing={1.25} alignItems="flex-start"><LocalShippingOutlined sx={{ color: "var(--color-primary)", mt: 0.25 }} /><Typography sx={{ color: "var(--color-text-secondary)", lineHeight: 1.7 }}>Track your order from confirmation through delivery.</Typography></Stack>
              <Button component={Link} href="/shipping-information" endIcon={<ArrowForwardRounded />} sx={{ alignSelf: "flex-start", px: 0, color: "var(--color-primary)" }}>Read shipping information</Button>
            </Stack>
          )}
          {activeInfoTab === "care" && (
            <Stack spacing={1.5} sx={{ maxWidth: 760 }}>
              <Typography component="h2" sx={{ fontSize: 21, fontWeight: 900, letterSpacing: "-0.02em" }}>Keep it in great shape</Typography>
              <Typography sx={{ color: "var(--color-text-secondary)", lineHeight: 1.85 }}>Follow the care instructions supplied with your product and store it in a clean, dry place between uses. If you need help, our support team is ready to assist.</Typography>
              <Button component={Link} href="/contact" endIcon={<ArrowForwardRounded />} sx={{ alignSelf: "flex-start", px: 0, color: "var(--color-primary)" }}>Contact support</Button>
            </Stack>
          )}
        </Box>

        {relatedProducts.length > 0 && (
          <Box component="section" aria-labelledby="related-products-title" sx={{ mt: { xs: 7, md: 10 } }}>
            <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" alignItems={{ sm: "flex-end" }} spacing={1} sx={{ mb: 3 }}>
              <Box>
                <Typography sx={{ color: "var(--color-accent-dark)", fontSize: 12, fontWeight: 900, letterSpacing: "0.15em", textTransform: "uppercase" }}>You may also like</Typography>
                <Typography id="related-products-title" component="h2" sx={{ mt: 0.5, fontSize: { xs: 28, md: 34 }, fontWeight: 950, letterSpacing: "-0.045em" }}>More from {product.category}</Typography>
              </Box>
              <Button component={Link} href={`/shop?category=${encodeURIComponent(product.category)}`} endIcon={<ArrowForwardRounded />} sx={{ alignSelf: { xs: "flex-start", sm: "auto" }, color: "var(--color-primary)" }}>View collection</Button>
            </Stack>
            <Grid container spacing={2.5}>
              {relatedProducts.map((related) => (
                <Grid
                  key={related.id}
                  size={{
                    xs: 12,
                    sm: 6,
                    md: 3
                  }}>
                  <Card component={Link} href={`/product/${related.slug}`} sx={{ height: "100%", display: "flex", flexDirection: "column", bgcolor: "var(--color-surface)", color: "var(--color-text-primary)", border: "1px solid var(--color-border)", borderRadius: 3.5, overflow: "hidden", transition: "transform 180ms ease, box-shadow 180ms ease", "&:hover": { transform: "translateY(-5px)", boxShadow: "0 20px 38px rgba(43,43,43,0.12)" } }}>
                    <Box sx={{ position: "relative", bgcolor: "var(--color-surface-muted)" }}>
                      <ProductPhoto src={related.images[0]} alt={related.alt} sx={{ height: 220 }} />
                      <Box sx={{ position: "absolute", right: 12, bottom: 12, width: 34, height: 34, display: "grid", placeItems: "center", borderRadius: "50%", bgcolor: "rgba(255,255,255,0.92)", color: "var(--color-primary)" }}><ArrowForwardRounded sx={{ fontSize: 18 }} /></Box>
                    </Box>
                    <CardContent sx={{ flex: 1, display: "flex", flexDirection: "column", p: 2.25 }}>
                      <Typography sx={{ color: "var(--color-text-secondary)", fontSize: 11, fontWeight: 850, letterSpacing: "0.08em", textTransform: "uppercase" }}>{related.brand}</Typography>
                      <Typography sx={{ mt: 0.75, fontWeight: 850, lineHeight: 1.3 }}>{related.title}</Typography>
                      <Typography sx={{ mt: "auto", pt: 2, color: "var(--color-primary)", fontSize: 17, fontWeight: 900 }}>{formatMoney(related.price, related.currency)}</Typography>
                    </CardContent>
                  </Card>
                </Grid>
              ))}
            </Grid>
          </Box>
        )}
      </Container>
    </Box>
  );
}
