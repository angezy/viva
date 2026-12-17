const assert = require("node:assert/strict");
const test = require("node:test");
const { periodWindows, revenueChange } = require("../utils/notificationAnalytics");

test("analytics digests use complete local calendar periods across a DST change", () => {
  const result = periodWindows(new Date("2026-03-09T16:00:00Z"), "America/New_York");
  assert.deepEqual(result.daily.map((day) => day.toISOString()), ["2026-03-08T05:00:00.000Z", "2026-03-09T04:00:00.000Z"]);
});

test("sales comparisons suppress insufficient samples and compare decimal amounts exactly", () => {
  const prior = { Period: 0, PaidCount: 20, Sales: "100.0000" };
  const current = { Period: 1, PaidCount: 20, Sales: "70.0000" };
  assert.deepEqual(revenueChange([prior, current], 20, 30), { id: "analytics.revenue_drop", percent: "30" });
  assert.equal(revenueChange([prior, { ...current, Sales: "70.0001" }], 20, 30), null);
  assert.equal(revenueChange([prior, { ...current, PaidCount: 19 }], 20, 30), null);
  assert.equal(revenueChange([prior], 20, 30), null);
});
