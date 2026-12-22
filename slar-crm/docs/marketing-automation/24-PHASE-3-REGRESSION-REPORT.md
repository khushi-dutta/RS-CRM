# Phase 3 regression evidence

Portable PostgreSQL 16.16 ran on 127.0.0.1 port 55439. Following guide 12, process-only URLs targeted rs_crm_phase3_api_test for Jest and separate rs_crm_phase3_dashboard_test and rs_crm_phase3_rollback_test for synthetic workflows. The latter two used the previous synthetic dashboard template. Current migration deployment completed with 11 migrations on each. All 49 current models queried successfully. No production connection, schema edit or new migration. The 35 table comparisons and 279 schema comparisons are historical Phase 2 evidence in 15–16, not fresh comparisons.

## Automated checks

| Group | Passed | Failed | Skipped |
|---|---:|---:|---:|
| Original CRM | 164 | 0 | 0 |
| Phase 2 foundation | 19 | 0 | 0 |
| Phase 3 configuration and integration | 70 | 0 | 0 |
| Total across 16 suites | 253 | 0 | 0 |

From slar-crm with isolated TEST_DATABASE_URL and DATABASE_URL, DISABLE_REDIS=true and temporary signing secrets, npm test --workspace=backend -- --runInBand --forceExit completed in 89.307 seconds. Forced exit means natural Jest shutdown was not verified. The initial 14 suites were unchanged. The two added suites exercise default and enabled flags, invalid values, authentication, denied roles, company and dealer A/B isolation, spoofing, filters, malformed input, current consent, stale and competing revisions, approval decisions, promotion expiry, audit redaction, concurrent provisioning and rollback. Database-dependent tests ran against PostgreSQL.

Shared build, Prisma validate and generate, both TypeScript checks and both production builds passed. Backend lint had 16 warnings. Frontend lint exited 1 with 21 errors and 106 warnings. Sorted diagnostics matched all 143 entries in 11 by file, position, severity, rule and message. Zero new violations.

## Disabled CRM

Frontend 127.0.0.1 port 3005 and API port 4000 started without marketing settings. Health returned 200 and scheduled notifications initialized. Capabilities showed disabled, dry run and no authorization. Provisioning returned 503 MARKETING_DISABLED. Startup counts for marketing scopes and campaigns were both zero. Enabled access was exercised through the isolated HTTP integration suite. No marketing workers or provider adapters were registered.

All ten synthetic logins and dashboard API requests returned 200. Browser navigation and main content rendered for ADMIN, CALLING_STAFF, SALESPERSON, PROJECT_HEAD, DOCUMENTATION, WAREHOUSE, INSTALLATION, ACCOUNTANT, DEALER_ADMIN and DEALER_STAFF. Each signed out, ending at /login with zero captured browser console errors.

The representative 17 steps passed through APIs with database checks.

1. Create raw lead.
2. Record call.
3. Convert lead.
4. Read assigned sales lead.
5. Schedule visit.
6. Check in.
7. Record outcome.
8. Create 5.5 kW proposal at ₹278,000 with ₹78,000 subsidy.
9. Close deal for ₹200,000 net.
10. Assign project responsibilities.
11. Complete documentation checklist.
12. Complete site survey.
13. Confirm BOM.
14. Stock 20 panels.
15. Dispatch 10 and confirm delivery.
16. Complete installation.
17. Record ₹200,000 synthetic payment. Invoice PAID, customer COMPLETED, 10 panels left.

Duplicate phone returned 409, premature survey 409 DOCUMENTATION_PENDING, invalid stock 400, employee admin access 403 and foreign dealer campaign 404. Tasks and escalations returned 200. Legacy template create/edit returned 201/200 and campaign creation 201 DRAFT. RUNNING and SCHEDULED each returned 503 COMING_SOON. Both legacy campaigns in each workflow database remained DRAFT with sent=0.

## Application rollback

An isolated archive of 74ef52d130bbb4de320a5aced6e079b7974bf264 used its own compiled shared package and separately generated Prisma 5.22 client for the original 35 models. The current schema deployed migrations before the exercise. No old migration command or table removal was used. After an initial startup timeout the original backend ran on port 4013. Health and ten authenticated role API checks passed. The lifecycle again ended PAID and COMPLETED with ₹200,000 paid and 10 panels left. Both campaign transitions returned 503 COMING_SOON. This verifies application fallback for the exercised paths, not a database downgrade or full old frontend run.

## External activity and cleanup

The existing deal service attempted S3 uploads of synthetic invoice and agreement PDFs during both workflow runs. The logs show four rejected uploads with an invalid AWS access key. No successful storage was observed. Missing credentials did not prevent outbound requests. Before repeating deal closure, block external egress and verify S3 routes to an isolated local endpoint. No marketing sends, WhatsApp, social publishing or real payments occurred. Redis, live BullMQ and successful provider delivery remain unverified.

Local evidence under RSCRM-PG1B includes p3-api.log, p3-dev.log, p3-rollback.log, p3final-*.log and p3build-*.log. Disposable passwords were rotated for ten users in each workflow database. Temporary servers and PostgreSQL stopped, with ports 3005, 4000, 4013 and 55439 clear. The environment remains available for later authorized work.
