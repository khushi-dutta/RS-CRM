# Migration verification

Pre-change HEAD 74ef52d130bbb4de320a5aced6e079b7974bf264 on feature/marketing-automation. Migration 20261222000000_add_marketing_automation_foundation.

Prisma 5.22 migrate diff compared a saved pre-change datamodel with backend/prisma/schema.prisma using --from-schema-datamodel, --to-schema-datamodel and --script. No shadow or reset was needed. Reviewed the SQL before execution. The transaction creates 14 tables with primary keys, 15 enums, 42 explicit indexes including unique indexes, 43 foreign keys and 12 checks. Three PostgreSQL functions implement six integrity triggers on marketing tables only. They validate source ownership and timezones and protect submitted revisions. They do not execute jobs or write CRM data. No existing table, column, default, enum or migration file was altered. New foreign keys reference existing IDs. Normal PostgreSQL migration locking still requires planning before any future deployment.

## Two scenarios

Database | Starting point | Result after deployment
---|---|---
rs_crm_phase2_migration_test | Empty public schema | All ten historical migrations and the new one succeeded
rs_crm_phase2_upgrade_test | Local template copy of rs_crm_dashboard_test with synthetic records | One new migration succeeded, all 11 finished

Both had 50 public tables including _prisma_migrations. Prisma findFirst succeeded for all 49 models on both databases. Neither Phase 1B database received the migration.

## Preservation before smoke tests

Compared counts and MD5 checksums of deterministically sorted full JSONB rows for each of the 35 original business tables. All matched, covering IDs, references, timestamps and monetary values. Excluded only migration bookkeeping from the legacy data comparison. Compared 279 named pg_dump schema sections by object name and type, normalizing empty lines and the position of dump session SET default directives. All matched including constraints and indexes. The original snapshots remain outside Git in the portable folder as before2 and after2 .rows and .sql files.

Original rows | Before | After
---|---|---
User | 10 | 10
Dealer, RawLead, Lead, Customer | 1 each | 1 each
Campaign, CampaignTemplate | 1 each | 1 each
Invoice | 1 PAID, total and paid 200000 | Same
StockItem, StockTransaction | 1 and 2 | 1 and 2
Campaign status | DRAFT | DRAFT

The later synthetic workflow intentionally added records on the upgrade clone only. It ran after preservation comparison.

## Safe reproduction

From slar-crm in an isolated shell follow guide 12 through cluster startup and credential retrieval only. Confirm 127.0.0.1 port 55439 and the RSCRM-PG1B data path. The original creation commands were as follows. Skip creation when reusing the retained databases. A template copy requires no active connections to its source.

    & "$bin/createdb.exe" -h 127.0.0.1 -p 55439 -U rsverify rs_crm_phase2_migration_test
    & "$bin/createdb.exe" -h 127.0.0.1 -p 55439 -U rsverify -T rs_crm_dashboard_test rs_crm_phase2_upgrade_test

Use the verified local base URL from guide 12. Inspect the migration history first. Stop if unexpected pending migrations exist.

    $env:DISABLE_REDIS = 'true'
    $env:AI_VOICE_ENABLED = 'false'
    foreach ($suffix in 'phase2_migration_test','phase2_upgrade_test') {
      $env:DATABASE_URL = $base + $suffix
      if (([uri]$env:DATABASE_URL).Host -ne '127.0.0.1' -or ([uri]$env:DATABASE_URL).Port -ne 55439) { throw 'Wrong server' }
      node node_modules/prisma/build/index.js migrate deploy --schema=backend/prisma/schema.prisma
      if ($LASTEXITCODE) { throw 'Migration failed' }
    }
    $env:TEST_DATABASE_URL = $base + 'phase2_migration_test'
    $env:DATABASE_URL = $env:TEST_DATABASE_URL
    npm.cmd test --workspace=backend -- --runInBand --forceExit

Use a separate shell without TEST_DATABASE_URL and with DATABASE_URL set to the upgrade clone for application checks. Follow guide 12 for temporary signing secrets and shutdown. Never run cleanup suites against the dashboard clone.

## Recovery

With a clean tree return to the Phase 1B source via git switch --detach 74ef52d130bbb4de320a5aced6e079b7974bf264 and regenerate that checkout's Prisma client before rebuilding. Preserve the feature branch. Leave the additive tables and migration ledger intact. Git cannot undo PostgreSQL DDL. Verify old routes, role access, totals and disabled campaigns. The unchanged application code ran on the upgraded schema with the new client. A separate old-client binary rollback was not exercised. Do not let an older checkout reconcile migration history. Any later removal requires separate approval, a tested backup restore, retention review and a reviewed forward migration.
