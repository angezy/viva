export async function loadPublishedContent(origin, name, fallback) {
  if (!origin) return fallback;
  try {
    const response = await fetch(`${origin}/api/dashboard/${name}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    if (response.ok) {
      const content = await response.json();
      if (content && typeof content === "object" && !Array.isArray(content)) return content;
    }
  } catch {
    // The checked-in content keeps the storefront available during an upstream outage.
  }
  return fallback;
}
