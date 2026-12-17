# Nginx delivery proposal

The production browser trace showed Cloudflare serving the home document dynamically with Zstandard encoding and private, no-store caching. The sampled fingerprinted JS used gzip and the sampled CSS used Zstandard. Both static responses had edge cache hits and a one-year immutable policy. This checkout does not include the active origin virtual host. Review the running configuration and Cloudflare cache rules before using this proposal. The application marks hashed CJ derivatives and known hashed storefront heroes as public and immutable. Next sets cache policy for its own fingerprinted chunks.

Merge these directives into the existing locations on the staging origin. Keep the existing upstream selection, forwarded host and protocol, security headers, and route ownership. Run `nginx -t` using the proposed virtual host during staging review.

```nginx
# In the existing Next fingerprinted static asset location.
gzip on;
gzip_vary on;
gzip_proxied any;
gzip_min_length 1024;
gzip_types application/javascript text/javascript text/css application/json image/svg+xml;

# In the existing hashed home asset and catalog derivative locations.
# Keep the application's Cache-Control, ETag and Last-Modified.
# AVIF/WebP/JPEG are already compressed.
gzip off;
```

Check encoding and `Vary: Accept-Encoding` on static JS/CSS at the origin and public edge. Verify that the two image namespaces preserve `Content-Type`, a one-year immutable policy, and conditional 304 responses. A missing image variant should return 404 so the storefront can fall back to the original URL.

Keep shared proxy caching disabled for HTML and for `/api/`, particularly sessions, carts, saved products, checkout, staff endpoints and requests with cookies or authorization. The site's HTML uses a per-request CSP nonce. The short catalog metadata cache runs inside Express and refreshes public category names and schema capabilities. Product prices, availability, stock and checkout state are resolved at request time.

[Nginx gzip module reference](https://nginx.org/en/docs/http/ngx_http_gzip_module.html)
