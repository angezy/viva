import { proxyRequest } from "../../../lib/backendProxy";
import { signInReturnPath } from "../../../lib/signInReturnPath";

export async function proxyGoogleRequest(request, callback = false) {
  const path = ["api", "auth", "google"];
  if (callback) path.push("callback");
  const response = await proxyRequest(request, path);
  if (response.status < 500) return response;
  await response.body?.cancel();
  const query = new URLSearchParams({ error: "google_unavailable" });
  const next = signInReturnPath(new URL(request.url).searchParams.get("next"));
  if (next && !callback) query.set("next", next);
  return new Response(null, {
    status: 302,
    headers: { Location: "/signin?" + query.toString(), "Cache-Control": "no-store" },
  });
}
