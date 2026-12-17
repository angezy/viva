const { createHash } = require("node:crypto");

function notificationBucket(now, minutes) {
  return Math.floor(now.getTime() / (minutes * 60_000));
}

function signalKey(eventType, identifier) {
  const hash = createHash("sha256").update(String(identifier)).digest("hex").slice(0, 32);
  return `${eventType}:${hash}`;
}

const stripeEvents = {
  "charge.dispute.created": ["payment.chargeback_opened", "Payment dispute opened", "Review the dispute and its evidence deadline in Stripe."],
  "payout.failed": ["payment.payout_failed", "Stripe payout failed", "Review the failed payout and its bank account status in Stripe."],
  "payout.paid": ["finance.payout_received", "Stripe payout sent", "Stripe reports that the payout was sent. Confirm settlement during reconciliation."],
};

function stripeEventNotice(event) {
  if (event.account) return null;
  const object = event.data?.object || {};
  let match = stripeEvents[event.type];
  if (["refund.failed", "refund.updated", "charge.refund.updated"].includes(event.type)) {
    if (event.type === "refund.failed" || object.status === "failed") {
      match = ["payment.refund_failed", "Stripe refund failed", "Review the failed refund in Stripe before taking another action."];
    }
  }
  if (event.type === "account.updated" && object.details_submitted === true
      && object.requirements?.disabled_reason && (object.charges_enabled === false || object.payouts_enabled === false)) {
    match = ["payment.account_restricted", "Stripe account restricted", "Check account requirements in Stripe. Charges or payouts are disabled."];
  }
  if (!match || !/^[A-Za-z0-9_]{3,100}$/.test(String(object.id || ""))) return null;
  const [eventType, title, message] = match;
  const incident = eventType === "payment.account_restricted";
  return {
    eventType, title, message, path: "/dashboard/finance",
    eventKey: signalKey(eventType, incident ? event.id : object.id),
    ...(incident ? { groupingKey: signalKey(eventType, object.id) } : {}),
  };
}

function stripeDisputeState(event) {
  if (event.account || !["charge.dispute.created", "charge.dispute.updated", "charge.dispute.closed"].includes(event.type)) return null;
  const dispute = event.data?.object || {};
  const id = String(dispute.id || "");
  const status = String(dispute.status || "");
  if (!/^dp_[A-Za-z0-9]{1,95}$/.test(id) || !/^[a-z_]{1,40}$/.test(status)
    || !Number.isSafeInteger(event.created) || event.created <= 0 || event.created >= 253402300799) return null;
  const needsResponse = event.type !== "charge.dispute.closed" && ["needs_response", "warning_needs_response"].includes(status);
  const due = dispute.evidence_details?.due_by;
  return {
    id, status, needsResponse,
    dueAt: Number.isSafeInteger(due) && due > 0 && due < 253402300799 ? new Date(due * 1000) : null,
    createdAt: new Date(event.created * 1000),
  };
}

function securityNotificationNotice(auditType, auditId, metadata) {
  let notice;
  if (auditType === "admin.account_created") notice = [
    "security.admin_account_created", "Staff account created", "Review the active staff accounts and their permissions.",
  ];
  if (auditType === "admin.user_updated" && metadata.roleChanged === true) notice = [
    "security.admin_permissions_changed", "Account role updated", "Review the role and permissions in the Staff dashboard.",
  ];
  if (auditType === "admin.integration_config_updated" && /(?:^|,)(?:STRIPE_[A-Z_]+|PAYMENT_PROVIDER|CHECKOUT_CURRENCY)(?:,|$)/.test(metadata.changedKeys || "")) notice = [
    "security.payment_settings_changed", "Payment configuration changed", "Review the Stripe and checkout settings.",
  ];
  if (!notice || !auditId) return null;
  const [eventType, title, message] = notice;
  return {
    eventType, title, message, path: auditType === "admin.integration_config_updated" ? "/dashboard/integrations" : "/dashboard/user",
    eventKey: signalKey(eventType, auditId),
  };
}

function cjFailureNotice(error, orderId, phase, now = new Date()) {
  const code = Number(error?.code);
  const status = Number(error?.statusCode);
  const bucket = notificationBucket(now, 15);
  const networkFault = ["TimeoutError", "AbortError"].includes(error?.name) || error?.name === "TypeError";
  let eventType;
  let title;
  let message;
  let scope = orderId;
  if (code === 1604000) {
    [eventType, title, message] = ["cj.insufficient_balance", "CJ wallet has insufficient balance", "A supplier payment was declined. Review the CJ wallet and reconcile the order before retrying."];
    scope = "wallet";
  } else if ([1600001, 1600002, 1600003, 1600008, 1600014].includes(code) || [401, 403].includes(status) || error?.path === "authentication/getAccessToken" && status > 0 && status < 500 && status !== 429) {
    [eventType, title, message] = ["cj.authentication_failed", "CJ API authentication failed", "Check the CJ API authorization and account settings."];
    scope = "auth";
  } else if (code === 1600100 || code === 1600301 || status >= 500 || networkFault) {
    [eventType, title, message] = ["cj.api_unavailable", "CJ API request failed", "CJ did not complete a request. Check provider status and reconcile existing supplier orders."];
    scope = "api";
  } else if (code === 1603003) {
    [eventType, title, message] = ["order.duplicate_fulfillment", "CJ detected a duplicate order", "CJ reports an existing supplier order. Reconcile the supplier and storefront orders before retrying."];
  } else if ([1602000, 1602001, 1602002, 1602003].includes(code)) {
    [eventType, title, message] = ["cj.paid_order_product_unavailable", "CJ product unavailable for a paid order", "Confirm supplier availability before choosing a fulfillment alternative."];
  } else if (error?.code === "CJ_VARIANT_MAPPING_MISSING") {
    [eventType, title, message] = ["cj.product_mapping_broken", "CJ variant mapping is missing", "Review the supplier mapping for the affected order before fulfilling it."];
  } else if (error?.code === "CJ_SHIPPING_UNAVAILABLE") {
    [eventType, title, message] = ["cj.shipping_method_unavailable", "CJ shipping service is unavailable", "Review the supplier shipping options for the paid order."];
  } else if (phase === "tracking") {
    [eventType, title, message] = ["cj.tracking_sync_failed", "CJ tracking sync failed", "Review the shipment and provider tracking status."];
  } else if (phase === "sync") {
    [eventType, title, message] = ["cj.order_sync_failed", "CJ order sync failed", "Review the supplier order status and its storefront link."];
  } else {
    [eventType, title, message] = ["cj.order_creation_failed", "CJ fulfillment needs attention", "Review the paid order in CJ and reconcile any supplier order before retrying."];
  }
  const orderReference = typeof orderId === "string" && /^[A-Za-z0-9-]{1,64}$/.test(orderId) ? orderId : null;
  if (scope === orderId && !orderReference) return null;
  return {
    eventType, title,
    message: orderReference ? `${message} Order ${orderReference}.` : message,
    path: scope === "wallet" || scope === "auth" ? "/dashboard/integrations" : "/dashboard/orders",
    groupingKey: signalKey(eventType, scope),
    eventKey: signalKey(eventType, `${scope}:${orderReference || "unknown"}:${bucket}`),
  };
}

module.exports = { cjFailureNotice, notificationBucket, securityNotificationNotice, signalKey, stripeDisputeState, stripeEventNotice };
