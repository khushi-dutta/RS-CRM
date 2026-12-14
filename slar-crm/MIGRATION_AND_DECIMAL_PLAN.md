# Database Baseline Migration & Float -> Decimal Plan

> **Important:** Nothing has been executed against your live database (`db.prisma.io:5432`). Review both parts below before running any migration or approving the `Decimal` schema change.

---

## Part 1: Baseline & Schema Sync Migration (`backend/prisma/migrations/`)

### Why fresh installs previously failed
The existing `backend/prisma/migrations/` folder contained 9 migrations from April 10–13, 2026 (`20260410133246_add_chatbot_support` through `20260413000000_add_ai_voice_campaigns`), while `DailyAttendance`, `Holiday`, `SystemSetting`, `TravelLog`, `SolarProject`, `User.monthlySalary`, and `AIVoiceCall.conversationLogs` / `sessionId` were pushed via `prisma db push` without SQL migrations.

### What was added
1. **`backend/prisma/migrations/20261214000000_add_attendance_settings_travellog_solar_and_indexes/migration.sql`**
   - Creates `TravelLogStatus` enum, adds `User.monthlySalary` and `AIVoiceCall.conversationLogs` / `sessionId`, creates `DailyAttendance`, `Holiday`, `SystemSetting`, `TravelLog`, and `SolarProject`, adds foreign keys, and adds Phase 6 performance indexes:
     - `RawLead(phone)`, `Lead(phone)`, `Customer(phone)`
     - `Visit(scheduledAt)`
     - `Payment(paymentDate)`
     - `Notification(userId, isRead, createdAt)`
2. **`backend/prisma/baseline/00000000000000_baseline/migration.sql`**
   - Full single-file PostgreSQL schema snapshot generated via `prisma migrate diff --from-empty --to-schema-datamodel backend/prisma/schema.prisma --script` (stored outside `prisma/migrations/` so it does not collide with the 9 April migrations unless you explicitly choose to squash).

> **Verification note:** `psql` and a running Docker Postgres engine were not available in this local environment, so empty-DB execution should be tested against a disposable local/staging Postgres database before deploying.

### How to apply safely

#### Case A: Fresh / empty database
```bash
cd backend
npx prisma migrate deploy
```
This runs the 9 April migrations followed by `20261214000000_add_attendance_settings_travellog_solar_and_indexes`.

#### Case B: Your existing production/staging database (already has `db push`d tables)
1. **Back up the database first** (`pg_dump --format=custom --no-owner "$DATABASE_URL" -f backup_before_baseline.dump`).
2. Verify current migration state without making changes:
   ```bash
   cd backend
   npx prisma migrate status
   ```
3. If the April migrations were already run (or the database was created via `db push`), mark any unrecorded April migrations as applied **only after verifying those tables already exist**:
   ```bash
   npx prisma migrate resolve --applied 20260410133246_add_chatbot_support
   # repeat only for any April migration listed by `prisma migrate status` as unapplied whose tables already exist
   ```
4. Apply the new idempotent sync migration (creates missing indexes safely with `IF NOT EXISTS`):
   ```bash
   npx prisma migrate deploy
   ```
   *(If `migrate deploy` reports `TravelLog`, `Holiday`, etc. already exist with any conflicting constraint name, inspect and run only the `CREATE INDEX IF NOT EXISTS` statements, then mark `npx prisma migrate resolve --applied 20261214000000_add_attendance_settings_travellog_solar_and_indexes`.)*

---

## Part 2: `Float` -> `Decimal(12, 2)` Monetary Migration Plan (Waiting for Your Approval)

Money columns are currently `Float` (`DOUBLE PRECISION` in Postgres), which can introduce binary floating-point rounding drift. Non-money measurements (`lat`, `lng`, `distance`, `totalDistanceKm`, `systemSizeKw`, `annualGeneration`, etc.) should remain `Float`.

