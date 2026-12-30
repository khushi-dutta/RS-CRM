# Phase 12 release manifest

| Checkpoint | Commit |
|---|---|
| Original CRM baseline | `1ee5f84a4ee7f4613524a96f41750d981acd22cf` |
| Phase 1B verified baseline | `74ef52d` |
| Phase 2 schema | `bcd4400` |
| Phase 3 backend | `c38e299` |
| Phase 4 dashboard | `d0f07de` |
| Phase 5 calendar and promotions | `ae3c77d` |
| Phase 6 approval and validation | `e27c2ac` |
| Phase 7 audiences and templates | `ab79b25` |
| Phase 8 email | `f05bbb45429925c3015c24838489623d72dd3de6` |
| Phase 9 social | `9ff55dbd1387a62d3da301aa379d6387572fee08` |
| Phase 10 integration | `3f53e65f31e579dd185c289c044f7fb8864eca1a` |
| Actual Phase 11 starting HEAD | `d8cce48e3ec03f8bed42093429e1a406efad6cec` |
| Phase 12 historical verification | The release was withheld at this stage. See the [Phase 12 report](76-PHASE-12-FINAL-VERIFICATION-REPORT.md). |
| Final Phase 12B local release checkpoint | `7535b23ba77797d32805e85a1abb6d4ff9c257a1` |

## Explicit executed suite manifest

All 30 expected paths were present on disk, individually hashed and matched to the result after execution. Paths are relative to `slar-crm/backend`. There were 658 passes, no failures or skips and no todo tests.

| Executed suite | Passed |
|---|---:|
| `src/__tests__/auth.test.ts` | 6 |
| `src/__tests__/campaigns.test.ts` | 24 |
| `src/__tests__/escalation-log.test.ts` | 7 |
| `src/__tests__/geo.test.ts` | 7 |
| `src/__tests__/phase1-security.test.ts` | 10 |
| `src/__tests__/phase2-access.test.ts` | 10 |
| `src/__tests__/phase3-money.test.ts` | 4 |
| `src/__tests__/phase4-workflows.test.ts` | 4 |
| `src/__tests__/phase6-lifecycle.test.ts` | 3 |
| `src/__tests__/solar-calculator.test.ts` | 57 |
| `src/__tests__/team-hierarchy-integration.test.ts` | 8 |
| `src/__tests__/team-hierarchy-simple.test.ts` | 13 |
| `src/__tests__/team-hierarchy.test.ts` | 11 |
| `src/marketing/__tests__/api-foundation.test.ts` | 44 |
| `src/marketing/__tests__/audiences.test.ts` | 19 |
| `src/marketing/__tests__/configuration.test.ts` | 26 |
| `src/marketing/__tests__/discount-validation.test.ts` | 43 |
| `src/marketing/__tests__/discounts.test.ts` | 25 |
| `src/marketing/__tests__/email-events.test.ts` | 28 |
| `src/marketing/__tests__/emails.test.ts` | 53 |
| `src/marketing/__tests__/events.test.ts` | 32 |
| `src/marketing/__tests__/foundation.test.ts` | 19 |
| `src/marketing/__tests__/phase12-release.test.ts` | 3 |
| `src/marketing/__tests__/schedule-queue.test.ts` | 8 |
| `src/marketing/__tests__/scheduling.test.ts` | 48 |
| `src/marketing/__tests__/social-units.test.ts` | 26 |
| `src/marketing/__tests__/social.test.ts` | 41 |
| `src/marketing/__tests__/studio-reporting.test.ts` | 4 |
| `src/marketing/__tests__/studio.test.ts` | 6 |
| `src/marketing/__tests__/templates.test.ts` | 69 |

## Phase 12B verification

- Phase 12 evidence checkpoint `8ced2db87b5b4d833897c4c5e2cf52390d21ad2d`.
- Verified security-remediated application source `54eaeafe5ae8202d5e62417501a89db7b5373ca6`.
- Solar Studio correction `c15824592516961b305ab9637b978043a2a0e041`.
- The final locally verified release is `7535b23ba77797d32805e85a1abb6d4ff9c257a1`. The [Phase 12B report](78-PHASE-12B-SECURITY-REMEDIATION-REPORT.md) records the gate and advisory assessment. Production deployment and live provider activation require separate approval. See the [Phase 13A preparation report](79-PHASE-13A-PRODUCTION-PREPARATION-REPORT.md).
- The final Phase 12B run reconciled the 33 expected paths with 33 executed suites and verified the hashes of all prior suite files. All 669 tests passed, including 665 prior passes and four new Solar Studio persistence tests. There were zero failures, skips, or todo tests.

