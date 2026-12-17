import assert from "node:assert/strict";
import test from "node:test";
import { localNotificationDestination, notificationDate, notificationIsSnoozed, relativeNotificationDate } from "../src/app/dashboard/components/notificationPresentation.mjs";

test("notification links preserve local record and filter parameters", () => {
  const href = "/dashboard/orders?search=WLX-42#orders";
  assert.deepEqual(localNotificationDestination(href), { pathname: "/dashboard/orders", href });
  for (const value of [
    "https://example.com/dashboard/orders",
    "//example.com/dashboard/orders",
    "/dashboard/../signin/admin",
    "/dashboard/%2e%2e/private",
    "/dashboard/\\example.com",
  ]) assert.equal(localNotificationDestination(value), null);
});

test("notification timestamps render relative recent times and exact older times", () => {
  const now = Date.parse("2026-12-16T15:00:00Z");
  const recent = "2026-12-16T14:58:00Z";
  const older = "2026-12-01T15:00:00Z";
  const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  assert.equal(relativeNotificationDate(recent, now), relative.format(-2, "minute"));
  assert.equal(relativeNotificationDate(older, now), notificationDate(older));
  assert.equal(relativeNotificationDate("invalid", now), "");
  assert.equal(notificationDate(null), "");
  assert.equal(notificationIsSnoozed("2026-12-16T16:00:00Z", now), true);
  assert.equal(notificationIsSnoozed(recent, now), false);
});
