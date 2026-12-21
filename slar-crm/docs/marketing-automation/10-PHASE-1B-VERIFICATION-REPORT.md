# Phase 1B verification • PASS WITH BASELINED ISSUES

## Scope and reproducibility

Existing feature/marketing-automation was clean at 166fd8da2b6ba826f347213a870105550c4ad51e. Parent 1ee5f84a4ee7f4613524a96f41750d981acd22cf differs by ten documentation additions only. Origin https://github.com/khushi-dutta/RS-CRM.git. No clone, merge, push or deployment.

See 03 for commands and 12 for environment setup. The repeat builds, lint and TypeScript checks used Node 20.20.2. The database-backed npm tests and development servers used host Node 22.14.0. No dependencies were installed or upgraded. Both are README-supported versions.

PostgreSQL 16.16 ran exclusively on 127.0.0.1:55439. Verified empty schemas and expected data path before deploying all ten existing migrations to each of rs_crm_marketing_test and rs_crm_dashboard_test. Each had 10 finished migrations, 36 public tables including migration history and successful Prisma findFirst queries across 35 models. The Jest guard remained intact. The broad demo seed was inspected and avoided because it upserts users and customers. Instead a one-time Prisma fixture created one synthetic zone, one dealer and ten users with reserved example.invalid addresses in the empty dashboard database. All business transitions ran through existing APIs. No provider keys or real records were needed.

Measure | Phase 1A | Phase 1B final
---|---|---
Suites passed / failed / skipped | 10 / 0 / 3 | 13 / 0 / 0
Tests passed / failed / skipped | 127 / 0 / 37 | 164 / 0 / 0 twice
Shared, backend and frontend builds | Pass | Pass
Both type checks and Prisma validation | Pass | Pass
Backend lint | 16 warnings | Same, exit 0
Frontend lint | 21 errors, 106 warnings | Same, exit 1

## Normal startup and access

npm.cmd run dev:all served http://127.0.0.1:3005 and http://127.0.0.1:4000. Vite uses 3005 despite README 3000. The preliminary run with an unreachable placeholder database logged a scheduled follow-up connection error. It was stopped and restarted with the migrated dashboard database. Scheduler initialization logged success. GET /health and /socket.io/?EIO=4&transport=polling returned 200. No fatal startup error observed. Missing Maps and voice keys were expected. AI voice returned 503. Redis was unavailable and explicitly disabled as supported. Campaign workers remained inactive.

An unauthenticated admin deep link redirected to login. Anonymous admin API access returned 401, invalid login 401 and calling staff access to admin 403. All ten role logins and the corresponding API samples returned 200. Browser checks observed dashboard headings, sidebar navigation and sign-out. No fatal rendering errors were observed. These were smoke checks, not exhaustive link tests.

Role | Browser heading | API under /api | Result
---|---|---|---
ADMIN | Administrator Console | admin/dashboard | PASS
CALLING_STAFF | Calling Overview | raw-leads/dashboard-stats | PASS
SALESPERSON | Sales Console | visits/dashboard-stats | PASS
PROJECT_HEAD | Operations Command Center | project-head/kanban | PASS
DOCUMENTATION | Documentation Dashboard | documentation/my-customers | PASS
WAREHOUSE | Warehouse Dashboard | warehouse/stock | PASS
INSTALLATION | Installation Dashboard | installation/my-customers | PASS
ACCOUNTANT | Financial Overview | accounts/summary | PASS
DEALER_ADMIN | Dealer Overview | dealer/dashboard | PASS
DEALER_STAFF | Dealer Overview | dealer/dashboard | PASS

Sign-out returned to /login. API logout with a refresh token returned 200 and reuse of that refresh token returned 401. An already issued access token still returned 200 from /auth/me immediately after device logout. Record this distinction for future authorization tests. No authentication changes were made.

## Live synthetic workflow

1. Created a template (201), edited it (200) and saved a campaign (201 DRAFT). RUNNING and SCHEDULED each returned 503 COMING_SOON. Dealer admin got 404 for the company campaign. Final database read showed DRAFT and sent count zero.
2. Created a raw lead (201), rejected the duplicate (409 DUPLICATE_PHONE), recorded a simulated call (201) and converted it (201). Updated location through the lead API. Scheduled a visit (201), checked in and recorded agreement (200 each).
3. Created a 5.5 kW proposal (201) with 278000 cost and 78000 subsidy. Initial close returned 409 COMPANY_SETTINGS_MISSING. Configured fictional company details through admin/config and retried successfully (201). No proposal was sent.
4. Assigned installation, documentation and finance through project-head/reassign. Early survey returned 409 DOCUMENTATION_PENDING. Updated scheme and net-metering approvals, completed the survey and read its BOM (200 each).
5. Invalid stock input returned 400. Added 20 panels (201), dispatched 10, confirmed delivery and completed installation (200 each). Remaining stock was 10.
6. Recorded a simulated final payment of 200000 against 200000 due (201). Prisma confirmed PAID and COMPLETED. Tasks and escalation lists returned 200. Existing automated tests cover additional calculation and notification behavior.

## Limits and disposition

No live Redis, queue processing, Maps geocoding, S3 transfers, AI calls, external messaging or social publishing was tested. No delivery occurred. The existing calculator suite ran, while full interactive solar design and all time-based cron executions were outside the smoke check. Existing frontend lint failures are accepted as recorded in 11. No new diagnostic. Temporary passwords were retired, the CRM servers and PostgreSQL stopped and all three listening ports cleared. The local cluster remains available. Proceed only with explicit Phase 2 authorization.
