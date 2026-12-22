# Phase 2 regression evidence

Windows, portable PostgreSQL 16.16, supported Node 20 for migration tooling and the installed Node 22 host for npm checks. No dependency changes. Commands below ran under slar-crm with temporary environment settings.

Command | Outcome
---|---
node_modules/.bin/prisma.cmd validate --schema backend/prisma/schema.prisma | Pass
node_modules/.bin/prisma.cmd generate --schema backend/prisma/schema.prisma | Pass
npm.cmd run build --workspace=shared | Pass
node_modules/.bin/tsc.cmd -p backend/tsconfig.json --noEmit | Pass
node_modules/.bin/tsc.cmd -p frontend/tsconfig.json --noEmit | Pass
npm.cmd run build --workspaces --if-present | Backend, frontend Vite and shared passed
npm.cmd test --workspace=backend -- --runInBand --forceExit | 14 suites, 183 passed, 0 failed or skipped
npm.cmd run lint --workspace=backend | Exit 0, 16 warnings
npm.cmd run lint --workspace=frontend | Exit 1, 21 errors, 106 warnings

The original 13 suites passed all 164 cases. The new backend/src/marketing/__tests__/foundation.test.ts adds 19 real PostgreSQL cases. The directory placement matches the existing Jest glob. Each case runs inside a rolled-back transaction after the existing Jest URL guard. Both test databases contained zero marketing scopes at shutdown. Sorted diagnostic records including file, position, severity, rule and message matched all 143 baseline entries in document 11. No ESLint suppression or application fix was introduced.

## Dashboard checks

npm.cmd run dev:all used rs_crm_phase2_upgrade_test with Redis disabled and no provider credentials. Health returned 200 on http://127.0.0.1:4000. The existing notification scheduler initialized. An anonymous admin URL redirected to http://127.0.0.1:3005/login. The following sign-ins rendered the expected heading and navigation, with HTTP 200 on each sampled department endpoint.

Role | Browser heading | Result
---|---|---
ADMIN | Administrator Console | PASS
CALLING_STAFF | Calling Overview | PASS
SALESPERSON | Sales Console | PASS
PROJECT_HEAD | Operations Command Center | PASS
DOCUMENTATION | Documentation Dashboard | PASS
WAREHOUSE | Warehouse Dashboard | PASS
INSTALLATION | Installation Dashboard | PASS
ACCOUNTANT | Financial Overview | PASS
DEALER_ADMIN | Dealer Overview | PASS
DEALER_STAFF | Dealer Overview | PASS

The first automated sign-out click landed on notifications. Keyboard activation of Sign Out returned to login and was used for the remaining cycles. No browser errors appeared in the inspected log. This was dashboard smoke coverage. Customer transitions were tested separately by authenticated API.

## Business workflow

- Created and edited an existing-style email template (201, 200) and created a draft campaign (201). Both RUNNING and SCHEDULED returned 503 COMING_SOON. Both legacy campaigns remained DRAFT with sent count zero. Dealer lookup of a company campaign returned 404 and calling staff access to admin returned 403.
- Created a raw lead (201), confirmed duplicate phone rejection (409), recorded a simulated call (201), converted to sales lead (201), updated coordinates (200), scheduled a sales visit (201), checked in and recorded agreement (200 each).
- Created a 5.5 kW proposal (201) and closed the deal (201). Assigned installation, documentation and finance through the existing reassignment API. Early survey failed as expected with 409 DOCUMENTATION_PENDING. Checklist approval, survey and BOM retrieval succeeded (200 each).
- Invalid stock returned 400. Added 20 units (201), dispatched 10, confirmed delivery and completed installation (200 each). A synthetic payment of 200000 against 200000 due returned 201. Prisma confirmed PAID, COMPLETED and 10 units remaining. Tasks and escalation lists returned 200.
- Retired ten cloned fixture passwords. Stopped the temporary CRM and PostgreSQL processes. Ports 3005, 4000 and 55439 cleared. No live Redis, external provider, marketing worker or publishing checks were performed.
