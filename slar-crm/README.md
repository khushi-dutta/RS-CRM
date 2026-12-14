# Slar CRM

A full-stack solar company CRM with an Express/TypeScript/Prisma/PostgreSQL backend, a React/Vite/Ant Design/React Query frontend, and a shared `@slar-crm/shared` package.

---

## Monorepo Structure

- `shared/` (`@slar-crm/shared`): Shared TypeScript types, enums, and Zod schemas.
- `backend/` (`@slar-crm/backend`): Express + TypeScript REST & Socket.IO API server with Prisma ORM.
- `frontend/` (`@slar-crm/frontend`): React 18 + Vite + Ant Design web application with route-level code splitting.
- `docs/` (`@slar-crm/docs`): API documentation artifacts.

---

## Prerequisites

- **Node.js** v18+ (tested on Node 20 / 22) and **npm**
- **PostgreSQL** 14+
- **Redis** (optional in local development; required if enabling background queues)

---

## Local Setup

1. Install workspace dependencies from `slar-crm/`:
   ```bash
   npm install
   ```
2. Copy the example environment files and populate your own secrets:
   - `backend/.env.example` -> `backend/.env`
   - `frontend/.env.example` -> `frontend/.env`
3. Generate the Prisma client and build the shared package:
   ```bash
   npx prisma generate --schema=backend/prisma/schema.prisma
   npm run build --workspace=shared
   ```
4. Apply database migrations (see **Database Migrations** below).
5. Start development servers:
   ```bash
   npm run dev:all
   ```
   - Backend API: `http://localhost:4000`
   - Frontend UI: `http://localhost:3000`

---

## Environment Variable Names

> Never commit `.env` files, API keys, or secrets to Git.

### Backend (`backend/.env`)
| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string (`postgres://...?sslmode=require`) |
| `REDIS_URL` | Redis connection URL (set `DISABLE_REDIS=true` locally to run without Redis) |
| `DISABLE_REDIS` | Optional (`true` / `false`) to run without a Redis instance |
| `JWT_SECRET` | Strong random secret (64+ hex bytes) for signing access tokens |
| `JWT_REFRESH_SECRET` | Strong random secret (64+ hex bytes) for signing refresh tokens |
| `FRONTEND_URL` | Comma-separated allowed CORS origins and public proposal link base |
| `BACKEND_URL` | Public backend base URL used in webhooks |
| `INTERNAL_API_KEY` | Internal shared key for webhook authentication |
| `NODE_ENV` | `development` or `production` |
| `PORT` | HTTP server port (default `4000`) |
| `AWS_ACCESS_KEY_ID` | IAM access key for S3 document/signature storage |
| `AWS_SECRET_ACCESS_KEY` | IAM secret key for S3 |
| `AWS_S3_BUCKET_NAME` / `AWS_S3_BUCKET` | Target S3 bucket name |
| `AWS_REGION` | AWS region (e.g. `ap-south-1`) |
| `AADHAAR_ENCRYPTION_KEY` | Optional AES key for Aadhaar encryption (last-4 masking applies if unset) |
| `GOOGLE_MAPS_API_KEY` | Google Maps / Solar API key (restricted to `solar.googleapis.com` in GeoTIFF proxy) |
| `OPENROUTER_API_KEY` | OpenRouter key for proposal chatbot |
| `SENDGRID_API_KEY` | SendGrid API key (delivery workers currently "Coming soon") |
| `SENDGRID_WEBHOOK_VERIFICATION_KEY` | ECDSA public key for raw-body SendGrid webhook verification |
| `META_WHATSAPP_TOKEN` | Meta WhatsApp Cloud API token |
| `META_PHONE_NUMBER_ID` | Meta WhatsApp Phone Number ID |
| `META_WHATSAPP_APP_SECRET` | Meta App Secret for raw-body HMAC-SHA256 webhook verification |
| `ARKA360_API_KEY`, `ARKA360_BASE_URL` | Optional Arka360 integration settings |
| `AI_VOICE_ENABLED`, `BLAND_AI_API_KEY` | Keep `AI_VOICE_ENABLED=false` (feature currently "Coming soon") |

