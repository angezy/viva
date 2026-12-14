const crypto = require("node:crypto");
const jwt = require("jsonwebtoken");

const GOOGLE_STATE_COOKIE = "viva_google_oauth_state";
const GOOGLE_LINK_COOKIE = "viva_google_link";
const CALLBACK_PATH = "/api/auth/google/callback";
const TTL_SECONDS = 10 * 60;
const LOCAL_ORIGIN = "http://localhost:3000";

function googleCookieOptions(path) {
  const secure = process.env.NODE_ENV === "production";
  return { httpOnly: true, secure, sameSite: "lax", path: secure ? "/" : path };
}

function googleCookieName(name) {
  return process.env.NODE_ENV === "production" ? "__Host-" + name : name;
}

function googleReturnPath(value) {
  if (typeof value !== "string" || value.length > 1024 || !value.startsWith("/") || /[\\\x00-\x20\x7f]/.test(value)) {
    return null;
  }
  try {
    const url = new URL(value, LOCAL_ORIGIN);
    if (url.origin !== LOCAL_ORIGIN || value.startsWith("//") || url.pathname.startsWith("//")) return null;
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}

function googleErrorPath(error, returnPath) {
  const query = new URLSearchParams({ error });
  const next = googleReturnPath(returnPath);
  if (next) query.set("next", next);
  return "/signin?" + query.toString();
}

function signGoogleCookie(res, name, path, claims) {
  const token = jwt.sign(claims, googleCookieKey(), {
    algorithm: "HS256", audience: name, expiresIn: TTL_SECONDS,
  });
  res.cookie(googleCookieName(name), token, { ...googleCookieOptions(path), maxAge: TTL_SECONDS * 1000 });
}

function readGoogleCookie(req, name) {
  const token = req.cookies?.[googleCookieName(name)];
  if (!token) return null;
  try {
    return jwt.verify(token, googleCookieKey(), { algorithms: ["HS256"], audience: name });
  } catch {
    return null;
  }
}

function clearGoogleCookie(res, name, path) {
  res.clearCookie(googleCookieName(name), googleCookieOptions(path));
}

function googleCookieKey() {
  return crypto.createHmac("sha256", process.env.JWT_SECRET).update("viva/google-oauth").digest();
}

function googleConfiguration() {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret || !process.env.JWT_SECRET?.trim()) return null;

  const production = process.env.NODE_ENV === "production";
  const frontend = process.env.FRONTEND_URL?.trim() || (production ? undefined : LOCAL_ORIGIN);
  try {
    const configured = process.env.GOOGLE_REDIRECT_URI?.trim();
    const redirect = configured ? new URL(configured) : new URL(CALLBACK_PATH, frontend);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(redirect.hostname);
    const secure = redirect.protocol === "https:" || (!production && loopback && redirect.protocol === "http:");
    if (!secure || redirect.pathname !== CALLBACK_PATH || redirect.username || redirect.password || redirect.search || redirect.hash) return null;
    return { clientId, clientSecret, redirectUri: configured || redirect.href };
  } catch {
    return null;
  }
}

function beginGoogleAuthorization(config, returnPath) {
  const state = crypto.randomBytes(32).toString("base64url");
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  });
  return { url: url.href, claims: { state, verifier, returnPath } };
}

function googleStateMatches(expected, actual) {
  if (typeof expected !== "string" || typeof actual !== "string" || !expected || !actual) return false;
  const saved = Buffer.from(expected);
  const received = Buffer.from(actual);
  return saved.length === received.length && crypto.timingSafeEqual(saved, received);
}

async function exchangeGoogleCode(code, config, verifier) {
  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.redirectUri,
      grant_type: "authorization_code",
      code_verifier: verifier,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const tokenData = await tokenResponse.json().catch(() => null);
  if (!tokenResponse.ok || !tokenData?.access_token) {
    throw new Error("Google authorization code exchange failed", { cause: "google_token_exchange_failed" });
  }

  const profileResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
    signal: AbortSignal.timeout(10_000),
  });
  const profile = await profileResponse.json().catch(() => null);
  const email = typeof profile?.email === "string" ? profile.email.trim().toLowerCase() : "";
  const subject = typeof profile?.sub === "string" ? profile.sub : "";
  if (!profileResponse.ok || !/^[\x21-\x7e]{1,255}$/.test(subject) || email.length > 255
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || profile.email_verified !== true) {
    throw new Error("Google account identity could not be verified", { cause: "google_profile_invalid" });
  }
  return { ...profile, sub: subject, email };
}

module.exports = {
  GOOGLE_LINK_COOKIE,
  GOOGLE_STATE_COOKIE,
  beginGoogleAuthorization,
  clearGoogleCookie,
  exchangeGoogleCode,
  googleConfiguration,
  googleErrorPath,
  googleReturnPath,
  googleStateMatches,
  readGoogleCookie,
  signGoogleCookie,
};
