# Phase 6 regression report

The initial repository was clean at ae3c77d8ebce9bcb6307079d68a7b9d1fb035930. No feature/marketing-phase6 branch or registered parallel worktree remained. The retained PostgreSQL 16.16 cluster was restarted after the local session interrupted its process. Both rs_crm_phase6_api_test and rs_crm_phase6_dashboard_test had the existing 11 migrations. The latter was empty before synthetic fixtures. No production or Phase 5 data was used.

## Automated verification

| Group | Passed |
|---|---:|
| Original CRM | 164 |
| Phase 2 | 19 |
| Phase 3 | 70 |
| Phase 5 events | 32 |
| New Phase 6 | 25 |
| Total | 310 |

Final Jest command npm.cmd test --workspace=backend -- --runInBand --forceExit=false --detectOpenHandles with the retained jest5.cjs process preload. 18 suites passed in 118.784 seconds, zero failures or skips, no reported open handles. An earlier diagnostic used the general guard5.cjs, which replaced Supertest's ephemeral server binding and caused 139 failures and open listeners. The completed first runner was stopped and the established Jest-specific harness fixed the binding. Existing tests and configuration were preserved.

Shared build, schema validation, client generation, backend TypeScript/build and frontend TypeScript/build passed. Prisma generation initially encountered a Windows engine DLL lock while the API was running, then passed after shutdown. Frontend build warns about large existing chunks. Final lint compared file, line, column, severity, rule and message against all 143 baseline diagnostics. 16 backend warnings, 21 frontend errors, 106 frontend warnings, zero new diagnostics. Frontend lint exits 1 as before.

## Dashboard and existing lifecycle

All ten synthetic roles logged in, exercised a representative real dashboard API and signed out with 200. Endpoints included admin/dashboard, raw-leads/dashboard-stats, visits/dashboard-stats, project-head/kanban, documentation/my-customers, warehouse/pipeline, installation/my-customers, accounts/summary and dealer/dashboard for both dealer roles. Browser login, administrator dashboard and sign-out were directly observed. The ten browser checks were completed in Phase 6B, see below.

The actual 17-step lifecycle passed against the migrated dashboard database using verify-phase6-lifecycle.cjs. Initial invoice closing correctly returned COMPANY_SETTINGS_MISSING in the empty fixture; after required synthetic settings and a fresh lead, the entire flow passed. System 5.5 kW, proposal ₹278,000, subsidy ₹78,000, invoice ₹200,000, synthetic payment ₹200,000, final PAID and COMPLETED. Opened 20 panels, dispatched 10 and retained 10. Duplicate phone 409, foreign dealer access 404, early survey 409, invalid warehouse input 400 and unauthorized dispatch 403 were observed.

Legacy template create/edit returned 201/200. Draft creation returned 201. RUNNING and SCHEDULED returned 503 COMING_SOON. Persisted draft sent=0.

## Marketing API and isolation

verify-phase6-marketing.cjs tested event creation, edit, archive, restore, fixed annual occurrence and upcoming visibility, percentage cap preview, submission, stale revision, self-review denial, required rejection reason, independent rejection, replacement, independent approval and approved stored eligibility. Cross-scope 403 and foreign ID 404 were observed. Actual current counts were one active promotion and one pending approval at that check. Before/after proposal and invoice snapshots matched. Final dashboard DB held three promotions, three approvals, two events and zero marketing delivery rows. All 11 synthetic passwords were retired after testing.

The API and Vite used loopback 4001 and 3006 with process-scoped API and Socket.IO URLs, CORS origin and Vite proxies. Direct and proxied Socket.IO polling returned 200, protected unauthenticated API proxy returned 401. The browser logged in across the configured origin. The local mock handled two additional storage PUTs with 403 during lifecycle verification. The retained connection guard and disabled provider flags blocked live execution. Zero observed real provider requests or sends. Redis remained disabled.

The temporary API, Vite and screenshot collector listeners were stopped. PostgreSQL was left running for the retained development environment. The two dedicated databases were preserved. No production deployment.

## Phase 6B

Application source, tests, schema, dependencies and configuration are unchanged from e44b4679597f8f7e0bcb9eb59b32c6693ab83421, so the 310-test, build, TypeScript, Prisma and 143-diagnostic lint evidence above is retained. None of it was rerun. Browser results are in [47](47-PHASE-6-FRONTEND-VERIFICATION.md).

Proposal and invoice amounts were identical before and after the first full browser pass, and marketing delivery rows stayed at zero.

Isolation: the API ran with guard5.cjs and the local storage mock. Neither log gained an entry, so the API attempted no provider or storage request. Chrome could resolve only 127.0.0.1. Existing map pages attempted to load Google Maps and OpenStreetMap resources. The local content policy blocked those attempts and none reached a provider. This is application-level isolation, not packet capture.

## Phase 6C

Run after the four corrections in [47](47-PHASE-6-FRONTEND-VERIFICATION.md).

| Check | Result |
|---|---|
| Existing tests | 310 passed, no assertion changed |
| New tests, discount-validation.test.ts | 43 passed |
| Combined | 353 passed in 19 suites, 55.876 seconds, zero failures or skips, no open handles reported, natural exit |
| Shared, backend and frontend builds, both TypeScript checks | Passed |
| Prisma validation | Passed |
| Lint | 21 frontend errors, 106 frontend warnings, 16 backend warnings. All 143 match the baseline by file, line, column, severity and message. None new |

The new tests cover malformed, missing and out-of-range amounts, the named field, the three required calculations, unexpected errors not being reported as invalid input, and create, edit and preview over HTTP leaving stored offers and audit rows unchanged.

**Test discovery.** The usual command first found only 6 of the 19 suites and still exited successfully. The repository is in OneDrive, which had marked the 13 files in backend/src/__tests__ as reparse points. Node lists those as links and Jest's file search skips links. The complete run named all 19 files with --runTestsByPath. Test files and configuration were not changed. Always confirm that 19 suites ran; keeping the repository outside OneDrive would avoid this.

**CRM regression.** The 17-step lifecycle passed: 5.5 kW, ₹278,000, subsidy ₹78,000, invoice ₹200,000 PAID, customer COMPLETED, stock 10. The stock code PHASE6-PANEL already exists in this database, so a temporary copy of the script used PHASE6-PANEL-63 with no other change. Legacy RUNNING and SCHEDULED returned 503 COMING_SOON and the draft stayed at sent=0. verify-phase6-marketing.cjs passed.

**Financial snapshot.** Every proposal and invoice was identical before and after the discount, approval, calendar and marketing API runs that followed the lifecycle. Marketing deliveries stayed at zero.

**Isolation.** All external flags were off and dry run was on. The API guard log gained no entry. The lifecycle added two entries to the loopback storage mock, as in Phase 6. Chrome could resolve only 127.0.0.1, and the requests existing map pages made to Google Maps and OpenStreetMap were blocked. This is application-level isolation, not packet capture.
