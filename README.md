# SPATRYX Backend

Backend API for **SPATRYX**, a real-estate marketplace and property-services platform.

Stack: **Node.js · Express 5 · TypeScript (ESM) · Zod 4 · Prisma 7 · PostgreSQL (Supabase) · Socket.IO · JWT · Pino · Swagger/OpenAPI**.

> Status: **Phase 3 core (listings, agents) implemented.** See [Implementation status](#implementation-status).

---

## Architecture

Layered, domain-oriented architecture. Business logic lives in services; controllers only handle HTTP; routes wire middleware; Zod schemas validate input.

```
prisma/
  schema.prisma          # Prisma 7 schema (foundation for all domains)
  seed.ts                # Permissions, Nigerian states, optional super admin
prisma.config.ts         # Prisma 7 CLI config (migrations use DIRECT_URL)
src/
  app.ts                 # Express app factory (testable)
  server.ts              # HTTP server + Socket.IO + graceful shutdown
  config/                # env validation, constants
  database/              # single shared PrismaClient (pg driver adapter)
  docs/                  # OpenAPI builder + Swagger UI mount
  modules/               # business domains (health implemented; others phased)
    health/
  routes/                # central route registry (mounts modules at root paths)
  shared/
    constants/           # RBAC permissions & role mappings
    errors/              # AppError hierarchy
    middleware/          # auth, validation, errors, rate limit, request id
    services/            # logger, email, sms, notifications, storage, paystack, audit
    types/               # auth context types
    utils/               # api responses, pagination, jwt, crypto, bigint
    validators/          # request validation helpers
  sockets/               # /chat and /admin-chat namespaces
  types/                 # Express request augmentation
tests/                   # Vitest + Supertest
```

Every domain under `src/modules` follows: `*.routes.ts`, `*.controller.ts`, `*.service.ts`, `*.validation.ts`, `*.types.ts`.

---

## Prerequisites

- Node.js **>= 22** (developed on Node 24)
- A **Supabase** project (PostgreSQL)
- npm

## 1. Supabase database configuration

This project uses **Supabase PostgreSQL** with the Prisma **`@prisma/adapter-pg`** driver adapter.

You need **two** connection strings from the Supabase dashboard:

1. Go to **Project Settings → Database → Connection string**.
2. Copy the **Connection pooling** URI → `DATABASE_URL` (used by the running app).
   - Host looks like `aws-0-<region>.pooler.supabase.com`
   - Prefer the transaction pooler on port `6543` with `?pgbouncer=true&connection_limit=1`
3. Copy the **Direct connection** URI → `DIRECT_URL` (used **only** by Prisma migrations/admin scripts).
   - Host looks like `db.<project-ref>.supabase.co:5432`

Never commit real credentials. `.env` is git-ignored.

## 2. Environment variables

```bash
cp .env.example .env
```

Then fill in `.env`. Generate strong JWT secrets (do not reuse them):

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Required for the API to boot:

- `DATABASE_URL` — Supabase pooled connection string
- `DIRECT_URL` — Supabase direct connection string (migrations)
- `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` (customer auth, ≥32 chars)
- `ADMIN_JWT_ACCESS_SECRET`, `ADMIN_JWT_REFRESH_SECRET` (admin auth, ≥32 chars)

Optional integrations (email, SMS, Paystack, Google, storage) are validated only where used; see `.env.example` for the full list.

## 3. Install & database setup

```bash
npm install                # also runs `prisma generate`
npm run prisma:validate    # validate the schema
npm run prisma:generate    # (re)generate the Prisma 7 client into src/generated/prisma

# Local/dev migrations (uses DIRECT_URL). Do NOT run against production without approval.
npm run migrate:dev
npm run db:seed
```

> **Migrations are not run automatically and must not be applied to remote/production databases without explicit approval.**

## 4. Run

```bash
npm run dev      # tsx watch
npm run build    # tsc -> dist
npm start        # node dist/server.js
```

- API root: `http://localhost:4000/`
- Health: `GET /health/live` (no DB) and `GET /health` / `GET /health/ready` (DB readiness)
- Swagger UI: **`http://localhost:4000/api-docs`**
- OpenAPI JSON: **`http://localhost:4000/api-docs.json`**

### Authorizing in Swagger UI

1. Obtain a customer JWT (`Authorization: Bearer <token>`) for customer endpoints, or an admin JWT for `/admin` endpoints.
2. Click **Authorize**, paste the token for **bearerAuth** (customer) or **adminBearerAuth** (admin).
3. Admin and customer tokens are deliberately in **separate audiences/secrets** — a customer token cannot authenticate against admin routes.

## Scripts

| Script | Description |
| --- | --- |
| `npm run dev` | Start in watch mode |
| `npm run build` / `npm start` | Compile / run compiled output |
| `npm run typecheck` | TypeScript check (`tsc --noEmit`) |
| `npm run lint` | Currently aliases typecheck |
| `npm test` | Run Vitest |
| `npm run prisma:generate` | Generate Prisma client |
| `npm run prisma:validate` | Validate schema |
| `npm run migrate:dev` | Create/apply dev migration (DIRECT_URL) |
| `npm run migrate:deploy` | Apply migrations (DIRECT_URL) |
| `npm run db:push` | Push schema without migration (dev) |
| `npm run db:seed` | Seed reference data |
| `npm run db:studio` | Prisma Studio |

## Data model (initial foundation)

The schema models the full domain surface from the specification, including: users (buyers/agents), agent verification & documents, refresh tokens, OTPs, devices, notifications, admin staff, admin 2FA tokens, RBAC (permissions/role permissions/overrides), audit logs, states/LGAs, categories, amenities, listings/photos/views/saved, conversations/participants/messages/receipts, payments/webhook events/payment methods, subscription plans/subscriptions/promo codes/listing credit packages & ledger, service categories/providers/services/requests/deliverables/reviews, escrow, deals/commissions, agent wallets/wallet ledger/payout accounts/withdrawals, disputes, articles/categories, FAQs, legal pages, banners, platform settings, and referrals.

Financial amounts use **BigInt kobo** (minor units) — never floating point. Wallet changes are modeled as a **ledger** (`WalletTransaction`).

---

## Implementation status

**Phase 1 — foundation: complete**

- [x] Express 5 + TypeScript ESM project, layered structure
- [x] Prisma 7 config, `prisma-client` generator, `@prisma/adapter-pg`, single client instance
- [x] Initial comprehensive schema (validated & formatted)
- [x] Zod environment validation
- [x] Pino structured logging, request IDs, pino-http
- [x] Helmet, CORS, cookie parser, global rate limiting
- [x] Centralized error handling + consistent API response envelope
- [x] Swagger UI at `/api-docs` (+ `/api-docs.json`) with customer & admin bearer schemes
- [x] Health/liveness/readiness endpoints
- [x] Customer + admin JWT utilities and auth middleware (separate audiences)
- [x] Socket.IO namespaces `/chat` and `/admin-chat` scaffolded (JWT handshake auth, rooms, messaging persistence, typing, read receipts, admin assignment)
- [x] Service abstractions: logger, email (Resend), SMS, storage (local + signed URLs), Paystack client/signature, audit, notifications
- [x] RBAC permission constants + seed (permissions, role mappings, Nigerian states, optional super admin)
- [x] Vitest + Supertest test setup with health/Swagger/404 tests

**Phase 1 verification (all green):**

- [x] `npm run typecheck` passes
- [x] `npm test` — 4/4 tests pass
- [x] `npm run build` — compiles to `dist/`
- [x] Compiled app boots against `.env` and `GET /health/live` returns `200`
- [x] `GET /api-docs.json` returns valid OpenAPI `3.0.3` (health path + customer/admin bearer schemes)

**Phase 2 — authentication, customers & public content: complete**

- [x] Auth endpoints: register, verify OTP, resend OTP, change email, login, Google sign-in/incomplete, forgot/verify-reset/reset password, refresh (rotation + reuse detection), logout, logout-all
- [x] Scoped registration/reset/Google tokens; 4-digit email OTP with cooldown + hourly cap + attempt limits; OTP-code debug flag for tests
- [x] Customer profile: get/update me, avatar upload, change password, delete account, notification settings, device registration, saved listings, referral info
- [x] Public config: app, pricing, search filters (backed by `PlatformSetting` with defaults)
- [x] Locations: states, LGAs, geocoding (Google proxy when configured)
- [x] Catalog: listing categories (filtered by listing type), amenities, per-type form schemas
- [x] Content: published articles (search/filter/paginate, view counter, bookmarks), article categories, FAQs, terms/privacy legal pages
- [x] Banks list (+ Paystack sync behind credentials); signed/public local file serving at `/files`
- [x] Seed extended: platform settings, legal pages, FAQs, listing categories, amenities, article categories, subscription plans, property services, Nigerian banks
- [x] Schema additions: `ArticleBookmark`, `Bank`, `Category.listingTypes`, `User.bio`, `Article.readTimeMinutes`
- [x] `npm run typecheck` passes; `npm test` — 12/12 tests pass; `npm run build` passes

**Phase 3 — listings & agents: core complete**

- [x] Discovery: paginated search (text, type, category, state/LGA, price/bedroom/bathroom, furnishing, featured, sort) and featured listings
- [x] Listing detail by id or slug (records views, flattens amenities, exposes safe agent summary)
- [x] Agent listing management: create draft, update (drafts/rejected/pending), soft delete, my listings + detail
- [x] Photo pipeline: multi-upload to storage under `listings/`, remove, reorder, set cover (min 5 to publish, max 20)
- [x] Publish: enforces 5+ photos, consumes a listing credit or requires an active subscription, auto-publishes verified agents and sends unverified agents to `PENDING_REVIEW`, sets 30-day expiry
- [x] Status actions: archive, delist, mark sold, mark rented; saved/unsaved; owner analytics (views, 30-day views, saves)
- [x] Agents: public agent directory (search/paginate), public agent profile with recent published listings, self profile get/update (incl. verification metadata)
- [x] Seed adds listing credit packages (1/5/10)
- [x] `npm test` — 19/19 tests pass; typecheck and build pass

### Blockers / required before later phases

- **Endpoint specification was provided inline in chat but is not persisted in the repo.** Save it to `docs/spec.md` so later phases remain faithful to it.
- **Resend test mode** only delivers to the Resend account owner while `EMAIL_FROM` uses `@resend.dev`. Set `RESEND_FALLBACK_TO` to that inbox for local testing; use a verified custom domain for production delivery.
- **`DIRECT_URL` is not set** in `.env` (only the pooled `DATABASE_URL`). Add the Supabase direct connection string before running migrations.
- **No migrations have been applied** to the Supabase database. Run local/dev migrations only after review/approval.

### Known dependency advisory

- `npm audit` reports 3 high-severity findings in `effect@3.20.0`, pinned by `@prisma/config@7.10.1` (a Prisma **CLI** dependency; not used by the runtime query path via `@prisma/adapter-pg`). The only automated "fix" downgrades Prisma to 6.12.0, which conflicts with the Prisma 7 requirement, so it is intentionally not applied. Patched `effect` releases are 4.x-only and forcing them over Prisma's pinned `3.20.0` is unsafe.

## Security notes

- Admin authentication is fully separate from customer authentication (separate secret + audience).
- All mutating admin actions will be audit-logged (audit service in place).
- Private documents must use signed URLs (`storageService.getSignedUrl`); never expose verification documents publicly.
- Financial state changes must use DB transactions + idempotency (to be implemented in payment/wallet phases).
