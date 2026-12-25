"use client";

import { useState } from "react";
import PhotoOutlined from "@mui/icons-material/PhotoOutlined";
import ResponsiveImage from "./ResponsiveImage";
import styles from "./ProductPhoto.module.css";

export default function ProductPhoto({ src, alt = "", eager = false, onError, className = "", style, variants, sizes }) {
  const [failedSrc, setFailedSrc] = useState("");

  if (!src || src === failedSrc) {
    return (
      <div
        className={`${styles.placeholder} ${className}`}
        style={style}
        role={alt ? "img" : undefined}
        aria-label={alt ? `${alt} (image unavailable)` : undefined}
        aria-hidden={alt ? undefined : true}
      >
        <PhotoOutlined fontSize={alt ? "large" : "small"} />
        {alt && <span>Image unavailable</span>}
      </div>
    );
  }

  return (
    <ResponsiveImage
      className={`${styles.image} ${className}`}
      style={style}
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
    />
  );
}
