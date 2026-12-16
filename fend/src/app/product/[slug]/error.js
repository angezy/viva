"use client";

export default function ProductDetailError() {
  return (
    <section aria-labelledby="product-unavailable-title" role="alert" style={{ maxWidth: 600, margin: "4rem auto", padding: "0 1rem" }}>
      <h1 id="product-unavailable-title">Product details are temporarily unavailable</h1>
      <p>Please try again. This does not mean the product has been removed.</p>
      <button type="button" onClick={() => window.location.reload()}>Try again</button>
    </section>
  );
}