### Columns to convert
| Model | Column(s) | Current Prisma Type | Proposed Prisma / SQL Type |
| --- | --- | --- | --- |
| `User` | `monthlySalary` | `Float @default(0)` | `Decimal @default(0) @db.Decimal(12, 2)` |
| `SolarProposal` | `totalCost`, `subsidyAmount`, `loanAmount`, `emi`, `netCost` | `Float` / `Float?` | `Decimal @db.Decimal(12, 2)` / `Decimal? @db.Decimal(12, 2)` |
| `Invoice` | `subtotal`, `gst`, `totalAmount`, `paidAmount`, `dueAmount` | `Float` | `Decimal @db.Decimal(12, 2)` (keep `@default(0)` on `paidAmount`) |
| `Payment` | `amount` | `Float` | `Decimal @db.Decimal(12, 2)` |
| `AIVoiceCall` | `monthlyBill` | `Float?` | `Decimal? @db.Decimal(12, 2)` |
| `TravelLog` | `petrolAmount` | `Float` | `Decimal @db.Decimal(12, 2)` |

### PostgreSQL conversion SQL (safe explicit cast with rounding to paise)
```sql
ALTER TABLE "User"
  ALTER COLUMN "monthlySalary" TYPE DECIMAL(12, 2) USING ROUND("monthlySalary"::numeric, 2);

ALTER TABLE "SolarProposal"
  ALTER COLUMN "totalCost" TYPE DECIMAL(12, 2) USING ROUND("totalCost"::numeric, 2),
  ALTER COLUMN "subsidyAmount" TYPE DECIMAL(12, 2) USING ROUND("subsidyAmount"::numeric, 2),
  ALTER COLUMN "loanAmount" TYPE DECIMAL(12, 2) USING ROUND("loanAmount"::numeric, 2),
  ALTER COLUMN "emi" TYPE DECIMAL(12, 2) USING ROUND("emi"::numeric, 2),
  ALTER COLUMN "netCost" TYPE DECIMAL(12, 2) USING ROUND("netCost"::numeric, 2);

ALTER TABLE "Invoice"
  ALTER COLUMN "subtotal" TYPE DECIMAL(12, 2) USING ROUND("subtotal"::numeric, 2),
  ALTER COLUMN "gst" TYPE DECIMAL(12, 2) USING ROUND("gst"::numeric, 2),
  ALTER COLUMN "totalAmount" TYPE DECIMAL(12, 2) USING ROUND("totalAmount"::numeric, 2),
  ALTER COLUMN "paidAmount" TYPE DECIMAL(12, 2) USING ROUND("paidAmount"::numeric, 2),
  ALTER COLUMN "dueAmount" TYPE DECIMAL(12, 2) USING ROUND("dueAmount"::numeric, 2);

ALTER TABLE "Payment"
  ALTER COLUMN "amount" TYPE DECIMAL(12, 2) USING ROUND("amount"::numeric, 2);

ALTER TABLE "AIVoiceCall"
  ALTER COLUMN "monthlyBill" TYPE DECIMAL(12, 2) USING ROUND("monthlyBill"::numeric, 2);

ALTER TABLE "TravelLog"
  ALTER COLUMN "petrolAmount" TYPE DECIMAL(12, 2) USING ROUND("petrolAmount"::numeric, 2);
```

### Required TypeScript updates if approved
Because Prisma returns `Prisma.Decimal` objects instead of JS `number` for `Decimal` fields:
1. Update `schema.prisma` monetary fields to `Decimal @db.Decimal(12, 2)`.
2. Run `npx prisma generate` and `tsc --noEmit` to catch every service/controller expecting `number`.
3. Add a small helper `toRupees(val: Prisma.Decimal | number | null | undefined): number` (converting to integer paise `Math.round(Number(val) * 100)` during arithmetic) in `payroll.service.ts`, `invoice.service.ts`, `deal.service.ts`, `finance.controller.ts`, `payment.controller.ts`, and `travel-log.controller.ts`, while formatting JSON responses cleanly as numeric rupee amounts (`Number(dec.toFixed(2))`) so frontend contracts do not break.
4. Take a verified `pg_dump` backup, run `npx prisma migrate deploy` during a brief maintenance window (since `ALTER COLUMN TYPE` locks those tables while rewriting rows), and verify invoice totals (`SUM("paidAmount") + SUM("dueAmount") = SUM("totalAmount")`).
