# Phase 8 regression report

## Automated checks

| Check | Result |
|---|---|
| Previous tests | 441 passed in 21 suites, no test file changed |
| New tests | 81 passed: emails.test.ts 53, email-events.test.ts 28 |
| Combined | 522 passed in 23 suites, 576.4 seconds, zero failures or skips, no open handles reported, natural exit |
| Shared, backend and frontend builds, both TypeScript checks, Prisma validation and generation | Passed |
| Lint | 21 frontend errors, 106 frontend warnings, 16 backend warnings. All 143 match the baseline by file, severity and message. None new |

The final run was made on the final source of the whole application, with no other verification process running. A checksum of the backend, Prisma and frontend sources was the same before and after it. The frontend build, type check and lint were repeated after the last frontend correction, and the backend build, type check and lint after the last change to a test file.

An earlier run on the same application code, made while two browser checks were running, had 520 passed and 2 failed. One new test exceeded Jest's default limit of 5 seconds by 10 milliseconds, and the next one met its unfinished transaction. Alone the test takes 3.7 seconds. The two new suites now allow 20 seconds. No assertion, existing test or Jest setting was changed.

The new tests cover event deduplication, replay, older events, equal timestamps, suppression shared between company and dealers of one provider account, isolation of independent accounts, concurrent identical events, wrong signatures, and dry runs started at the same time.

## Test discovery

OneDrive still hides test files from Jest. The manifest was taken from commit ab79b25 with git ls-tree. All 21 files were readable and unchanged. The run named every file with --runTestsByPath, and the executed list in the JSON result was compared with the manifest: none missing, two added, and 441 tests in the 21 baseline files. The 21 files are those in [56](56-PHASE-7-REGRESSION-REPORT.md). The new ones are backend/src/marketing/__tests__/emails.test.ts and email-events.test.ts. Database suites must run one after another in one process.

## Migration

| Check | Result |
|---|---|
| Conflicts for the new unique index before the upgrade | None |
| Fresh installation, rs_crm_phase8_api_test | All 12 migrations applied, no schema difference |
| Upgrade of a database with 11 migrations and data, rs_crm_phase8_dashboard_test | Applied, no schema difference |
| Existing data | The first 11 migrations were installed and synthetic users, stock, leads, consent, a campaign and three deliveries were stored. Then the 12th was applied. All 49 tables and 24 rows had the same SHA-256 content hash before and after: 3a2a0f0723334f0daf8f421c27583060c1341bec9cd56c359af43802b0718635. The three deliveries are still present |
| Existing definitions | A schema dump before and after differed only by the two new tables and the new index. All constraints are validated |

The first upgrade data held no proposal, invoice or payment. The migration was therefore applied again to the same database after the lifecycle, inside one transaction that was rolled back: the two empty new tables and the index were removed, the content was hashed, the migration was applied and the content was hashed again. All 49 tables with 393 rows, including one proposal, one invoice, one payment and two stock items, and all 634 existing column definitions were identical. The rollback left the installed tables and index in place.

No other database was migrated.

## Security behavior

Each row is covered by tests that check stored records, not only responses.

| Requirement | Evidence in email-events.test.ts and emails.test.ts |
|---|---|
| Event deduplication and replay | A repeated or replayed event is counted as a duplicate and changes nothing. Four concurrent copies are applied once |
| Older events | They never replace a newer suppression or consent decision, whatever the order of arrival |
| Shared provider account | One complaint blocks the address for company and dealer. The other owner sees neither reason nor source |
| Independent accounts | The same address stays eligible for a second configured account, and the database refuses a suppression linked to an event of another account |
| Ordinary consent updates | After a bounce, RELEASE and GRANT are recorded, but the address stays suppressed and is left out of new recipient lists |
| Consent at the time of sending | A withdrawal, opt-out, suppression or change of owner after approval stops the message |
| Duplicate execution | Concurrent runs never repeat a person. An attempted or uncertain delivery is not taken again |
| Dry run and live | Separate mode, key and totals. Dry runs have no provider identifier. In the browser database all nine deliveries are dry runs, with no provider identifier and no repeated key |
| Atomic events | When any part fails, event, delivery, suppression and consent all stay unchanged |

## Existing CRM

| Check | Result |
|---|---|
| Ten role dashboards | Passed, 7 of 7 checks each: sign-in, dashboard, every existing menu page, marketing access or denial, sign-out. With marketing off, admin, dealer admin and salesperson passed again with all their existing menus and no marketing menu |
| 17-step lifecycle | Passed: 5.5 kW, ₹278,000, subsidy ₹78,000, invoice and payment ₹200,000, PAID, COMPLETED. Panels 20 opened, 10 dispatched, 10 left |
| Legacy campaigns | RUNNING and SCHEDULED return 503 COMING_SOON. The draft stayed at sent=0 |
| Financial and stock snapshot | Proposal, invoice and stock were identical after the lifecycle and after all marketing browser runs |

## Existing marketing

| Check | Result |
|---|---|
| verify-phase6-marketing.cjs | Passed |
| Festival calendar | 24 of 24 |
| Discounts | 29 of 29 |
| Approvals | 27 of 27 |
| Phase 6C corrections | 32 of 32 in English and 32 of 32 in Hindi |
| Phase 7 audiences and consent | 22 of 22 |
| Phase 7 templates | 27 of 27 |
| Phase 7 layouts | Desktop 40 of 40, tablet 40 of 40, mobile 36 of 36 |
| Phase 7 with marketing disabled | 12 of 12 |

## External isolation

No SendGrid key, account or sender was configured. Social and AI flags were off, dry run was on and Redis was disabled. The connection guards of the API and of the tests refuse every address except loopback, and recorded no attempt during Phase 8. A test hook on the SendGrid client confirmed that it was never called. The lifecycle added two entries to the loopback storage mock, as before. Chrome could resolve only 127.0.0.1, and map requests from existing pages were blocked. Events were synthetic and signed with keys generated during the tests. Every delivery stored during verification is a dry run. No production data was used. This is application-level isolation, not packet capture.
