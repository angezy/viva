import { useEffect, useId, useRef, useState } from "react";
import { Box, Card, Dialog, DialogTitle, IconButton, Skeleton, Stack, Typography } from "@mui/material";
import {
  ChevronLeftRounded,
  ChevronRightRounded,
  CloseRounded,
  PhotoOutlined,
  ZoomInRounded,
} from "@mui/icons-material";

const frameSx = {
  aspectRatio: "1",
  minWidth: 0,
  maxHeight: { md: "calc(100dvh - var(--product-gallery-sticky-top) - 16px)" },
  border: "1px solid var(--color-border)",
  borderRadius: { xs: "16px", md: "22px" },
  bgcolor: "var(--color-surface)",
};

const thumbnailSize = { xs: 60, md: 64 };

const layoutSx = {
  display: "grid",
  gridTemplateColumns: { xs: "minmax(0, 1fr)", md: "72px minmax(0, 1fr)" },
  gap: { xs: 1, md: 1.5 },
};

const railCellSx = { position: "relative", gridArea: { md: "1 / 1" }, minWidth: 0 };

const railSx = {
  display: "flex",
  flexDirection: { xs: "row", md: "column" },
  gap: 1,
  position: { xs: "relative", md: "absolute" },
  inset: 0,
  overflowX: { xs: "auto", md: "hidden" },
  overflowY: { xs: "hidden", md: "auto" },
  scrollbarWidth: "thin",
  pb: { xs: 0.5, md: 0 },
};

const controlSx = {
  width: 44,
  height: 44,
  color: "var(--color-text-primary)",
  "&.Mui-focusVisible": { outline: "2px solid var(--color-primary)", outlineOffset: -2 },
};

export function ProductPhoto({ src, alt = "", eager = false, onError, sx }) {
  const [failedSrc, setFailedSrc] = useState("");

  if (!src || src === failedSrc) {
    return (
      <Stack
        alignItems="center"
        justifyContent="center"
        spacing={0.75}
        role={alt ? "img" : undefined}
        aria-label={alt ? `${alt} (image unavailable)` : undefined}
        aria-hidden={alt ? undefined : true}
        sx={[{ width: "100%", height: "100%", bgcolor: "var(--color-surface-muted)", color: "var(--color-text-secondary)" }, sx]}
      >
        <PhotoOutlined fontSize={alt ? "large" : "small"} />
        {alt && <Typography variant="body2">Image unavailable</Typography>}
      </Stack>
    );
  }

  return (
    <Box
      component="img"
      src={src}
      alt={alt}
      loading={eager ? "eager" : "lazy"}
      fetchPriority={eager ? "high" : undefined}
      decoding="async"
      onError={() => {
        setFailedSrc(src);
        onError?.(src);
      }}
      sx={[{ display: "block", width: "100%", height: "100%", objectFit: "contain" }, sx]}
    />
  );
}

function ImageNavigation({ index, count, onMove }) {
  if (count < 2) return null;

  return (
    <Stack direction="row" alignItems="center" spacing={0.25}>
      <IconButton type="button" aria-label="Previous image" onClick={() => onMove(-1)} sx={controlSx}>
        <ChevronLeftRounded />
      </IconButton>
      <Typography role="status" variant="caption" sx={{ color: "var(--color-text-secondary)", fontWeight: 700, whiteSpace: "nowrap" }}>
        {index + 1} of {count}
      </Typography>
      <IconButton type="button" aria-label="Next image" onClick={() => onMove(1)} sx={controlSx}>
        <ChevronRightRounded />
      </IconButton>
    </Stack>
  );
}

export function ProductGallerySkeleton({ color }) {
  return (
    <Box sx={layoutSx}>
      <Skeleton variant="rounded" sx={{ ...frameSx, gridColumn: { md: 2 }, height: "auto", bgcolor: color }} />
      <Box sx={railCellSx}>
        <Box sx={{ ...railSx, overflow: "hidden" }}>
          {[0, 1, 2, 3].map((item) => (
            <Skeleton key={item} variant="rounded" sx={{ width: thumbnailSize, height: thumbnailSize, flexShrink: 0, bgcolor: color }} />
          ))}
        </Box>
      </Box>
    </Box>
  );
}

