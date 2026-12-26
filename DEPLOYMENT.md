# Production Deployment Guide

## Stack and prerequisites

- Next.js 16 App Router, React 19, TypeScript 5, Tailwind CSS 4.
- Node.js 22 LTS (22.6 or newer for the native test runner) and npm.
- MongoDB with multi-document transaction support: MongoDB Atlas or a replica set.
- An HTTPS hostname, an SMTP account, and an SMM provider account/API key.
- Razorpay is optional until live wallet top-ups are enabled.

The app uses Next.js Route Handlers, Mongoose, and JWT sessions. It is not a static
export. MongoDB stores application data, so no local disk is required for user data.
The in-process order worker requires a persistent Node process; serverless deployments
must disable it and call the worker endpoints from an external scheduler capable of
authenticated HTTP POST requests.

## Local setup and checks

```sh
npm ci
cp .env.example .env
# Fill local-only values in .env; never commit it.
npm run dev
```

Before deployment, run:

```sh
npm run lint
npm run typecheck
npm test
npm run build
```

Production runs with `npm run start` after a successful build. Use the same Node major
version for build and runtime.

## Production environment

Configure these values in the hosting platform's encrypted environment-variable store.
Do not upload or commit `.env`. Production startup rejects missing or weak required
configuration, a non-HTTPS public URL, an incomplete Razorpay configuration, and a
MongoDB deployment without transaction support.

Generate each secret separately; do not reuse or copy one value between variables.
Run each command locally and store its output only in the matching secret-store entry:

```sh
# JWT_SECRET
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
# ACCOUNT_ENCRYPTION_KEY
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
# CRON_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

| Variable | Required | Guidance |
| --- | --- | --- |
| `NODE_ENV` | Yes | Set to `production` in the production runtime. |
| `MONGODB_URI` | Yes | Atlas `mongodb+srv://...` or a replica-set URI containing `replicaSet=...`. Use a dedicated least-privilege DB user and network allowlist. |
| `JWT_SECRET` | Yes | 48 random bytes or stronger. Server-only; do not expose as `NEXT_PUBLIC_*`. Rotating it invalidates existing sessions. |
| `ADMIN_EMAIL` | Yes | Real email for the single bootstrap admin; never use the `.env.example` placeholder. |
| `ADMIN_PASSWORD` | Yes | Bootstrap password (minimum 12 characters and at least 3 character classes); use a unique high-entropy password and change it if it has been disclosed. |
| `ACCOUNT_ENCRYPTION_KEY` | Yes | Separate random secret, at least 32 characters; protects encrypted connected-account tokens. Losing it makes existing encrypted tokens unreadable. |
| `CRON_SECRET` | Yes | Separate random secret, at least 32 characters; send only as `x-cron-secret` to worker endpoints. |
| `FRONTEND_URL` | Yes | Canonical public origin, for example `https://panel.example.com`; must be HTTPS. Used in email links and CSRF origin validation. |
| `SMM_API_KEY` | Yes for live ordering | Provider credential; server-only. |
| `SMM_API_URL` | Optional | Defaults to `https://ethicalsmm.com/api/v2`. Production overrides must use HTTPS and must not contain URL credentials. |
| `SMTP_HOST` | Yes | SMTP server for verification and password-recovery emails. |
| `SMTP_PORT` | Optional | Defaults to `587`; port 587 requires STARTTLS, while 465 uses implicit TLS. |
| `SMTP_USER` / `SMTP_PASS` | Yes | Server-only SMTP credentials. |
| `TRUST_PROXY` | Optional | Default `false`. Set to `true` only when exactly one trusted proxy sets forwarding headers and client IPs correctly. |
| `ORDER_WORKER_ENABLED` | Optional | Defaults to enabled. Set to `false` on serverless/ephemeral hosts and use an external scheduler. |
| `ORDER_WORKER_INTERVAL_MS` | Optional | In-process worker interval; values below 15 seconds use the default 60 seconds. |
| `HEALTH_SECRET` | Optional | Protects the extended `/api/health` diagnostics; never expose it publicly. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Optional, as a pair | Configure only if Google sign-in is enabled. Set the production callback URL in Google Cloud Console to `https://<domain>/api/auth/google/callback`. |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` | Optional, as a pair | Leave unset until live payments are approved. Server-only secret. |
| `NEXT_PUBLIC_RAZORPAY_KEY_ID` | When Razorpay is enabled | Must equal `RAZORPAY_KEY_ID`; this public key is embedded in the browser bundle, so set it at build and runtime. |
| `RAZORPAY_WEBHOOK_SECRET` | When Razorpay is enabled | Use the webhook secret from Razorpay; configure the `payment.captured` event for `/api/payment/webhook`. |
| `GOOGLE_JWKS_URL` / `GOOGLE_TOKEN_URL` | Tests only | Never set in deployment; overrides are honored only when `NODE_ENV=test`. |

When Razorpay is not enabled, leave all four Razorpay variables unset. The production
wallet UI and payment endpoints remain disabled; development-only simulated payments
must not be used to issue production credits.

## Database setup

1. Create a dedicated production MongoDB database and user.
2. Enable TLS, restrict inbound network access to the application host, and ensure the
   deployment is a replica set (Atlas clusters are replica sets).
3. Set `MONGODB_URI` in the hosting secret store. URL-encode special characters in URI
   credentials.
4. Start the application. Startup connects to MongoDB, checks transaction support, and
   creates the initial site settings and the configured bootstrap administrator.
5. Confirm the database contains exactly one admin. The app refuses startup if additional
   administrator accounts exist. Do not run `scripts/reset-app-data.mjs --apply` against
   production; its apply mode deletes application records.
6. In the admin settings UI, sync the real provider catalogue before enabling customer
   ordering. Production does not seed the development/example catalogue.

Mongoose schema indexes cover unique emails, provider/payment IDs, idempotency keys,
rate-limit expiry, and common list queries. Do not use `syncIndexes()` against production
without a reviewed migration and backup; it may remove indexes not present in code.

## Host and domain configuration

No host-specific deployment file is present. Deploy as a Node.js web service capable of
running the Next.js server and instrumentation. Set build and runtime environment
variables in the platform dashboard, attach the public HTTPS domain, and configure the
platform's TLS certificate/redirect-to-HTTPS behavior.

For a persistent Node host, the in-process order scheduler can remain enabled. For
serverless or ephemeral hosts:

1. Set `ORDER_WORKER_ENABLED=false`.
2. Configure an external scheduler to POST to both
   `https://<domain>/api/orders/process` and, when scheduled posts are used,
   `https://<domain>/api/posts/process`.
