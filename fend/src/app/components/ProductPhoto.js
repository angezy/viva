"use client";

import { useState } from "react";
import { Box, Stack, Typography } from "@mui/material";
import PhotoOutlined from "@mui/icons-material/PhotoOutlined";
import ResponsiveImage from "./ResponsiveImage";

export default function ProductPhoto({ src, alt = "", eager = false, onError, sx, variants, sizes }) {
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
    <ResponsiveImage
      as={Box}
      component="img"
      variants={variants}
      sizes={sizes}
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
