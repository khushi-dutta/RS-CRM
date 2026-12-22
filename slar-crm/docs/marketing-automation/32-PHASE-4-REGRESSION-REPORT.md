# Phase 4 regression evidence

Portable PostgreSQL 16.16 ran on 127.0.0.1 port 55439. rs_crm_phase4_api_test was fresh. rs_crm_phase4_dashboard_test used the earlier synthetic dashboard template. Current Prisma migrate deploy completed with 11 migrations on each. All 49 models responded to count queries. No production connection, schema changes or previous fixture edits.

| Tests | Passed | Failed | Skipped |
|---|---:|---:|---:|
| Original CRM | 164 | 0 | 0 |
| Phase 2 | 19 | 0 | 0 |
| Phase 3 | 70 | 0 | 0 |
| Combined, 16 suites | 253 | 0 | 0 |

No new Jest suites. Phase 4 browser checks are reported separately in 30. Shared build, Prisma validate and generate, backend and frontend tsc --noEmit and production builds passed. Frontend lint exited 1 with 21 errors and 106 warnings. Backend lint exited 0 with 16 warnings. Sorted output matched all 143 baseline entries by path, line, column, severity, rule and message.

## Jest investigation

The first isolation harness forced Supertest listen(0) onto an explicit host. Asynchronous binding broke its immediate address().port lookup, producing 98 failures and 155 passes. Only the external Jest harness changed. jest4.cjs preserves default ephemeral port allocation, rejects nonlocal incoming clients on those sockets and keeps outbound checks. Application servers remained loopback only.

The corrected diagnostic run passed all 253 tests in 41.219 seconds. A normal in-band rerun passed in 37.929 seconds and printed the forced-exit warning. backend/jest.config.js sets forceExit true. The final npm test --workspace=backend -- --runInBand --forceExit=false --detectOpenHandles run passed in 43.535 seconds and exited 0 naturally with no handles reported. No lingering timer, database, Redis or socket cause was reproduced. Existing logger and mocked USER_CREATED audit console messages appeared, including in the earlier baseline. No Jest configuration or tests changed.

## CRM with marketing disabled

All ten dashboard API calls and logins returned 200. Browser navigation counts were Admin 9, calling staff 6, salesperson 6, project head 5, documentation 3, warehouse 5, installation 4, accountant 8, dealer admin 11 and dealer staff 3. All ten signed out. Health returned 200. Capabilities disabled, dry run on, authorization false. Provisioning returned 503 MARKETING_DISABLED and no marketing scope or campaign existed.

The 17 API checks covered raw lead, call log, conversion, sales lead retrieval, visit scheduling, check-in, outcome, proposal, deal, department assignments, documentation, survey, BOM, stocking, dispatch and delivery, installation and final payment/completion. Proposal and stored values matched 5.5 kW, ₹278,000 gross, ₹78,000 subsidy, ₹200,000 net and ₹200,000 synthetic payment. Opening stock 20, dispatched 10, remaining 10. Final invoice PAID and customer COMPLETED.

Duplicate phone returned 409, early survey 409 DOCUMENTATION_PENDING, invalid stock 400, unauthorized admin request 403 and foreign campaign 404. Template create/edit returned 201/200. Draft creation returned 201. RUNNING and SCHEDULED each returned 503 COMING_SOON. Both legacy campaigns remained DRAFT with sent=0. After the enabled UI checks the dashboard database held two explicit scopes, two audits, zero marketing campaigns and zero deliveries.

Local evidence under RSCRM-PG1B includes p4-flow.log, p4-unforced.log, p4-1 through p4-7 logs, p4final-1 through p4final-3 logs, storage4.log and blocked4.log. See 31 for outbound evidence. All ten synthetic passwords were retired. Ports 3005, 4000, 45994, 45995 and 55439 were clear after shutdown. The original-client fallback remains historical evidence from 24 and was not rerun for this frontend-only change.