3. Send `x-cron-secret: <CRON_SECRET>` and use a cadence suitable for your order/post
   workload. Never put the secret in a public URL or client-side code.

The order worker runs every 60 seconds by default (minimum 15 seconds) and processes
bounded batches of up to 25 by default, with a maximum of 50. It handles pending order
submission/recovery and status polling. Scheduled posts have no in-process timer; call
`/api/posts/process` once per minute. Both process endpoints use the same `CRON_SECRET`
header but separate rate-limit buckets (two calls per minute per endpoint/IP).

The worker records state in MongoDB and uses leases/idempotency to tolerate overlapping
calls. Scheduled posts are atomically claimed from `scheduled` to `processing`. Do not
rely on an in-memory timer or local filesystem for durable work.

Compatible hosting:

- A persistent Node.js service, container, or VPS can run the in-process order worker.
- A serverless/ephemeral Next.js host can use an external HTTP scheduler that supports
  POST and custom headers, with `ORDER_WORKER_ENABLED=false`.
- Vercel Cron is not directly compatible with these POST-only endpoints: it invokes
  cron routes using GET ([Vercel documentation](https://vercel.com/docs/schedules/cron-jobs)).
  Use a separate POST-capable scheduler or a persistent Node host.

## Release and post-deployment verification

1. Back up the database and review pending schema/data changes.
2. Set production environment variables and build the exact release commit:

   ```sh
   npm ci
   npm run lint
   npm run typecheck
   npm test
   npm run build
   npm run start
   ```

3. Verify `GET /api/health` returns `{"ok":true}`. With `HEALTH_SECRET`, verify the
   private diagnostics endpoint from a trusted operator environment.
4. Sign in at `/login` using the configured admin email. There is no separate admin
   login route. Confirm `/admin/dashboard` is inaccessible to an unauthenticated user.
5. Test email verification and password recovery using the production SMTP service.
6. Confirm the real provider catalogue is present; place a controlled low-value order
   only after provider credentials and worker scheduling are validated.
7. Confirm wallet top-ups are unavailable until Razorpay credentials and webhook are
   deliberately configured. For Razorpay go-live, use provider-approved live keys and
   validate the captured-payment webhook before accepting payments.
8. Review host logs for startup, MongoDB transaction support, mail delivery, provider,
   and worker errors. Never copy environment values or tokens into tickets/logs.

The health endpoint's public response is intentionally minimal. A successful health ping
does not prove that SMTP, the SMM provider, the scheduler, or payment integrations work.

## Security checklist

- [ ] Use unique production secrets from a secrets manager; rotate any values disclosed
  in a terminal, editor selection, chat, or logs.
- [ ] Use a non-placeholder admin email and a unique strong admin password.
- [ ] Use HTTPS for the site, MongoDB, SMTP transport, and provider API.
- [ ] Keep `.env` ignored and verify it is not tracked (`git check-ignore .env`).
- [ ] Restrict MongoDB network access and use a least-privilege database account.
- [ ] Keep Razorpay server and webhook secrets server-only.
- [ ] Configure `TRUST_PROXY` only after verifying proxy forwarding behavior.
- [ ] Disable the in-process worker on ephemeral/serverless platforms and secure cron
  calls with `CRON_SECRET`.
- [ ] Keep production backups and test restore procedures.
- [ ] Do not run destructive reset scripts or unreviewed index/schema changes in prod.

## Rollback

1. Stop or pause background workers and customer order intake if the release could
   create inconsistent external provider work.
2. Redeploy the last known-good application build and restore its matching environment
   configuration; never paste secrets into source control.
3. Do not automatically roll back MongoDB data or drop collections/indexes. Review the
   release's schema compatibility first, restore from a verified backup only through a
   documented recovery plan, and reconcile in-flight provider orders before resuming.
4. Verify health, admin authentication, email, provider connectivity, and worker state
   before reopening customer traffic.

## Troubleshooting

- **Startup rejects environment:** inspect the reported variable names; generate new
  random secrets and confirm `FRONTEND_URL` is the canonical HTTPS origin.
- **Startup reports no transaction support:** use Atlas or configure a replica set and
  include its name in `MONGODB_URI`.
- **Login sessions stop working after a release:** confirm `JWT_SECRET` was not rotated
  unintentionally; intentional rotation invalidates old sessions.
- **Connected-account tokens cannot be decrypted:** restore the original
  `ACCOUNT_ENCRYPTION_KEY` from the secret manager; changing it is a key rotation that
  requires a planned re-encryption/migration.
- **Verification/reset emails are not delivered:** check SMTP host, port, credentials,
  STARTTLS support, sender authorization, and provider logs.
- **Orders remain queued:** verify the SMM provider URL/key, mapped service IDs, and
  worker scheduler or external cron configuration.
- **Wallet top-up is disabled:** this is expected without Razorpay. When enabling it,
  configure all required Razorpay values and webhook before redeploying.