export default function ProductGallery({ images, variantImage, alt, badges, actions }) {
  const galleryImages = [...new Set([variantImage, ...images].filter(Boolean))];
  const count = galleryImages.length;
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const [failedImages, setFailedImages] = useState(() => new Set());
  const railRef = useRef(null);
  const dialogTitleId = useId();
  const currentImage = galleryImages[index];
  const displayedImage = failedImages.has(currentImage) ? undefined : currentImage;

  useEffect(() => {
    const rail = railRef.current;
    const thumbnail = rail?.querySelector('[aria-pressed="true"]');
    if (!thumbnail) return;

    const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = thumbnail;
    const left = Math.min(offsetLeft, Math.max(rail.scrollLeft, offsetLeft + offsetWidth - rail.clientWidth));
    const top = Math.min(offsetTop, Math.max(rail.scrollTop, offsetTop + offsetHeight - rail.clientHeight));
    rail.scrollTo({ left, top });
  }, [index]);

  function moveImage(step) {
    setIndex((currentIndex) => (currentIndex + step + count) % count);
  }

  function markImageFailed(src) {
    setFailedImages((previous) => new Set(previous).add(src));
  }

  function handleViewerKeyDown(event) {
    if (count < 2 || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
    event.preventDefault();
    moveImage(event.key === "ArrowLeft" ? -1 : 1);
  }

  return (
    <Box component="section" aria-label="Product gallery" sx={count > 1 ? layoutSx : undefined}>
      <Card
        variant="outlined"
        sx={{
          ...frameSx,
          gridColumn: { md: 2 },
          display: "grid",
          gridTemplateRows: "auto minmax(0, 1fr) auto",
          boxShadow: "0 12px 30px rgba(43,43,43,0.06)",
        }}
      >
        <Stack direction="row" alignItems="flex-start" justifyContent="space-between" spacing={1} sx={{ p: { xs: 1, sm: 1.5 } }}>
          {badges}
          {actions}
        </Stack>
        <Box sx={{ overflow: "hidden", mx: { xs: 1, sm: 1.5 }, p: 0.5, borderRadius: "12px", bgcolor: "var(--color-surface-muted)" }}>
          <ProductPhoto key={currentImage} src={displayedImage} alt={alt} eager onError={markImageFailed} />
        </Box>
        <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ minHeight: 52, px: { xs: 1, sm: 1.5 } }}>
          <Box><ImageNavigation index={index} count={count} onMove={moveImage} /></Box>
          {currentImage && (
            <IconButton
              type="button"
              aria-label="View larger image"
              aria-haspopup="dialog"
              aria-disabled={!displayedImage}
              onClick={() => displayedImage && setOpen(true)}
              sx={{ ...controlSx, "&[aria-disabled='true']": { color: "var(--color-text-secondary)", cursor: "default" } }}
            >
              <ZoomInRounded />
            </IconButton>
          )}
        </Stack>
      </Card>

      {count > 1 && (
        <Box sx={railCellSx}>
          <Box ref={railRef} role="group" aria-label="Product image thumbnails" sx={railSx}>
            {galleryImages.map((image, imageIndex) => (
              <Box
                component="button"
                type="button"
                key={image}
                aria-label={`View product image ${imageIndex + 1}`}
                aria-pressed={imageIndex === index}
                onClick={() => setIndex(imageIndex)}
                sx={{
                  width: thumbnailSize,
                  height: thumbnailSize,
                  flexShrink: 0,
                  p: 0.25,
                  border: "2px solid var(--color-border)",
                  borderRadius: "10px",
                  overflow: "hidden",
                  bgcolor: "var(--color-surface)",
                  cursor: "pointer",
                  WebkitTapHighlightColor: "transparent",
                  "&:hover, &[aria-pressed='true']": { borderColor: "var(--color-primary)" },
                  "&:focus-visible": { outline: "2px solid var(--color-primary)", outlineOffset: -5 },
                }}
              >
                <ProductPhoto src={failedImages.has(image) ? undefined : image} />
              </Box>
            ))}
          </Box>
        </Box>
      )}

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        aria-labelledby={dialogTitleId}
        onKeyDown={handleViewerKeyDown}
        maxWidth="lg"
        fullWidth
        sx={{ zIndex: (theme) => theme.zIndex.modal + 2 }}
        slotProps={{ paper: { sx: { m: { xs: 1.5, sm: 3 }, width: { xs: "calc(100% - 24px)", sm: "calc(100% - 48px)" }, borderRadius: "16px" } } }}
      >
        <DialogTitle id={dialogTitleId} sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1, py: 0.75, px: 2 }}>
          Product photos
          <IconButton type="button" autoFocus aria-label="Close image viewer" onClick={() => setOpen(false)} sx={controlSx}>
            <CloseRounded />
          </IconButton>
        </DialogTitle>
        <Box sx={{ height: "min(70dvh, 760px)", flexShrink: 0, mx: { xs: 1, sm: 2 }, p: 0.5, overflow: "hidden", borderRadius: "12px", bgcolor: "var(--color-surface-muted)" }}>
          <ProductPhoto key={currentImage} src={displayedImage} alt={alt} eager onError={markImageFailed} />
        </Box>
        {count > 1 && (
          <Stack alignItems="center" sx={{ py: 0.5 }}>
            <ImageNavigation index={index} count={count} onMove={moveImage} />
          </Stack>
        )}
      </Dialog>
    </Box>
  );
}
