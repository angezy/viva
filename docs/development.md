# Development and operations

## Packages and commands

Use npm with a Node version supported by both applications. The locked Next.js 16.3.2 package requires Node 20.9 or later and Apollo Server 5.5.1 requires Node 20 or later. Verify the current engine ranges in the [frontend](../fend/package-lock.json) and [backend](../bend/package-lock.json) locks when changing runtimes.

| Command from the root | What it does |
| --- | --- |
| `npm run install:all` | Installs dependencies for the root and both apps via [install-all.js](../scripts/install-all.js). |
| `npm run dev` | Starts both package dev scripts via [start-dev.js](../scripts/start-dev.js). The backend package script uses Windows `set` syntax. |
| `npm run dev:backend` | Starts just the Express development server from the repository root. |
| `npm run build --prefix fend` | Builds Next into its build output. Use appropriate frontend configuration and inspect build-time data dependencies for the affected pages. |
| `npm start` and `npm run start:frontend` | Starts Express and the built Next app, respectively. Backend binding defaults to port 5000. |
| `npm run db:bootstrap` | Applies schema and system seed changes to the configured SQL Server target. Follow [installation and migration guidance](reusable-store-installation.md) before using it. |

Both backend development commands reload Express when `server.js`, `graphqlSchema.js`, or source files under `bend/config`, `bend/routes`, or `bend/utils` change. Catalog image storage, uploads, and frontend files are outside the watch paths. Restart Express manually after changing environment settings or installing dependencies.

The [root scripts](../package.json), [frontend scripts](../fend/package.json), and [backend scripts](../bend/package.json) define the actual commands. No first-party container, CI pipeline, or hosting manifest surfaced in the repository inventory. Runtime hosts, edge routing, backups, and filesystem durability are operator-managed evidence gaps.

## Configuration

Use the [root example](../.env.example), [backend example](../bend/.env.example), and [frontend example](../fend/.env.example) for variable names. Read the actual consumer to verify defaults and feature-specific requirements.

