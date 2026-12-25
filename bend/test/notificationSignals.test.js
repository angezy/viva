const assert = require("node:assert/strict");
const test = require("node:test");
const { stripePaidIssue } = require("../routes/stripeWebhookRoute");
const { cjFailureNotice, stripeEventNotice } = require("../utils/notificationSignals");
const { paidOrderNotice } = require("../utils/notificationBusinessRules");

test("paid orders use a shared deduplication key and link to the authorized canonical order", () => {
  const id = "00000000-1111-2222-3333-444444444444";
  const settings = { storeCurrency: "USD", highValueOrderAmount: 150 };
  const high = paidOrderNotice("WLX-1", 150, "USD", settings, id);
  const standard = paidOrderNotice("WLX-1", 150, "CAD", settings);
  assert.equal(high.eventKey, standard.eventKey);
  assert.equal(high.eventType, "order.high_value");
  assert.equal(standard.eventType, "order.new_paid");
  assert.equal(high.path, `/dashboard/orders?order=${id}`);
});

test("verified Stripe conflicts distinguish replay, duplicate charges and mismatches", () => {
  const event = { type: "payment_intent.succeeded", data: { object: { amount_received: 2500, currency: "usd" } } };
  const checkout = { total_amount: 25, currency: "USD", payment_status: "Paid", provider_payment_id: "pi_paid" };
  assert.equal(stripePaidIssue(event, checkout, "pi_paid"), null);
  assert.equal(stripePaidIssue(event, checkout, "pi_other")[0], "payment.duplicate_charge");
  assert.equal(stripePaidIssue(event, { ...checkout, total_amount: 24 }, "pi_paid")[0], "payment.amount_mismatch");
  assert.equal(stripeEventNotice({ type: "payout.failed", data: { object: { id: "po_fixture" } } }).eventType, "payment.payout_failed");
});

test("captured Stripe events with mismatched checkout identity require reconciliation", () => {
  const checkout = { id: "checkout-1", user_key: "12", total_amount: 25, currency: "USD", payment_status: "Pending" };
  const event = { type: "payment_intent.succeeded", data: { object: {
    amount_received: 2500, currency: "usd", metadata: { checkout_id: "checkout-1", user_id: "12" },
  } } };
  assert.equal(stripePaidIssue(event, checkout, "pi_paid"), null);
  assert.equal(stripePaidIssue(event, { ...checkout, user_key: "13" }, "pi_paid")[0], "payment.captured_without_order");
  assert.equal(stripePaidIssue(event, { ...checkout, id: "checkout-2" }, "pi_paid")[0], "payment.captured_without_order");
});

test("CJ balance failures are grouped across orders and repeated attempts on one order deduplicate", () => {
  const at = new Date("2026-12-16T14:00:00Z");
  const create = (id) => cjFailureNotice({ code: 1604000 }, id, "submission", at);
  const first = create("WLX-1");
  const second = create("WLX-2");
  assert.equal(first.eventType, "cj.insufficient_balance");
  assert.equal(first.groupingKey, second.groupingKey);
  assert.notEqual(first.eventKey, second.eventKey);
  assert.equal(first.eventKey, create("WLX-1").eventKey);
});