### Frontend (`frontend/.env`)
| Variable | Purpose |
| --- | --- |
| `VITE_API_URL` | Backend `/api` base URL (e.g. `http://localhost:4000/api` or `https://api.yourdomain.com/api`) |
| `VITE_MAPBOX_TOKEN` | Mapbox GL token for site maps |
| `VITE_MAPBOX_PUBLIC_TOKEN` | Mapbox public token |

---

## Creating the First Admin Account

Do **not** leave demo passwords active in production. Create or seed your first real administrator account with a unique strong password:

```bash
cd backend
node -e "
const bcrypt = require('bcryptjs');
const { PrismaClient } = require('@prisma/client');
(async () => {
  const prisma = new PrismaClient();
  const password = await bcrypt.hash(process.env.ADMIN_INITIAL_PASSWORD, 12);
  const admin = await prisma.user.upsert({
    where: { email: 'admin@yourcompany.com' },
    update: { password, role: 'ADMIN', isActive: true },
    create: {
      email: 'admin@yourcompany.com',
      name: 'Company Admin',
      password,
      role: 'ADMIN',
      isActive: true,
    },
  });
  console.log('Admin ready:', admin.id, admin.email);
  await prisma.\$disconnect();
})();
"
```

*(Pass `ADMIN_INITIAL_PASSWORD` via environment variable rather than shell history, and configure Company & Bank details, GST rates, subsidies, and SLA limits under **Admin → System Settings** before closing deals.)*

---

## Database Migrations

- **Fresh database**:
  ```bash
  cd backend
  npx prisma migrate deploy
  ```
- **Existing database**: See [MIGRATION_AND_DECIMAL_PLAN.md](./MIGRATION_AND_DECIMAL_PLAN.md) before applying migrations or converting monetary columns to `Decimal`.

---

## Verification, Build & Lint

```bash
# Type-check both workspaces
npx tsc -p backend/tsconfig.json --noEmit
npx tsc -p frontend/tsconfig.json --noEmit

# Run mocked unit/integration tests (safe without touching a live DB)
cd backend
npx jest src/__tests__/phase1-security.test.ts src/__tests__/phase2-access.test.ts src/__tests__/phase3-money.test.ts src/__tests__/phase4-workflows.test.ts src/__tests__/phase6-lifecycle.test.ts --runInBand --forceExit

# Production build & backend lint
npm run build:all
npm run lint --workspace=backend
```

> **Caution:** `backend/src/__tests__/campaigns.test.ts`, `auth.test.ts`, and `escalation-log.test.ts` connect to `DATABASE_URL` and `campaigns.test.ts` deletes all campaigns. Only run them against a disposable test database, never production.

---

## Production Deployment Checklist

1. Replace all demo passwords, generate new `JWT_SECRET` & `JWT_REFRESH_SECRET` values (forcing everyone to log in again), and rotate any previously exposed third-party keys (`OPENROUTER_API_KEY`, `GOOGLE_MAPS_API_KEY`, Sarvam key).
2. Set `NODE_ENV=production`, `FRONTEND_URL` to your exact HTTPS domain(s), and configure `trust proxy` behind your reverse proxy/load balancer.
3. Run `npm ci`, build (`npx prisma generate`, `npm run build --workspace=shared`, `npm run build:all`), apply migrations (`npx prisma migrate deploy`), and start the backend (`npm run start --workspace=backend`) while serving `frontend/dist` as static assets via Nginx/CDN.
4. Walk one customer end-to-end (`Raw Lead -> Completed`) against staging with real PostgreSQL and S3 storage before cutover.

---

## Backups & Restore Verification

Automate daily PostgreSQL backups using `pg_dump` (custom compressed format):

```bash
# Create compressed backup
pg_dump --format=custom --no-owner --no-acl "$DATABASE_URL" -f "slar_crm_$(date +%F_%H%M).dump"

# Verify backup integrity by restoring into a fresh test database
createdb slar_crm_restore_check
pg_restore --no-owner --no-acl --dbname="postgres://user:pass@host:5432/slar_crm_restore_check" slar_crm_YYYY-MM-DD_HHMM.dump
```

Regularly test `pg_restore` into an isolated staging database and verify key row counts (`"User"`, `"Customer"`, `"Invoice"`, `"Payment"`, `"StockItem"`, `"SystemSetting"`) before relying on backups for production recovery.
