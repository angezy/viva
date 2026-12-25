# Dashboard notifications

The bell and notification center share one SQL Server feed. Owners see store-wide incidents and their private digests. Operators see alerts authorized by their existing order and ticket permissions. The feed and individual alert links enforce the same scope. The dashboard bell refreshes on browser push and on a foreground polling interval.

## Architecture and scope

| Area | Behavior |
| --- | --- |
| Event policy | The registry defines category, priority, required permission, and action text for each stable ID. P0 is critical, P1 high, P2 normal, and P3 owner intelligence. Paid orders use one key shared between immediate publishing and recovery. [Registry](../bend/utils/notificationEvents.js), [business rules](../bend/utils/notificationBusinessRules.js). |
| Inbox and incidents | A notification is the shared event or incident. A receipt tracks one user's read, archive, and snooze state. Acknowledgement, assignment, and resolution use the incident lifecycle and record history. A unique occurrence key deduplicates retries. A unique open grouping key keeps repeated incidents together and counts their occurrences. [Persistence and producer](../bend/utils/dashboardNotifications.js), [feed and lifecycle](../bend/routes/dashboardNotificationsRoute.js). |
| Delivery | A revision saved with an alert is a durable push intent. A SQL transaction fans it out to eligible devices. Workers claim pending deliveries with expiring leases. Retries use exponential backoff and provider Retry-After. Terminal failures are retained with outcome codes. Provider acceptance is recorded separately from any browser-side display. [Delivery worker](../bend/utils/notificationDelivery.js), [Web Push protocol](https://www.rfc-editor.org/rfc/rfc8030.html), [SQL Server queue locks](https://learn.microsoft.com/en-us/sql/t-sql/queries/hints-transact-sql-table). |
| Devices | Devices bind to a verified staff session, and dispatch rechecks session expiry, revocation, current role, endpoint version, and user preferences. A sign-out or role change invalidates the binding for subsequent delivery. Subscription records from the older release remain available for management and need an explicit re-enable to bind to a session. Browsers that report subscription changes can renew within that session. Push carries a generic alert, its ID, and a critical indicator. [Device API](../bend/routes/notificationDeliveryRoute.js), [service worker](../fend/public/dashboard/notification-worker.js). |
| Business rules | The leased job evaluates Stripe outbox recovery, paid-order recovery, supplier and tracking deadlines, unanswered support, disputes, payment-failure spikes, observed security events, and verified loss bounds. The store analytics rules compare completed periods for one currency with a minimum sample size. Optional private digests use each owner's configured local calendar and summarize recorded sales after refunds. [Scheduled rules](../bend/utils/notificationBusinessRules.js), [analytics](../bend/utils/notificationAnalytics.js). |

## Permissions

| User | Inbox scope |
| --- | --- |
| Owner | Store-wide events, including payment, finance, supplier balance, security, and infrastructure alerts, plus their own private digests. Can manage store thresholds and assign eligible staff. |
| Admin | Operational order and shipping alerts with `orders.read` and ticket alerts with `tickets.read`. Personal delivery settings and devices are scoped to the authenticated staff user. Incident controls also use the underlying write permission. |
| Customer | Staff endpoints require an active staff session. |

Support, finance, and fulfillment are operational responsibilities within the existing permission model. The release uses the current owner and admin roles.

## API

All paths below start with `/api/dashboard/notifications`.

| Operation | Endpoint |
| --- | --- |
| Feed, search, pagination, unread and critical counts | `GET /` with `summary=1` and optional status, category, priority, date, query, and cursor filters |
| Individual notification and occurrences | `GET /:notificationId` |
| Role-scoped event catalog | `GET /types` |
| Individual and bulk changes | `PATCH /:notificationId` and `PATCH /` |
| Owner manual notification | `POST /` |
| Personal delivery preferences and owner rules | `GET/PATCH /preferences` and `GET/PATCH /rules` |
| Browser push and device management | `GET/POST/DELETE /push`, `POST /push/renew`, `POST /push/test`, `GET /devices`, `DELETE /devices/:deviceId` |

## Deployment and rollback

1. Apply migrations 025, 026, and 027 after the existing baseline on an authorized SQL Server target. They add recipient state, occurrence and triage history, leases, preferences, delivery history, and Stripe notification outbox metadata. [Inbox migration](../database/migrations/025_notification_inbox.sql), [delivery migration](../database/migrations/026_notification_delivery.sql), [business events migration](../database/migrations/027_notification_business_events.sql).
2. Install locked dependencies and release the backend and frontend together. Keep the notification worker enabled on at least one backend process. SQL leases coordinate clustered processes. Configure Stripe's signed event subscriptions and use the existing CJ settings before verifying those event sources.
3. Configure HTTPS, server-only VAPID keys, and outbound provider access for push. Enable push on a signed-in test browser and request a test alert. The API acknowledges the queued request and the worker records provider acceptance, expiry, retry, or terminal failure. [Push configuration](development.md#dashboard-browser-push).
4. For an application rollback, disable the worker first and roll back both application packages together. Leave the additive tables and columns in place so notification history, subscriptions, and preferences are preserved. Schedule any future schema removal separately after backup and review.

`DASHBOARD_NOTIFICATION_WORKER_ENABLED` defaults to true. `DASHBOARD_NOTIFICATION_POLL_MS` defaults to 5000. Optional `DASHBOARD_NOTIFICATION_DELIVERY_RETENTION_DAYS` prunes terminal delivery rows after the specified number of days. A blank setting retains history. The worker does not purge inbox history. [Backend environment example](../bend/.env.example).

## Troubleshooting and verification

- An empty queue can mean the device is unbound, the user muted the event, or the incident has already resolved. For a pending attempt, check the lease, availability time, and outcome code in `dbo.DashboardPushDeliveries`. For a pending Stripe signal, check the outbox flags in `Integration.WebhookEvents`. Use an approved database target for these checks.
- An application on an unavailable host cannot report its own complete outage. Use monitoring from a separate host for website, API, database, TLS, backup freshness, and Stripe webhook retry exhaustion. A reliable integration needs independent heartbeat and backup evidence and an out-of-band incident channel.
- Run scoped ESLint and the notification, worker, RBAC, and security test files listed in the project index. Validate migrations and SQL concurrency in a disposable SQL Server copy. Then verify browser permission, a test delivery, account switch, and deep-link authorization on an HTTPS test origin. Fixture checks exercise behavior without authorizing production payments, supplier orders, or notifications.
- The owner intelligence alerts use recorded sales after refunds, including tax and shipping. They do not provide net profit or currency conversion. The verified contribution-loss check can flag cases where paid supplier costs alone exceed the sale. Full profitability and margin alerts require complete, reconciled costs.

## Event coverage

The matrix distinguishes local fixture coverage from events that need a configured data source or an authorized SQL Server verification run. A registry entry alone does not enable an event.

The local verification run passed 35 focused tests, scoped dashboard ESLint, and an isolated Next.js production build. All 119 requested events have matrix entries. The new SQL batches were inspected and checked against both bootstrap arrangements. SQL Server execution, live Stripe and CJ delivery, desktop and mobile browser checks, and real push acceptance require an approved test environment.


| Priority | Event | Status | Trigger or dependency |
| --- | --- | --- | --- |
| P0 | `payment.gateway_unavailable` | Implemented but requires external configuration | Observed Stripe session creation failure or checkout dependency error. Requires configured checkout provider. |
| P0 | `payment.captured_without_order` | Implemented but requires external configuration | Stripe signed webhook or recorded checkout history. The scheduled exception includes the checkout reference for reconciliation. Requires configured Stripe events and SQL worker validation. |
| P0 | `payment.duplicate_charge` | Implemented and tested | Signed Stripe capture validation. Local conflict classification fixtures. |
| P0 | `payment.amount_mismatch` | Implemented and tested | Signed Stripe capture validation. Local conflict classification fixtures. |
| P0 | `payment.failure_spike` | Implemented but requires external configuration | Stripe signed webhook or recorded checkout history. The scheduled exception includes the checkout reference for reconciliation. Requires configured Stripe events and SQL worker validation. |
| P0 | `payment.webhook_permanently_failed` | Blocked by missing integration | Requires verified provider end-of-retries telemetry. A local webhook error alone does not prove retries are exhausted. |
| P0 | `payment.account_restricted` | Implemented but requires external configuration | Stripe signed webhook or recorded checkout history. The scheduled exception includes the checkout reference for reconciliation. Requires configured Stripe events and SQL worker validation. |
| P0 | `payment.payout_failed` | Implemented and tested | Signed payout event classifier. Local fixture and signed provider event configuration for deployment. |
| P0 | `payment.refund_failed` | Implemented but requires external configuration | Stripe signed webhook or recorded checkout history. The scheduled exception includes the checkout reference for reconciliation. Requires configured Stripe events and SQL worker validation. |
| P0 | `payment.chargeback_opened` | Implemented but requires external configuration | Stripe signed webhook or recorded checkout history. The scheduled exception includes the checkout reference for reconciliation. Requires configured Stripe events and SQL worker validation. |
| P0 | `payment.dispute_deadline_approaching` | Implemented but requires external configuration | Stripe signed webhook or recorded checkout history. The scheduled exception includes the checkout reference for reconciliation. Requires configured Stripe events and SQL worker validation. |
| P0 | `order.paid_but_not_submitted_to_supplier` | Implemented but requires external configuration | Live CJ response, status transition, or durable fulfillment and tracking record. Requires existing live CJ integration, sandbox or fixture verification before rollout. |
| P0 | `order.fulfillment_failed` | Pending implementation | A production producer and verification are pending. |
| P0 | `order.suspicious_activity` | Pending implementation | A production producer and verification are pending. |
| P0 | `order.duplicate_fulfillment` | Implemented but requires external configuration | Live CJ response, status transition, or durable fulfillment and tracking record. Requires existing live CJ integration, sandbox or fixture verification before rollout. |
| P0 | `order.negative_profit` | Implemented but requires external configuration | Verified paid supplier bills alone exceed gross order total in the same currency. Requires reconciled supplier bills. |
| P0 | `order.fulfillment_deadline_exceeded` | Pending implementation | A production producer and verification are pending. |
| P0 | `cj.order_creation_failed` | Implemented but requires external configuration | Live CJ response, status transition, or durable fulfillment and tracking record. Requires existing live CJ integration, sandbox or fixture verification before rollout. |
| P0 | `cj.order_sync_failed` | Implemented but requires external configuration | Live CJ response, status transition, or durable fulfillment and tracking record. Requires existing live CJ integration, sandbox or fixture verification before rollout. |
| P0 | `cj.insufficient_balance` | Implemented and tested | CJ insufficient-balance response. Local incident grouping and duplicate-key fixtures. |
| P0 | `cj.supplier_cancelled_order` | Implemented but requires external configuration | Live CJ response, status transition, or durable fulfillment and tracking record. Requires existing live CJ integration, sandbox or fixture verification before rollout. |
| P0 | `cj.supplier_rejected_order` | Implemented but requires external configuration | Live CJ response, status transition, or durable fulfillment and tracking record. Requires existing live CJ integration, sandbox or fixture verification before rollout. |
| P0 | `cj.paid_order_product_unavailable` | Implemented but requires external configuration | Live CJ response, status transition, or durable fulfillment and tracking record. Requires existing live CJ integration, sandbox or fixture verification before rollout. |
| P0 | `cj.shipping_method_unavailable` | Implemented but requires external configuration | Live CJ response, status transition, or durable fulfillment and tracking record. Requires existing live CJ integration, sandbox or fixture verification before rollout. |
| P0 | `cj.product_mapping_broken` | Implemented but requires external configuration | Live CJ response, status transition, or durable fulfillment and tracking record. Requires existing live CJ integration, sandbox or fixture verification before rollout. |
| P0 | `cj.authentication_failed` | Implemented but requires external configuration | Live CJ response, status transition, or durable fulfillment and tracking record. Requires existing live CJ integration, sandbox or fixture verification before rollout. |
| P0 | `cj.api_unavailable` | Implemented but requires external configuration | Live CJ response, status transition, or durable fulfillment and tracking record. Requires existing live CJ integration, sandbox or fixture verification before rollout. |
| P0 | `cj.inventory_sync_permanently_failed` | Blocked by missing integration | Requires durable CJ inventory or price history, wallet or permanent job-failure telemetry. |
| P0 | `store.checkout_unavailable` | Implemented but requires external configuration | Observed Stripe session creation failure or checkout dependency error. Requires configured checkout provider. |
| P0 | `store.website_unavailable` | Blocked by missing integration | Independent uptime or backup monitor and an out-of-band incident channel are required. |
| P0 | `store.api_unavailable` | Blocked by missing integration | Independent uptime or backup monitor and an out-of-band incident channel are required. |
| P0 | `store.database_unavailable` | Blocked by missing integration | Independent uptime or backup monitor and an out-of-band incident channel are required. |
| P0 | `store.critical_background_job_failed` | Implemented but requires external configuration | Scheduled worker failure or observed terminal provider failure ratio. Push-outage cards use inbox delivery. |
| P0 | `store.backup_failed` | Blocked by missing integration | Independent uptime or backup monitor and an out-of-band incident channel are required. |
| P0 | `store.notification_delivery_outage` | Implemented but requires external configuration | Scheduled worker failure or observed terminal provider failure ratio. Push-outage cards use inbox delivery. |
| P0 | `security.owner_password_changed` | Pending implementation | A production producer and verification are pending. |
| P0 | `security.admin_permissions_changed` | Implemented but requires external configuration | Durable security audit evidence. Requires migrated audit and inbox schemas and a running worker for aggregate rules. |
| P0 | `security.two_factor_disabled` | Blocked by missing integration | Requires trusted account-security or payout-account change telemetry and a corresponding management workflow. |
| P0 | `security.payment_settings_changed` | Implemented but requires external configuration | Durable security audit evidence. Requires migrated audit and inbox schemas and a running worker for aggregate rules. |
| P0 | `security.payout_account_changed` | Blocked by missing integration | Requires trusted account-security or payout-account change telemetry and a corresponding management workflow. |
| P0 | `security.suspicious_admin_activity` | Pending implementation | A production producer and verification are pending. |
| P0 | `security.unauthorized_access` | Implemented but requires external configuration | Durable security audit evidence. Requires migrated audit and inbox schemas and a running worker for aggregate rules. |
| P0 | `security.bulk_data_export` | Pending implementation | A production producer and verification are pending. |
| P1 | `order.new_paid` | Implemented and tested | Paid order producer and checkout recovery share one event key. Local producer fixtures. |
| P1 | `order.high_value` | Implemented and tested | Paid order producer and checkout recovery share one event key. Local producer fixtures. |
| P1 | `order.cancelled` | Pending implementation | A production producer and verification are pending. |
| P1 | `order.manual_review_required` | Pending implementation | A production producer and verification are pending. |
| P1 | `order.invalid_shipping_address` | Pending implementation | A production producer and verification are pending. |
| P1 | `order.modification_requested` | Pending implementation | A production producer and verification are pending. |
| P1 | `order.processing_delayed` | Pending implementation | A production producer and verification are pending. |
| P1 | `cj.wallet_balance_low` | Blocked by missing integration | Requires durable CJ inventory or price history, wallet or permanent job-failure telemetry. |
| P1 | `cj.order_awaiting_payment` | Implemented but requires external configuration | Live CJ response, status transition, or durable fulfillment and tracking record. Requires existing live CJ integration, sandbox or fixture verification before rollout. |
| P1 | `cj.product_price_increased` | Blocked by missing integration | Requires durable CJ inventory or price history, wallet or permanent job-failure telemetry. |
| P1 | `cj.shipping_cost_increased` | Blocked by missing integration | Requires durable CJ inventory or price history, wallet or permanent job-failure telemetry. |
| P1 | `cj.product_discontinued` | Blocked by missing integration | Requires durable CJ inventory or price history, wallet or permanent job-failure telemetry. |
| P1 | `cj.product_out_of_stock` | Blocked by missing integration | Requires durable CJ inventory or price history, wallet or permanent job-failure telemetry. |
| P1 | `cj.variant_unavailable` | Blocked by missing integration | Requires durable CJ inventory or price history, wallet or permanent job-failure telemetry. |
| P1 | `cj.processing_delayed` | Implemented but requires external configuration | Live CJ response, status transition, or durable fulfillment and tracking record. Requires existing live CJ integration, sandbox or fixture verification before rollout. |
| P1 | `cj.tracking_sync_failed` | Implemented but requires external configuration | Live CJ response, status transition, or durable fulfillment and tracking record. Requires existing live CJ integration, sandbox or fixture verification before rollout. |
| P1 | `cj.token_expiring` | Blocked by missing integration | Requires durable CJ inventory or price history, wallet or permanent job-failure telemetry. |
| P1 | `product.profit_margin_below_target` | Blocked by missing integration | Requires historical traffic, checkout funnel or complete reconciled costs with sufficient coverage. |
| P1 | `product.selling_below_cost` | Pending implementation | A production producer and verification are pending. |
| P1 | `product.no_shipping_options` | Pending implementation | A production producer and verification are pending. |
| P1 | `product.inventory_low` | Pending implementation | A production producer and verification are pending. |
| P1 | `product.price_anomaly` | Pending implementation | A production producer and verification are pending. |
| P1 | `shipping.tracking_missing` | Implemented but requires external configuration | Live CJ response, status transition, or durable fulfillment and tracking record. Requires existing live CJ integration, sandbox or fixture verification before rollout. |
| P1 | `shipping.tracking_invalid` | Blocked by missing integration | Requires verified carrier tracking checkpoints and exception classifications. |
| P1 | `shipping.no_movement` | Blocked by missing integration | Requires verified carrier tracking checkpoints and exception classifications. |
| P1 | `shipping.delivery_delayed` | Blocked by missing integration | Requires verified carrier tracking checkpoints and exception classifications. |
| P1 | `shipping.delivery_failed` | Blocked by missing integration | Requires verified carrier tracking checkpoints and exception classifications. |
| P1 | `shipping.returned_to_sender` | Blocked by missing integration | Requires verified carrier tracking checkpoints and exception classifications. |
| P1 | `shipping.package_lost` | Blocked by missing integration | Requires verified carrier tracking checkpoints and exception classifications. |
| P1 | `shipping.customs_issue` | Blocked by missing integration | Requires verified carrier tracking checkpoints and exception classifications. |
| P1 | `customer.new_support_ticket` | Implemented but requires external configuration | Support, registered-account, or moderated-review write. Requires inbox migration and sandbox workflow verification. |
| P1 | `customer.new_message` | Implemented but requires external configuration | Support, registered-account, or moderated-review write. Requires inbox migration and sandbox workflow verification. |
| P1 | `customer.refund_requested` | Implemented but requires external configuration | Support, registered-account, or moderated-review write. Requires inbox migration and sandbox workflow verification. |
| P1 | `customer.return_requested` | Implemented but requires external configuration | Support, registered-account, or moderated-review write. Requires inbox migration and sandbox workflow verification. |
| P1 | `customer.complaint_received` | Pending implementation | A production producer and verification are pending. |
| P1 | `customer.support_deadline_exceeded` | Implemented but requires external configuration | Support, registered-account, or moderated-review write. Requires inbox migration and sandbox workflow verification. |
| P1 | `customer.negative_review` | Implemented but requires external configuration | Support, registered-account, or moderated-review write. Requires inbox migration and sandbox workflow verification. |
| P1 | `customer.multiple_product_complaints` | Pending implementation | A production producer and verification are pending. |
| P1 | `finance.payout_delayed` | Pending implementation | A production producer and verification are pending. |
| P1 | `finance.reconciliation_mismatch` | Pending implementation | A production producer and verification are pending. |
| P1 | `finance.cash_flow_shortage` | Pending implementation | A production producer and verification are pending. |
| P1 | `finance.refund_rate_high` | Pending implementation | A production producer and verification are pending. |
| P1 | `security.new_admin_login_device` | Blocked by missing integration | Requires trusted account-security or payout-account change telemetry and a corresponding management workflow. |
| P1 | `security.multiple_failed_logins` | Implemented but requires external configuration | Durable security audit evidence. Requires migrated audit and inbox schemas and a running worker for aggregate rules. |
| P1 | `security.admin_account_created` | Implemented but requires external configuration | Durable security audit evidence. Requires migrated audit and inbox schemas and a running worker for aggregate rules. |
| P2 | `order.created` | Pending implementation | Paid checkout creation and successful payment already use the shared paid-order notification. Independent opt-in variants are pending. |
| P2 | `order.shipped` | Implemented but requires external configuration | Live CJ response, status transition, or durable fulfillment and tracking record. Requires existing live CJ integration, sandbox or fixture verification before rollout. |
| P2 | `order.delivered` | Implemented but requires external configuration | Live CJ response, status transition, or durable fulfillment and tracking record. Requires existing live CJ integration, sandbox or fixture verification before rollout. |
| P2 | `payment.successful` | Pending implementation | Paid checkout creation and successful payment already use the shared paid-order notification. Independent opt-in variants are pending. |
| P2 | `payment.refund_completed` | Implemented but requires external configuration | Stripe signed webhook or recorded checkout history. The scheduled exception includes the checkout reference for reconciliation. Requires configured Stripe events and SQL worker validation. |
| P2 | `finance.payout_received` | Implemented but requires external configuration | Stripe signed webhook or recorded checkout history. The scheduled exception includes the checkout reference for reconciliation. Requires configured Stripe events and SQL worker validation. |
| P2 | `customer.registered` | Implemented but requires external configuration | Support, registered-account, or moderated-review write. Requires inbox migration and sandbox workflow verification. |
| P2 | `customer.returning_purchase` | Pending implementation | A production producer and verification are pending. |
| P2 | `customer.new_review` | Implemented but requires external configuration | Support, registered-account, or moderated-review write. Requires inbox migration and sandbox workflow verification. |
| P2 | `product.back_in_stock` | Pending implementation | A production producer and verification are pending. |
| P2 | `product.fast_selling` | Pending implementation | A production producer and verification are pending. |
| P2 | `product.import_completed` | Pending implementation | A production producer and verification are pending. |
| P2 | `promotion.expiring` | Pending implementation | A production producer and verification are pending. |
| P2 | `promotion.usage_limit_reached` | Pending implementation | A production producer and verification are pending. |
| P2 | `marketing.campaign_completed` | Pending implementation | A production producer and verification are pending. |
| P2 | `marketing.abandoned_cart_recovered` | Pending implementation | A production producer and verification are pending. |
| P3 | `analytics.revenue_drop` | Implemented and tested | Comparable complete calendar windows, one currency, sample minimum, decimal-safe tests. Owner opt-in. |
| P3 | `analytics.revenue_growth` | Implemented and tested | Comparable complete calendar windows, one currency, sample minimum, decimal-safe tests. Owner opt-in. |
| P3 | `analytics.conversion_rate_drop` | Blocked by missing integration | Requires historical traffic, checkout funnel or complete reconciled costs with sufficient coverage. |
| P3 | `analytics.unexpected_zero_orders` | Pending implementation | A production producer and verification are pending. |
| P3 | `analytics.traffic_drop` | Blocked by missing integration | Requires historical traffic, checkout funnel or complete reconciled costs with sufficient coverage. |
| P3 | `analytics.checkout_abandonment_spike` | Blocked by missing integration | Requires historical traffic, checkout funnel or complete reconciled costs with sufficient coverage. |
| P3 | `analytics.refund_rate_spike` | Pending implementation | A production producer and verification are pending. |
| P3 | `analytics.profit_decline` | Blocked by missing integration | Requires historical traffic, checkout funnel or complete reconciled costs with sufficient coverage. |
| P3 | `analytics.negative_daily_profit` | Blocked by missing integration | Requires historical traffic, checkout funnel or complete reconciled costs with sufficient coverage. |
| P3 | `analytics.trending_product` | Pending implementation | A production producer and verification are pending. |
| P3 | `analytics.sales_target_reached` | Pending implementation | A production producer and verification are pending. |
| P3 | `analytics.cash_flow_warning` | Pending implementation | A production producer and verification are pending. |
| P3 | `analytics.daily_summary` | Implemented but requires external configuration | Owner opt-in and saved timezone. Complete periods and recorded sales grouped in the configured currency. |
| P3 | `analytics.weekly_summary` | Implemented but requires external configuration | Owner opt-in and saved timezone. Complete periods and recorded sales grouped in the configured currency. |
| P3 | `analytics.monthly_summary` | Implemented but requires external configuration | Owner opt-in and saved timezone. Complete periods and recorded sales grouped in the configured currency. |
