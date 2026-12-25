import Link from "next/link";
import ProductPhoto from "./ProductPhoto";
import styles from "./ProductCard.module.css";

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
  layout,
  sizes = "(min-width: 900px) 300px, (min-width: 600px) 50vw, calc(100vw - 32px)",
}) {
  return (
    <article className={layout ? `${styles.card} ${styles[layout]}` : styles.card}>
      <div className={styles.photo}>
        <ProductPhoto
          src={image}
          variants={variants}
          sizes={sizes}
          alt={alt && alt !== title ? alt : ""}
          eager={eager}
          className={styles.cover}
        />
      </div>
      <div className={styles.details}>
        <h3 className={styles.title}>
          {href ? <Link className={styles.link} href={href} prefetch={false}>{title}</Link> : title}
        </h3>
        <p className={styles.price}>{price ?? "Price unavailable"}</p>
        {onAction ? (
          <div className={styles.actions}>
            <button type="button" className={styles.action} onClick={onAction} disabled={actionDisabled}>
              {actionLabel}
            </button>
            {children}
          </div>
        ) : href && (
          <span className={`${styles.action} ${styles.linkAction}`} aria-hidden="true">{actionLabel}</span>
        )}
      </div>
    </article>
  );
}
