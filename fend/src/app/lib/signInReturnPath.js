const origin = "http://localhost";

export function signInHref(returnPath) {
  return `/signin?next=${encodeURIComponent(returnPath)}`;
}

export function signInReturnPath(value) {
  if (typeof value !== "string" || value.length > 1024 || !value.startsWith("/") || value.startsWith("//")
    || /[\\\x00-\x20\x7f]/.test(value)) return null;
  try {
    const url = new URL(value, origin);
    if (url.origin !== origin || url.pathname.startsWith("//")) return null;
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}