| Executed suite relative to `slar-crm/backend` | Passed | Baseline |
|---|---:|---|
| `src/__tests__/auth.test.ts` | 6 | Phase 12 |
| `src/__tests__/campaigns.test.ts` | 24 | Phase 12 |
| `src/__tests__/escalation-log.test.ts` | 7 | Phase 12 |
| `src/__tests__/geo.test.ts` | 7 | Phase 12 |
| `src/__tests__/phase1-security.test.ts` | 10 | Phase 12 |
| `src/__tests__/phase12b-spreadsheet.test.ts` | 3 | Phase 12B |
| `src/__tests__/phase2-access.test.ts` | 10 | Phase 12 |
| `src/__tests__/phase3-money.test.ts` | 4 | Phase 12 |
| `src/__tests__/phase4-workflows.test.ts` | 4 | Phase 12 |
| `src/__tests__/phase6-lifecycle.test.ts` | 3 | Phase 12 |
| `src/__tests__/solar-calculator.test.ts` | 57 | Phase 12 |
| `src/__tests__/solar-studio-persistence.test.ts` | 4 | Solar Studio correction |
| `src/__tests__/team-hierarchy-integration.test.ts` | 8 | Phase 12 |
| `src/__tests__/team-hierarchy-simple.test.ts` | 13 | Phase 12 |
| `src/__tests__/team-hierarchy.test.ts` | 11 | Phase 12 |
| `src/marketing/__tests__/api-foundation.test.ts` | 44 | Phase 12 |
| `src/marketing/__tests__/audiences.test.ts` | 19 | Phase 12 |
| `src/marketing/__tests__/configuration.test.ts` | 26 | Phase 12 |
| `src/marketing/__tests__/discount-validation.test.ts` | 43 | Phase 12 |
| `src/marketing/__tests__/discounts.test.ts` | 25 | Phase 12 |
| `src/marketing/__tests__/email-events.test.ts` | 28 | Phase 12 |
| `src/marketing/__tests__/emails.test.ts` | 53 | Phase 12 |
| `src/marketing/__tests__/events.test.ts` | 32 | Phase 12 |
| `src/marketing/__tests__/foundation.test.ts` | 19 | Phase 12 |
| `src/marketing/__tests__/phase12-release.test.ts` | 3 | Phase 12 |
| `src/marketing/__tests__/phase12b-validation.test.ts` | 4 | Phase 12B |
| `src/marketing/__tests__/schedule-queue.test.ts` | 8 | Phase 12 |
| `src/marketing/__tests__/scheduling.test.ts` | 48 | Phase 12 |
| `src/marketing/__tests__/social-units.test.ts` | 26 | Phase 12 |
| `src/marketing/__tests__/social.test.ts` | 41 | Phase 12 |
| `src/marketing/__tests__/studio-reporting.test.ts` | 4 | Phase 12 |
| `src/marketing/__tests__/studio.test.ts` | 6 | Phase 12 |
| `src/marketing/__tests__/templates.test.ts` | 69 | Phase 12 |

## Historical Phase 12 incremental scope

Paths are relative to `slar-crm`. At the original Phase 12 verification checkpoint, the application source, fourteen migrations and package manifests and lockfile matched Phase 11. Phase 12B subsequently remediated dependencies and corrected Solar Studio while preserving all fourteen migration files.

- `backend/src/marketing/__tests__/phase12-release.test.ts`
- `docs/marketing-automation/verify-phase6-lifecycle.cjs` and `verify-phase6-marketing.cjs`
- `docs/marketing-automation/phase6b-browser/lib.cjs` and `phase11-browser/seed.cjs`
- `docs/marketing-automation/phase12-browser/matrix.cjs` and `seed-roles.cjs`
- `docs/marketing-automation/00-MASTER-IMPLEMENTATION-PLAN.md`, `76-PHASE-12-FINAL-VERIFICATION-REPORT.md`, `77-PHASE-13-PRODUCTION-ACTIVATION-CHECKLIST.md` and this manifest

## Reproduction and rollback

Use the verified integrated worktree, existing dependencies and dedicated synthetic databases on PostgreSQL port 55439. Use a disposable authenticated AOF Redis instance with an isolated prefix for restart testing. Use only loopback services and mock Marketing providers. Keep JS and browser egress blocked. Reapply the explicit manifest and Jest `--runTestsByPath --runInBand --forceExit=false --detectOpenHandles` to avoid missing OneDrive test files. Preserve the baseline lint artifacts and compare exact diagnostic signatures. Never point the harness at a shared application database.

For a future rollout problem, first stop or disable Marketing execution and preserve queue, delivery, audit, consent and incident records. Disable the affected channels or global Marketing as appropriate. Revert the application to a separately approved known working checkpoint. The Phase 12 changes need no schema rollback. Reconcile uncertain provider outcomes and verify with the approved incident and rollback owners before resuming.

## Feature acceptance matrix

| Area | Evidence |
|---|---|
| Original CRM lifecycle, authorization and roles | Full authenticated lifecycle and ten dashboard/departmental checks |
| Financial integrity | Proposal, subsidy, stock, invoice, payment and unchanged financial snapshot |
| Calendar, promotions and discounts | Event/occurrence and approval/replacement API checks |
| Template library, audiences and consent | Scope, explicit consent, suppressions, personalization and safe previews in automated coverage |
| Email automation | Mock delivery, independent approval, event signatures, unsubscribe, retries, uncertain outcomes and idempotency |
| Social automation | Mock account selection, encryption, safe media, ownership, approval and idempotency |
| Scheduling and reminders | Redis outage/recovery, durable stop/resume and exactly one simulated execution |
| Content Studio, branding and AI | 12 browser assertions and bounded AI draft/preview coverage |
| Analytics, CSV and inbox | 13 browser assertions and scoped aggregate, outcome, cap and deduplication tests |
| Feature switches | Channel off, dry run off, global off and legacy execution refusal |
| Responsive rendering | 36 page checks across 3 widths, both languages and both themes, with 6 supporting browser checks |
| Database and schema | Fourteen migrations, checksum match and no drift |
| Backup and recovery | 58 public tables matched after restore, authenticated dashboard and Analytics passed on restored data |
| Toolchain | Production builds, TypeScript, Prisma and exact lint comparison passed |
| Production activation | Conditional. Phase 12B passed local release verification. Hosting, scoped permissions, the approved test account and production activation require separate approval. |
