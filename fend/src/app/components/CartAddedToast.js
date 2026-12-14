"use client";

import { useState } from "react";
import Link from "next/link";
import { CardMedia } from "@mui/material";
import ArrowForwardRounded from "@mui/icons-material/ArrowForwardRounded";
import CheckRounded from "@mui/icons-material/CheckRounded";
import CloseRounded from "@mui/icons-material/CloseRounded";
import ShoppingBagOutlined from "@mui/icons-material/ShoppingBagOutlined";
import { toast } from "../lib/notifications";
import styles from "./CartAddedToast.module.css";

function CartAddedToast({ id, title, image, quantity, variantName }) {
  const [imageFailed, setImageFailed] = useState(false);
  const dismiss = () => toast.dismiss(id);

  return (
    <div className={styles.content}>
      <div className={styles.header}>
        <span className={styles.check}><CheckRounded fontSize="small" /></span>
        <p className={styles.heading}>Added to cart</p>
        <button type="button" className={styles.close} onClick={dismiss} aria-label="Dismiss cart notification">
          <CloseRounded fontSize="small" />
        </button>
      </div>

      <div className={styles.product}>
        <div className={styles.thumbnail} aria-hidden="true">
          {typeof image === "string" && image && !imageFailed ? (
            <CardMedia component="img" image={image} alt="" onError={() => setImageFailed(true)} />
          ) : (
            <ShoppingBagOutlined fontSize="small" />
          )}
        </div>
        <div className={styles.details}>
          <p className={styles.productName} title={title}>{title}</p>
          <p className={styles.productMeta}>{variantName ? `Qty ${quantity} · ${variantName}` : `Qty ${quantity}`}</p>
        </div>
      </div>

      <div className={styles.actions}>
        <button type="button" className={styles.continueButton} onClick={dismiss}>Continue shopping</button>
        <Link href="/cart" className={styles.cartLink} onNavigate={dismiss}>
          View cart <ArrowForwardRounded fontSize="inherit" />
        </Link>
      </div>
    </div>
  );
}

export function showCartAddedToast({ title, image, quantity = 1, variantName }) {
  toast.custom((id) => (
    <CartAddedToast id={id} title={title} image={image} quantity={quantity} variantName={variantName} />
  ), { className: styles.toast, duration: 6000 });
}
