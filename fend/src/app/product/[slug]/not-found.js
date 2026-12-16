import Link from "next/link";

export default function ProductNotFound() {
  return (
    <section aria-labelledby="product-not-found-title" style={{ maxWidth: 600, margin: "4rem auto", padding: "0 1rem" }}>
      <h1 id="product-not-found-title">Product not found</h1>
      <p>This product isn’t available at this address.</p>
      <Link href="/shop" style={{ color: "var(--color-primary)", textDecoration: "underline" }}>
        Browse the shop
      </Link>
    </section>
  );
}
