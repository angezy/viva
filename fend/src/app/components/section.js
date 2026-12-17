"use client";
import { useEffect, useState } from "react";
import {
  Box,
  Button,
  Card,
  CardContent,
  CardMedia,
  Chip,
  Divider,
  Grid,
  IconButton,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import EditIcon from "@mui/icons-material/Edit";
import HomeProductGrid from "./HomeProductGrid";
import ResponsiveImage from "./ResponsiveImage";
import bundledHome from "../../../data/home.json";
import homeHeroAsset from "../lib/homeHeroAsset.json";
import ResumeShoppingSection from "./ResumeShoppingSection";
import CustomerReviewsSection from "./CustomerReviewsSection";
import { ProductGridSkeleton } from "./LoadingSkeletons";
import { catalogQuery, fetchCatalog } from "../lib/shopCatalog.mjs";

const FALLBACK = bundledHome;

export default function HeroSection({ initialContent = null, onEdit = {}, catalog, resumeShopping }) {
  const [content, setContent] = useState(null);
  const [productsFromDb, setProductsFromDb] = useState(null);
  const [productsLoading, setProductsLoading] = useState(true);

  // Fetch when no content provided (public site)
  useEffect(() => {
    if (initialContent) return;
    let mounted = true;
    fetch("/api/dashboard/home")
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((data) => {
        if (mounted) setContent(data);
      })
      .catch(() => {
        if (mounted) setContent(FALLBACK);
      });
    return () => {
      mounted = false;
    };
  }, [initialContent]);

  // The homepage displays one set of catalog cards.
  useEffect(() => {
    if (catalog) return;
    const controller = new AbortController();
    fetchCatalog(catalogQuery({ limit: 8 }), controller.signal)
      .then(({ products }) => {
        if (!controller.signal.aborted) setProductsFromDb(products);
      })
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) setProductsLoading(false);
      });
    return () => controller.abort();
  }, [catalog]);

  const data = initialContent || content || FALLBACK;
  const heroCards = Array.isArray(data.heroCards) && data.heroCards.length ? data.heroCards : FALLBACK.heroCards;
  const trainingBlock = data.trainingBlock || FALLBACK.trainingBlock;
  const productsSource = Array.isArray(productsFromDb) && productsFromDb.length ? productsFromDb : data.products;
  const products = Array.isArray(productsSource) && productsSource.length ? productsSource : FALLBACK.products;
  const actionShotsRaw = Array.isArray(data.actionShots) && data.actionShots.length ? data.actionShots : FALLBACK.actionShots;
  const actionShots = actionShotsRaw.map((item, idx) => {
    if (typeof item === "string") {
      const isVideo = item.endsWith(".mp4") || item.endsWith(".webm");
      return isVideo
        ? { video: item, poster: "", alt: `Action ${idx + 1}` }
        : { src: item, alt: `Action shot ${idx + 1}` };
    }
    return item;
  });
  const features = Array.isArray(data.features) && data.features.length ? data.features : FALLBACK.features;
  const welcome = data.welcome || FALLBACK.welcome;
  const productsSection = { ...FALLBACK.productsSection, ...(data.productsSection || {}) };
  const firstCard = heroCards[0] || FALLBACK.heroCards[0];
  const heroVariants = Object.values(homeHeroAsset).find((asset) => asset.path === firstCard.image);
  const secondCard = heroCards[1] || FALLBACK.heroCards[1];
  const highlights = Array.isArray(secondCard?.highlights) ? secondCard.highlights : [];

  const renderEditButton = (key) =>
    onEdit[key] ? (
      <IconButton
        size="small"
        onClick={onEdit[key]}
        sx={{
          position: "absolute",
          top: 8,
          right: 8,
          bgcolor: "rgba(0,0,0,0.5)",
          color: "white",
          "&:hover": { bgcolor: "rgba(0,0,0,0.7)" },
          zIndex: 2,
        }}
      >
        <EditIcon fontSize="small" />
      </IconButton>
    ) : null;

  return (
    <Box
      sx={{
        bgcolor: "var(--color-background)",
        color: "var(--color-text-primary)",
        minHeight: "100vh",
        fontFamily: "var(--site-font-family, 'Space Grotesk','Segoe UI',sans-serif)",
      }}
    >
      <Box
        sx={{
          maxWidth: 1200,
          mx: "auto",
          px: { xs: 2, md: 4 },
          pt: 6,
          mb: 3,
          bgcolor: "var(--color-primary)",
          color: "white",
          borderRadius: 2,
          py: 1.5,
          textAlign: "center",
          fontWeight: 700,
          letterSpacing: 1,
          position: "relative",
        }}
      >
        {renderEditButton("banner")}
        {data.bannerText || FALLBACK.bannerText}
      </Box>

      <Grid
        container
        spacing={3}
        sx={{
          maxWidth: 1200,
          mx: "auto",
          px: { xs: 2, md: 4 },
          mb: 3,
          textAlign: "center",
          justifyContent: "center",
          alignItems: "stretch",
          flexWrap: "wrap",
        }}
      >
          <Grid
            sx={{ display: "flex", justifyContent: "center" }}
            size={{
              xs: 12,
              md: 6
            }}>
            <Card
              sx={{
                height: "100%",
                borderRadius: 3,
                bgcolor: "#ffffff",
                border: "1px solid var(--color-border)",
                overflow: "hidden",
                position: "relative",
              }}
            >
              {renderEditButton("hero1")}
              <ResponsiveImage
                src={firstCard.image}
                alt={firstCard.alt || firstCard.title}
                variants={heroVariants}
                sizes="(min-width: 1200px) 556px, (min-width: 900px) 47vw, calc(100vw - 32px)"
                width={heroVariants?.width}
                height={320}
                fetchPriority="high"
                loading="eager"
                style={{ display: "block", width: "100%", height: 320, objectFit: "cover" }}
              />
              <CardContent>
                <Typography variant="overline" sx={{ color: "var(--color-primary)" }}>
                  {firstCard.subtitle}
                </Typography>
                <Typography variant="h5" sx={{ fontWeight: 800 }}>
                  {firstCard.title}
                </Typography>
              </CardContent>
            </Card>
          </Grid>

          <Grid
            sx={{ display: "flex", justifyContent: "center" }}
            size={{
              xs: 12,
              md: 6
            }}>
            <Card
              sx={{
                height: "100%",
                borderRadius: 3,
                bgcolor: "var(--color-surface-muted)",
                border: "1px solid var(--color-border)",
                p: 3,
                display: "flex",
                flexDirection: "column",
                gap: 2,
                position: "relative",
              }}
            >
              {renderEditButton("hero2")}
              <Chip
                label="Limited Release"
                color="primary"
                sx={{ alignSelf: "flex-start", fontWeight: 700 }}
              />
              <Typography variant="h4" sx={{ fontWeight: 800 }}>
                {secondCard.title}
              </Typography>
              <Typography color="var(--color-text-secondary)">
                {secondCard.subtitle}
              </Typography>
              <Stack spacing={1}>
                {highlights.map((line) => (
                  <Typography
                    key={line}
                    variant="body2"
                    sx={{ color: "var(--color-text-secondary)" }}
                  >
                    • {line}
                  </Typography>
                ))}
              </Stack>
              <Button
                variant="contained"
                size="large"
                sx={{
                  mt: "auto",
                  bgcolor: "var(--color-primary)",
                  fontWeight: 700,
                  textTransform: "none",
                  borderRadius: 2,
                  ":hover": { bgcolor: "var(--color-primary-dark)" },
                }}
              >
                {secondCard.cta || "Shop now"}
              </Button>
            </Card>
          </Grid>
        </Grid>

      <Box sx={{ maxWidth: 1200, mx: "auto", px: { xs: 2, md: 4 }, pb: 6 }}>
        {resumeShopping ?? <ResumeShoppingSection products={products} />}

        <Box sx={{ my: 4 }}>
          <Card
            sx={{
              borderRadius: 3,
              overflow: "hidden",
              display: "grid",
              gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" },
              border: "1px solid var(--color-border)",
              bgcolor: "#ffffff",
              position: "relative",
            }}
          >
            {renderEditButton("training")}
            <CardMedia
              component="img"
                loading="lazy"
                decoding="async"
                image={trainingBlock.image}
                alt={trainingBlock.alt || "Training"}
                sx={{ height: { xs: 260, md: "100%" }, objectFit: "cover" }}
              />
            <CardContent sx={{ p: { xs: 3, md: 4 } }}>
              <Typography
                variant="h5"
                sx={{ fontWeight: 900, mb: 1, color: "var(--color-primary)" }}
              >
                {trainingBlock.title}
              </Typography>
              <Typography sx={{ color: "var(--color-text-secondary)" }}>
                {trainingBlock.copy}
              </Typography>
              <Button
                variant="contained"
                size="large"
                sx={{
                  mt: 3,
                  bgcolor: "var(--color-primary)",
                  borderRadius: 2,
                  textTransform: "none",
                  ":hover": { bgcolor: "var(--color-primary-dark)" },
                }}
              >
                {trainingBlock.cta || "See specs"}
              </Button>
            </CardContent>
          </Card>
        </Box>

        <Box
          sx={{
            bgcolor: "var(--color-accent-soft)",
            borderRadius: 3,
            px: 3,
            py: 2,
            border: "1px solid var(--color-border)",
            textAlign: "center",
            mb: 3,
            position: "relative",
          }}
        >
          {renderEditButton("products")}
          <Typography variant="body2" color="var(--color-text-secondary)">
            {productsSection.announcement}
          </Typography>
        </Box>

        <Box sx={{ mb: 5, position: "relative" }}>
          {renderEditButton("products")}
          <Typography variant="h6" sx={{ fontWeight: 800, mb: 2 }}>
            {productsSection.title}
          </Typography>
          {catalog ?? (productsLoading ? (
            <ProductGridSkeleton count={4} columns={4} gridSpacing={2} />
          ) : <HomeProductGrid products={products} fromCatalog={productsSource === productsFromDb} />)}
        </Box>

        <Box sx={{ mb: 5 }}>
          <Typography
            variant="h6"
            sx={{ fontWeight: 800, mb: 2, textAlign: "center" }}
          >
            See Action...
          </Typography>
          <Grid container spacing={2} justifyContent="center">
            {actionShots.map((shot, idx) => {
              const isVideo = !!shot.video || (shot.src && (shot.src.endsWith(".mp4") || shot.src.endsWith(".webm")));
              return (
                <Grid
                  key={`${shot.video || shot.src || "action"}-${idx}`}
                  sx={{ display: "flex", justifyContent: "center" }}
                  size={{
                    xs: 12,
                    sm: 6,
                    md: 3
                  }}>
                  <Box
                    sx={{
                      height: 220,
                      width: "100%",
                      maxWidth: 250,
                      mx: "auto",
                      position: "relative",
                      borderRadius: 2,
                      overflow: "hidden",
                      border: "1px solid var(--color-border)",
                      bgcolor: "#ffffff",
                    }}
                  >
                    {idx === 0 && renderEditButton("actionShots")}
                    {isVideo ? (
                      <Box
                        component="video"
                        src={shot.video || shot.src}
                        poster={shot.poster || undefined}
                        preload="none"
                        muted
                        loop
                        controls
                        playsInline
                        sx={{
                          width: "100%",
                          height: "100%",
                          objectFit: "cover",
                          display: "block",
                          backgroundColor: "black",
                        }}
                        aria-label={shot.alt || `Action video ${idx + 1}`}
                      />
                    ) : (
                      <Box
                        component="img"
                        src={shot.src}
                        loading="lazy"
                        decoding="async"
                        alt={shot.alt || `Action ${idx + 1}`}
                        sx={{
                          width: "100%",
                          height: "100%",
                          objectFit: "cover",
                          display: "block",
                        }}
                      />
                    )}
                    {!isVideo && (
                      <Box
                        sx={{
                          position: "absolute",
                          inset: 0,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          bgcolor: "rgba(0,0,0,0.25)",
                          color: "white",
                        }}
                      >
                        <PlayArrowIcon />
                      </Box>
                    )}
                  </Box>
                </Grid>
              );
            })}
          </Grid>
        </Box>

        <Grid container spacing={3} alignItems="stretch" justifyContent="center" sx={{ mb: 4 }}>
          <Grid
            sx={{ display: "flex", justifyContent: "center" }}
            size={{
              xs: 12,
              md: 12
            }}>
            <Card
              sx={{
                height: "100%",
                borderRadius: 3,
                border: "1px solid var(--color-border)",
                overflow: "hidden",
                display: "grid",
                gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" },
                position: "relative",
              }}
            >
              {renderEditButton("welcome")}
              <Box sx={{ position: "relative" }}>
                <CardMedia
                  component="img"
                  image={welcome.image}
                  loading="lazy"
                  decoding="async"
                  alt={welcome.alt || "Welcome"}
                  sx={{ height: "100%", objectFit: "cover" }}
                />
              </Box>
              <CardContent sx={{ p: 3, bgcolor: "var(--color-primary)" }}>
                <Typography variant="h6" sx={{ fontWeight: 800, mb: 1 }}>
                  {welcome.headline || "Welcome to"}
                </Typography>
                <Typography variant="h5" sx={{ fontWeight: 900, mb: 2 }}>
                  {welcome.title}
                </Typography>
                <Typography sx={{ color: "#ffffff", mb: 2 }}>
                  {welcome.copy}
                </Typography>
                <Button
                  variant="contained"
                  sx={{
                    bgcolor: "var(--color-accent)",
                    borderRadius: 2,
                    textTransform: "none",
                    ":hover": { bgcolor: "var(--color-accent-dark)" },
                  }}
                >
                  {welcome.cta || "Join Now"}
                </Button>
              </CardContent>
            </Card>
          </Grid>
        </Grid>

        <Box
          sx={{
            bgcolor: "var(--color-primary)",
            borderRadius: 3,
            p: 3,
            mb: 5,
            border: "1px solid rgba(255,255,255,0.1)",
            position: "relative",
          }}
        >
          {renderEditButton("features")}
          <Typography
            variant="h6"
            sx={{ fontWeight: 900, textAlign: "center", mb: 2 }}
          >
            Train Better. Shop Smarter.
          </Typography>
          <Grid container spacing={2} justifyContent="center">
            {features.map((item) => (
              <Grid
                key={item.title}
                sx={{ display: "flex", justifyContent: "center" }}
                size={{
                  xs: 12,
                  sm: 6,
                  md: 3
                }}>
                <Card
                  sx={{
                    borderRadius: 2,
                    bgcolor: "rgba(15,23,42,0.2)",
                    height: "100%",
                    border: "1px solid rgba(255,255,255,0.15)",
                  }}
                >
                  <CardContent>
                    <Typography sx={{ fontWeight: 800 }}>
                      {item.title}
                    </Typography>
                    <Typography sx={{ color: "rgba(255,255,255,0.85)" }}>
                      {item.copy}
                    </Typography>
                  </CardContent>
                </Card>
              </Grid>
            ))}
          </Grid>
        </Box>

        <CustomerReviewsSection />

        {/* Footer section removed per request */}
      </Box>
    </Box>
  );
}
