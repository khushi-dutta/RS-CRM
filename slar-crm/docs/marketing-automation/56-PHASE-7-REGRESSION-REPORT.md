# Phase 7 regression report

## Automated checks

All ran on the final application source.

| Check | Result |
|---|---|
| Previous tests | 353 passed in 19 suites, no assertion changed |
| New tests | 88 passed: audiences.test.ts 19, templates.test.ts 69 |
| Combined | 441 passed in 21 suites, 132.8 seconds, zero failures or skips, no open handles reported, natural exit |
| Shared, backend and frontend builds, both TypeScript checks, Prisma validation | Passed |
| Lint | 21 frontend errors, 106 frontend warnings, 16 backend warnings. All 143 match the baseline by file, position, severity and message. None new |

The database tests used rs_crm_phase7_api_test, a new database with the existing 11 migrations.

## Test discovery

OneDrive still hides test files from Jest. Ordinary discovery listed 8 of the 21 files. The manifest was taken from commit e27c2ac with git ls-tree. All 19 files were readable and unchanged. The run named every file with --runTestsByPath, and the executed list was compared with the manifest: none missing, two added.

- backend/src/__tests__: auth, campaigns, escalation-log, geo, phase1-security, phase2-access, phase3-money, phase4-workflows, phase6-lifecycle, solar-calculator, team-hierarchy, team-hierarchy-integration, team-hierarchy-simple
- backend/src/marketing/__tests__: api-foundation, configuration, discount-validation, discounts, events, foundation, and the new audiences and templates

## Existing CRM

| Check | Result |
|---|---|
| Ten role dashboards | Passed: sign-in, dashboard, every existing menu page, marketing access or denial, sign-out. Menu counts are unchanged: 9, 6, 6, 5, 3, 5, 4, 8, 11 and 3 |
| 17-step lifecycle | Passed: 5.5 kW, ₹278,000, subsidy ₹78,000, invoice and payment ₹200,000, PAID, COMPLETED. Panels 20 opened, 10 dispatched, 10 left |
| Legacy campaigns | RUNNING and SCHEDULED return 503 COMING_SOON. The draft stayed at sent=0 |
| Financial and stock snapshot | Proposal, invoice and stock were identical before and after all marketing browser runs that followed the lifecycle |

## Existing marketing

| Check | Result |
|---|---|
| verify-phase6-marketing.cjs | Passed |
| Discounts | 29 of 29 |
| Approvals | 27 of 27 |
| Festival calendar | 24 of 24 |
| Phase 6C corrections | 32 of 32 in English and 32 of 32 in Hindi |

## External isolation

Email, social and AI flags were off, dry run was on and Redis was disabled. The API connection guard logged no attempt. The lifecycle added two entries to the loopback storage mock, as before. Chrome could resolve only 127.0.0.1, and map requests from existing pages were blocked. Marketing recipients and deliveries stayed at zero. No email, post or delivery job was created, and no production data was used. This is application-level isolation, not packet capture.