| Boundary | Required or conditional configuration |
| --- | --- |
| Backend and SQL | [Startup](../bend/server.js) loads dotenv from the process working directory, then `bend/`. [DB config](../bend/config/db.js) takes `DB_SERVER`, `DB_DATABASE`, `DB_USER`, and `DB_PASSWORD` for the configured SQL login. SQL port defaults to 1433, encryption defaults on, and trusting the server certificate is opt-in. Migration commands prefer `MIGRATION_DB_*` in [database.js](../scripts/lib/database.js). |
| Frontend server | `BACKEND_URL` is needed for upstream requests. `JWT_SECRET` must match the backend for authenticated server layouts. Keep `GROQ_API_KEY` and `CHAT_INTERNAL_SECRET` server-only. `NEXT_PUBLIC_*` values are public configuration. See [frontend deployment notes](../fend/README.md). |
| Backend production startup | `NODE_ENV=production` requires `FRONTEND_URL` or `CORS_ORIGINS`, ClamAV-compatible `MALWARE_SCANNER_MODE`, and the required secrets listed in `validateProductionSecurityConfig`. Stripe and Telegram webhook secrets become required when their corresponding production integrations are enabled. |
| Optional providers | [Storefront handlers](../bend/routes/homeroute.js) read Stripe, Google, and checkout configuration. [Integration config](../bend/utils/integrationConfig.js) and [supplier helpers](commerce.md#fulfillment-and-email) govern provider settings and flags. [SendPulse](../bend/utils/sendpulse.js) uses server-side client and sender configuration. The [email worker](../bend/utils/customerEmailAutomation.js) is enabled unless `MARKETING_EMAIL_AUTOMATION_ENABLED=false` and defaults to a 60-second poll. |

Google sign-in requires migration 022. In the Google Cloud OAuth web client, register the public storefront callback `/api/auth/google/callback` using the exact scheme, host, and port in `GOOGLE_REDIRECT_URI`. If omitted, Express derives it from `FRONTEND_URL` and defaults to `http://localhost:3000` in development when both settings are absent. The site that starts sign-in must use the same host as the callback so the browser sends the OAuth state cookie. See the [backend environment example](../bend/.env.example).

Express includes a DB-aware `GET /api/health` in [homeroute](../bend/routes/homeroute.js). Production startup validates security settings, starts the email worker alongside HTTP, and closes the pool at shutdown. `PAID_CHECKOUT_RECOVERY_ENABLED=true` enables the one-minute paid-order recovery cycle after staging verification. It is disabled by default. Review the [security deployment runbook](../SECURITY_DEPLOYMENT_RUNBOOK.md) for restore rehearsal, attachment migration, scanner rollout, and monitoring. Migration plans, verification commands, and upload dry runs may still connect to a database or inspect files. Read the script and confirm the target before invoking it.

## Dashboard browser push

Apply migrations 025 through 027 after the existing baseline, install the locked backend dependencies, and release both apps together. The notification worker handles SQL-backed push delivery and business rules. [Notification deployment and rollback](notification-system.md#deployment-and-rollback).

To enable browser push, generate one stable VAPID key pair with `npm exec --prefix bend -- web-push generate-vapid-keys`. Set `DASHBOARD_PUSH_PUBLIC_KEY`, `DASHBOARD_PUSH_PRIVATE_KEY`, and `DASHBOARD_PUSH_SUBJECT` in the backend environment using the [backend example](../bend/.env.example). Use a real `mailto:` contact or public HTTPS URL for the subject and keep the private key on the server. Serve the dashboard over HTTPS in production and allow outbound HTTPS to the browser push services listed in [dashboardPush](../bend/utils/dashboardPush.js). Changing the key pair requires owners to enable push again on their browsers. [Web Push library](https://github.com/web-push-libs/web-push), [MDN PushManager](https://developer.mozilla.org/en-US/docs/Web/API/PushManager/subscribe).

Authorized staff enable push per browser under Notification settings at `/dashboard/notifications`. Closed dashboard tabs can receive generic alerts while the bound staff session remains valid. Clicking an alert opens its authenticated inbox entry. The delivery queue records provider acceptance and failures, and personal inbox actions apply to each staff account. [Notification system](notification-system.md).

## Verification

| Scope | Smallest useful checks |
| --- | --- |
| Frontend UI or route | `npm run lint --prefix fend`, or run `node node_modules/eslint/bin/eslint.js <file>` from `fend/`. For routing or build boundaries, use the Next build and the affected page or API smoke check against a controlled environment. |
| Backend logic | `node --test bend/test/<file>.test.js` from the root. Pick a [test file](../bend/test) for the security, RBAC, CJ, HyperSKU, or email behavior in scope. Review imports and runtime side effects first, especially tests loading DB configuration. |
| Shared backend changes | `npm test --prefix bend` runs the package suite. It includes a guarded DB integration file. For offline changes, select focused files explicitly. |
| Schema and database security | Read the DDL, update both bootstrap entry points if needed, and inspect [static safeguards](../bend/test/security-static.test.js). `npm run test:security-db --prefix bend` connects and performs write checks when `SECURITY_TEST_DB=true`, `ALLOW_SECURITY_DB_TESTS=true`, and `DB_DATABASE` matches its test-name guard. Use only an approved disposable target. |
| Provider and checkout boundaries | Use the provider test files with stubbed transport for local behavior. Live checkout, webhooks, email, and supplier checks require approved non-production resources and explicit control of outbound effects. |
| Documentation | Check local Markdown links and anchors, confirm named paths, commands, and representative symbols against source, and review staged, unstaged, and newly created files for scope and sensitive values. For incremental work, limit checks to affected documents and links. |

No dedicated first-party frontend test suite or documentation validator surfaced. The database exporters produce artifacts and are unsuitable for read-only link validation.
