export const NOTIFICATION_CATEGORIES = {
  payment: "Payments",
  order: "Orders",
  cj: "CJdropshipping",
  store: "Store operations",
  security: "Security",
  product: "Products",
  shipping: "Shipping",
  customer: "Customer service",
  finance: "Finance",
  promotion: "Promotions",
  marketing: "Marketing",
  analytics: "Analytics",
  general: "General",
};

export const NOTIFICATION_PRIORITIES = ["Critical", "High", "Normal", "Business insights"];

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const relativeDateFormat = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

export function notificationDate(value) {
  const date = new Date(value);
  return value && Number.isFinite(date.getTime()) ? dateFormat.format(date) : "";
}

export function relativeNotificationDate(value, now = Date.now()) {
  const date = new Date(value);
  if (!value || !Number.isFinite(date.getTime())) return "";
  const minutes = (date.getTime() - now) / 60_000;
  if (Math.abs(minutes) < 1) return "Just now";
  if (Math.abs(minutes) < 60) return relativeDateFormat.format(Math.trunc(minutes), "minute");
  if (Math.abs(minutes) < 1440) return relativeDateFormat.format(Math.trunc(minutes / 60), "hour");
  if (Math.abs(minutes) < 10080) return relativeDateFormat.format(Math.trunc(minutes / 1440), "day");
  return notificationDate(value);
}

export function notificationIsSnoozed(value, now = Date.now()) {
  return Boolean(value && Date.parse(value) > now);
}

export function localNotificationDestination(value) {
  if (typeof value !== "string" || !value.startsWith("/dashboard/") || /[\s\\]/.test(value)) return null;
  const base = "https://internal.invalid";
  const url = new URL(value, base);
  if (url.origin !== base || !/^\/dashboard\/[\w/-]+$/.test(url.pathname)) return null;
  return { href: url.pathname + url.search + url.hash, pathname: url.pathname };
}
