const OWNER_ONLY = null;
const ORDER_READ = "orders.read";
const TICKET_READ = "tickets.read";

const eventsByPriority = [
  [
    "payment.gateway_unavailable", "payment.captured_without_order", "payment.duplicate_charge",
    "payment.amount_mismatch", "payment.failure_spike", "payment.webhook_permanently_failed",
    "payment.account_restricted", "payment.payout_failed", "payment.refund_failed",
    "payment.chargeback_opened", "payment.dispute_deadline_approaching",
    "order.paid_but_not_submitted_to_supplier", "order.fulfillment_failed", "order.suspicious_activity",
    "order.duplicate_fulfillment", "order.negative_profit", "order.fulfillment_deadline_exceeded",
    "cj.order_creation_failed", "cj.order_sync_failed", "cj.insufficient_balance",
    "cj.supplier_cancelled_order", "cj.supplier_rejected_order", "cj.paid_order_product_unavailable",
    "cj.shipping_method_unavailable", "cj.product_mapping_broken", "cj.authentication_failed",
    "cj.api_unavailable", "cj.inventory_sync_permanently_failed",
    "store.checkout_unavailable", "store.website_unavailable", "store.api_unavailable",
    "store.database_unavailable", "store.critical_background_job_failed", "store.backup_failed",
    "store.notification_delivery_outage", "security.owner_password_changed", "security.admin_permissions_changed",
    "security.two_factor_disabled", "security.payment_settings_changed", "security.payout_account_changed",
    "security.suspicious_admin_activity", "security.unauthorized_access", "security.bulk_data_export",
  ],
  [
    "order.new_paid", "order.high_value", "order.cancelled", "order.manual_review_required",
    "order.invalid_shipping_address", "order.modification_requested", "order.processing_delayed",
    "cj.wallet_balance_low", "cj.order_awaiting_payment", "cj.product_price_increased",
    "cj.shipping_cost_increased", "cj.product_discontinued", "cj.product_out_of_stock",
    "cj.variant_unavailable", "cj.processing_delayed", "cj.tracking_sync_failed", "cj.token_expiring",
    "product.profit_margin_below_target", "product.selling_below_cost", "product.no_shipping_options",
    "product.inventory_low", "product.price_anomaly",
    "shipping.tracking_missing", "shipping.tracking_invalid", "shipping.no_movement", "shipping.delivery_delayed",
    "shipping.delivery_failed", "shipping.returned_to_sender", "shipping.package_lost", "shipping.customs_issue",
    "customer.new_support_ticket", "customer.new_message", "customer.refund_requested",
    "customer.return_requested", "customer.complaint_received", "customer.support_deadline_exceeded",
    "customer.negative_review", "customer.multiple_product_complaints", "finance.payout_delayed",
    "finance.reconciliation_mismatch", "finance.cash_flow_shortage", "finance.refund_rate_high",
    "security.new_admin_login_device", "security.multiple_failed_logins", "security.admin_account_created",
  ],
  [
    "order.created", "order.shipped", "order.delivered", "payment.successful", "payment.refund_completed",
    "finance.payout_received", "customer.registered", "customer.returning_purchase", "customer.new_review",
    "product.back_in_stock", "product.fast_selling", "product.import_completed", "promotion.expiring",
    "promotion.usage_limit_reached", "marketing.campaign_completed", "marketing.abandoned_cart_recovered",
    "dashboard.manual",
  ],
  [
    "analytics.revenue_drop", "analytics.revenue_growth", "analytics.conversion_rate_drop",
    "analytics.unexpected_zero_orders", "analytics.traffic_drop", "analytics.checkout_abandonment_spike",
    "analytics.refund_rate_spike", "analytics.profit_decline", "analytics.negative_daily_profit",
    "analytics.trending_product", "analytics.sales_target_reached", "analytics.cash_flow_warning",
    "analytics.daily_summary", "analytics.weekly_summary", "analytics.monthly_summary",
  ],
];

const orderEvents = new Set([
  "order.paid_but_not_submitted_to_supplier", "order.fulfillment_failed", "order.duplicate_fulfillment",
  "order.fulfillment_deadline_exceeded", "order.new_paid", "order.high_value", "order.cancelled",
  "order.manual_review_required", "order.invalid_shipping_address", "order.modification_requested",
  "order.processing_delayed", "order.created", "order.shipped", "order.delivered",
  "cj.order_creation_failed", "cj.order_sync_failed", "cj.supplier_cancelled_order",
  "cj.supplier_rejected_order", "cj.paid_order_product_unavailable", "cj.shipping_method_unavailable",
  "cj.product_mapping_broken", "cj.processing_delayed", "cj.tracking_sync_failed",
]);
const supportEvents = new Set([
  "customer.new_support_ticket", "customer.new_message", "customer.refund_requested",
  "customer.return_requested", "customer.complaint_received", "customer.support_deadline_exceeded",
]);
const actionableEvents = new Set([
  "order.manual_review_required", "order.invalid_shipping_address", "order.modification_requested",
  "order.processing_delayed", "cj.order_awaiting_payment", "cj.processing_delayed", "cj.tracking_sync_failed",
  "shipping.tracking_missing", "shipping.delivery_failed", "shipping.customs_issue",
  "customer.new_support_ticket", "customer.new_message", "customer.refund_requested",
  "customer.return_requested", "customer.complaint_received", "customer.support_deadline_exceeded",
  "finance.reconciliation_mismatch",
]);
const context = {
  payment: ["Review the provider and order records to reconcile the payment.", "Review payment"],
  order: ["Check the order before continuing fulfillment.", "View order"],
  cj: ["Check the supplier response and the order’s current state.", "Review supplier"],
  store: ["Check the affected service and verify recovery.", "Review service"],
  security: ["Review access history and confirm the activity with authorized staff.", "Review security activity"],
  product: ["Review the affected listing and its supplier details.", "View product"],
  shipping: ["Confirm the current tracking and delivery status.", "View shipment"],
  customer: ["Review the customer interaction and follow up where needed.", "Review customer request"],
  finance: ["Compare the provider report with internal records.", "Review finances"],
  analytics: ["Review the underlying store metrics for this period.", "View analytics"],
};

const EVENT_REGISTRY = Object.freeze(Object.fromEntries(eventsByPriority.flatMap((events, priority) =>
  events.map((type) => {
    const category = type.split(".")[0];
    const requiredPermission = supportEvents.has(type) ? TICKET_READ
      : (orderEvents.has(type) || category === "shipping") ? ORDER_READ : OWNER_ONLY;
    const [why, actionLabel] = context[category] || [];
    const phrase = type.split(".")[1].replaceAll("_", " ");
    const label = phrase[0].toUpperCase() + phrase.slice(1);
    return [type, Object.freeze({ type, label, category, priority, requiredPermission,
      requiresAction: priority === 0 || actionableEvents.has(type), why, actionLabel })];
  })
)));

function getNotificationEvent(type) {
  return Object.hasOwn(EVENT_REGISTRY, type) ? EVENT_REGISTRY[type] : null;
}

module.exports = { EVENT_REGISTRY, getNotificationEvent };
