"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@mui/material";
import { addToCart, fetchSavedProducts, fetchSession, removeSavedProduct } from "../../lib/apiClient";
import { hideSupplierBranding } from "../../lib/customerFacingText";
import { AccountPageSkeleton } from "../../components/LoadingSkeletons";
import ProductCard from "../../components/ProductCard";
import styles from "../account.module.css";

function productImage(item) {
  return item?.images?.[0] || item?.img || item?.image || "";
}

function productName(item) {
  return hideSupplierBranding(item?.name || item?.title, "Weluxo product");
}

function money(value) {
  return `$${Number(value || 0).toFixed(2)}`;
}

export default function SavedProductsPage() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [authed, setAuthed] = useState(false);
  const [pendingId, setPendingId] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      try {
        const session = await fetchSession();
        if (!session) {
          if (active) setAuthed(false);
          return;
        }
        if (active) setAuthed(true);
        const saved = await fetchSavedProducts();
        if (!active) return;
        setItems(Array.isArray(saved.items) ? saved.items : []);
      } catch (loadError) {
        if (active) setError(loadError.message || "Unable to load saved products");
      } finally {
        if (active) setLoading(false);
      }
    }

    load();
    return () => {
      active = false;
    };
  }, []);

  async function handleRemove(item) {
    const id = item.id;
    setPendingId(id);
    setError("");
    try {
      const result = await removeSavedProduct(id);
      if (Array.isArray(result.items)) {
        setItems(result.items);
      } else {
        setItems((current) => current.filter((entry) => String(entry.id) !== String(id)));
      }
      setNotice(`${productName(item)} removed from your saved products.`);
    } catch (removeError) {
      setError(removeError.message || "Unable to remove product");
    } finally {
      setPendingId(null);
    }
  }

  async function handleMoveToCart(item) {
    const id = item.id;
    setPendingId(id);
    setError("");
    try {
      await addToCart({
        productId: id,
        title: productName(item),
        price: Number(item.price) || 0,
        image: productImage(item),
        quantity: 1,
      });
      await removeSavedProduct(id);
      setItems((current) => current.filter((entry) => String(entry.id) !== String(id)));
      setNotice(`${productName(item)} was moved to your cart.`);
    } catch (moveError) {
      setError(moveError.message || "Unable to move product to cart");
    } finally {
      setPendingId(null);
    }
  }

  if (loading) return <AccountPageSkeleton variant="saved" />;

  if (!authed) {
    return (
      <div>
        <div className={styles.hero}>
          <div>
            <div className={styles.heroTitle}>Saved products</div>
            <div className={styles.heroSub}>Sign in to keep products ready for later.</div>
          </div>
          <Link className={styles.primaryBtn} href="/signin">Sign in</Link>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className={styles.hero}>
        <div>
          <div className={styles.heroTitle}>Saved products</div>
          <div className={styles.heroSub}>Products you want to come back to later.</div>
        </div>
        <div className={styles.linkRow}>
          <span className={styles.savedCount}>{items.length} {items.length === 1 ? "product" : "products"}</span>
          <Link className={styles.ghostBtn} href="/shop">Continue shopping</Link>
        </div>
      </div>

      {(error || notice) && (
        <div className={error ? styles.savedError : styles.savedNotice} role="status">
          {error || notice}
        </div>
      )}

      <section className={styles.panel}>
        {items.length === 0 ? (
          <div className={styles.savedEmpty}>
            <div className={styles.savedEmptyIcon}>♡</div>
            <div className={styles.panelTitle}>Nothing saved yet</div>
            <p>Tap the heart on any product to keep it here for your next visit.</p>
            <Link className={styles.primaryBtn} href="/shop">Browse products</Link>
          </div>
        ) : (
          <div className={styles.savedGrid}>
            {items.map((item) => {
              const id = item.id;
              const busy = pendingId === id;
              const outOfStock = Number(item.stock) === 0;
              return (
                <ProductCard
                  key={id}
                  href={item.slug ? `/product/${encodeURIComponent(item.slug)}` : "/shop"}
                  image={productImage(item)}
                  alt={item.alt}
                  title={productName(item)}
                  price={money(item.price)}
                  actionLabel={busy ? "Updating..." : outOfStock ? "Out of stock" : "Move to cart"}
                  onAction={() => handleMoveToCart(item)}
                  actionDisabled={busy || outOfStock}
                  sx={{ maxWidth: 300, justifySelf: "center" }}
                >
                  <Button
                    type="button"
                    variant="outlined"
                    size="small"
                    onClick={() => handleRemove(item)}
                    disabled={busy}
                    sx={{
                      color: "var(--color-surface)",
                      borderColor: "color-mix(in srgb, var(--color-surface) 70%, transparent)",
                      "&:hover": { borderColor: "var(--color-surface)" },
                      "&.Mui-focusVisible": { outline: "2px solid var(--color-surface)", outlineOffset: 3 },
                      "&.Mui-disabled": { color: "var(--color-surface)", borderColor: "var(--color-surface)", opacity: 0.6 },
                    }}
                  >
                    Remove
                  </Button>
                </ProductCard>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
