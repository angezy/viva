import Link from "next/link";
import { Box, Button } from "@mui/material";
import { getContrastRatio } from "@mui/material/styles";
import ProductPhoto from "./ProductPhoto";
import styles from "./ProductCard.module.css";

function actionTextColor(palette, background) {
  const surface = palette.background.paper;
  const text = palette.text.primary;
  return getContrastRatio(background, text) >= getContrastRatio(background, surface) ? text : surface;
}

const actionSx = ({ palette }) => ({
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  minHeight: 38,
  px: 2.25,
  py: 0.5,
  borderRadius: 999,
  bgcolor: "primary.main",
  color: actionTextColor(palette, palette.primary.main),
  fontSize: "0.73rem",
  fontWeight: 800,
  lineHeight: 1.2,
  letterSpacing: "0.045em",
  textTransform: "uppercase",
  [`&:hover, .${styles.card}:has(.${styles.link}:hover) &.${styles.linkAction}`]: {
    bgcolor: "primary.dark",
    color: actionTextColor(palette, palette.primary.dark),
  },
  "&.Mui-focusVisible": { outline: "2px solid var(--color-surface)", outlineOffset: 3 },
  "&.Mui-disabled": { bgcolor: "var(--color-surface-muted)", color: "var(--color-text-secondary)" },
});

export default function ProductCard({
  title,
  image,
  variants,
  alt = "",
  price,
  href,
  eager,
  actionLabel = "View product",
  onAction,
  actionDisabled,
  children,
  sx,
}) {
  return (
    <Box component="article" className={styles.card} sx={sx}>
      <div className={styles.photo}>
        <ProductPhoto
          src={image}
          variants={variants}
          sizes="(min-width: 900px) 300px, (min-width: 600px) 50vw, calc(100vw - 32px)"
          alt={alt && alt !== title ? alt : ""}
          eager={eager}
          sx={{ objectFit: "cover", objectPosition: "center 35%", bgcolor: "var(--color-text-primary)", color: "var(--color-surface)" }}
        />
      </div>
      <div className={styles.details}>
        <h3 className={styles.title}>
          {href ? <Link className={styles.link} href={href} prefetch={false}>{title}</Link> : title}
        </h3>
        <p className={styles.price}>{price ?? "Price unavailable"}</p>
        {onAction ? (
          <div className={styles.actions}>
            <Button type="button" disableElevation sx={actionSx} onClick={onAction} disabled={actionDisabled}>
              {actionLabel}
            </Button>
            {children}
          </div>
        ) : href && (
          <Box component="span" className={styles.linkAction} aria-hidden="true" sx={actionSx}>{actionLabel}</Box>
        )}
      </div>
    </Box>
  );
}
