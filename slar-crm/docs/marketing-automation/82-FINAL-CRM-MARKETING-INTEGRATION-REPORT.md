# Final CRM and Marketing integration

**READY FOR DEPLOYMENT COMPATIBILITY REVIEW.** The candidate is local on `feature/rscrm-final-integration`.

| Checkpoint | Commit |
|---|---|
| Common ancestor | `1ee5f84a4ee7f4613524a96f41750d981acd22cf` |
| Verified Marketing and Phase 13B.2 staging preparation | `e93c6880008f3ddae408a377e5549484f2db003f` |
| GitHub main fetched for this integration | `08292c334f72e2b2134528930718ae032e62f026` |
| Verified integration source merge | `b586f26c56734e57ee53db1246b849b5f65a72d1` |

## Integration decisions

- The two source branches changed disjoint file paths from the common ancestor. Git merged cleanly. The integration kept all 24 colleague files byte-for-byte, including the original new suite and the money-test fixture and India-day correction. No conflicting business assertion required a decision.
- The colleague changes preserve scoped customer and documentation assignment, lead validation and assignment, visits and in-app notifications, deal closing, fulfilment holds, bounded refunds, payment and revenue reporting, and persistent escalation rules. The integration introduces no additional solar or finance formula changes.
- The verified Marketing implementation remains in the merge, including dashboard, calendar, promotions, discounts, approvals, consent, templates, email, social accounts and posts, scheduling and emergency stop, Content Studio, AI safeguards, analytics, CSV export, notifications, and staging assets. Authenticated Solar Studio save, load and autosave code, offline lighting, and the locked dependencies were preserved.

## Meta safety controls

- `MARKETING_META_LIVE_ENABLED` enables real account authorization and connection. `MARKETING_META_MANUAL_PUBLISH_ENABLED` separately enables manual publishing for an existing approved account. Both require an explicit true value, and both default off. The staging configuration remains in dry-run mode.
- Connection keeps the named account managers, scope and destination allowlists, encrypted tokens, and one-use OAuth state. Publication checks the separate switch at eligibility, reservation and provider-write boundaries, including Instagram container creation. Named publishers, independent approval, exact revision, destination, cap, emergency stop and idempotency guards remain in place.
- A scoped publisher can reconcile an existing uncertain Instagram result while publication is disabled and authorized Meta connectivity remains enabled. Reconciliation reads provider state and never sends a publication request. Tests exercised unset and false publication settings, publication from an existing connection with new connection disabled, and reconciliation after disabling publication.

## Migration and data reconciliation

The colleague history has 10 migrations. The shared 10 SQL files match exactly by SHA-256. The four remaining Marketing migrations extend that history in their existing order. No historical file changed and no reconciliation migration was needed. A fresh installation and an upgrade from the colleague’s exact 10-migration baseline both reached 14 applied migrations with zero Prisma schema drift.

The upgrade retained identical full snapshots of synthetic dealer, employee, customer, invoice and payment records. The fixture invoice remained ₹11,800, the payment ₹2,500 and the outstanding balance ₹9,300. The deployment’s own migration ledger still needs to be confirmed.

| Migration | Source | Canonical SQL SHA-256 |
|---|---|---|
| `20260410133246_add_chatbot_support` | Shared | `1d35e1c6ce5c10ed5bc074bf77ef4da0bf10cf18814da3b48cb747f863cfaace` |
| `20260411000000_add_task_management` | Shared | `7dc19160d665a799fc780aa105365a3532cba7a1a315d8126ef24f43799561b4` |
| `20260411085115_add_user_hierarchy` | Shared | `b2b361c06fd9eef40e3a41200bf0c3ced7f020aa4ae69afd83b672def681ef00` |
| `20260411092025_add_team_hierarchy` | Shared | `dde920279286de949910b9ab897077f35dfbee5a3db43113cae428c316dde8c1` |
| `20260411092026_add_hierarchy_constraints` | Shared | `18869b8d3e22ba39fbe3d964a593cbd5b28ed01c46b0c853951e3cc07cd40779` |
| `20260411094923_add_performance_snapshot_table` | Shared | `351db7c073b5d9bd5c0b53f3882cfdccf6ff69378328c70fb170ab5f46b46e58` |
| `20260411104227_extend_escalation_log_for_team_management` | Shared | `fee71d0ad2b57d72e739e8da42a299e363d6d27e3bcabb4cd3eec5163d19a871` |
| `20260411105147_add_escalation_status_enum` | Shared | `47196de5da9b7ff1454d266ecf64368fcbe61c9b6fd0622745f1a55bda4cb0d9` |
| `20260413000000_add_ai_voice_campaigns` | Shared | `eb2feede5a751b067e3587b2e509a629c37d2e43d6e036ca8b600e597e045265` |
| `20261214000000_add_attendance_settings_travellog_solar_and_indexes` | Shared | `75e3e1dcafc7dfb2e5e00a726d34f73edf89fb08c032fb065e053b1846c925a0` |
| `20261222000000_add_marketing_automation_foundation` | Marketing | `0463fae5f0fc6fef723f594401cb5c9901fc136e78ade0136e85de89e87f12d8` |
| `20261223000000_add_marketing_provider_events` | Marketing | `1843c2937928ef9fad7087c85e7b6b7bb1c745b6a7632b171d368564fdf65f47` |
| `20261224000000_add_marketing_social_connections` | Marketing | `243e8c08a3b9bb5e990a6b3757b95c20cb4d7e1fbb9d95a157bf31b474bc0a3a` |
| `20261225000000_add_marketing_scheduling` | Marketing | `ed5ea106223020a4dde6dc9ae2e1cce3eee276157a56e6ea754b271b186af980` |

## Verification

| Area | Observed result |
|---|---|
| Combined regression | 726 passed across 35 explicit suites. Zero failures, skips, todo cases or reported open handles. The prior 688 test identities, including the original CRM coverage, were reconciled. The colleague suite ran 35 cases and three Meta gate cases were added. Six parameterized names containing generated UUIDs or timestamps were matched using the unchanged test source and normalized fixture values. |
| CRM and financial workflows | The full 17-step lifecycle test passed along with lead and visit flows, customer and dealer scope checks, deal closing, payments, approved refund caps, net accounting totals, notifications, and escalation and fulfilment checks. |
| Browser | Normal sign-in rendered all ten role dashboards. The Marketing overview, approvals, Content Studio, analytics and social views rendered. Real Meta connection and publishing reported disabled, and the synthetic connection route returned the mock provider. Solar Studio saved and reopened a synthetic design and rendered the offline 3D canvas. |
| Marketing execution | The existing PostgreSQL and Redis-backed scheduler and recovery cases, simulated social delivery, editorial approvals, analytics and CSV tests passed. Provider tests used stubbed transports. |
| Builds and static checks | Both production builds, both TypeScript checks, Prisma generation, validation and drift checks passed on Node.js 24.24.0. Lint matched all 141 diagnostics with zero additions or removals. Native msgpackr, esbuild, Rollup and Socket.IO and CI configuration checks passed locally. |

The run used three new synthetic PostgreSQL databases on the existing loopback server, a unique authenticated Redis namespace, and browser ports 3011 and 4011. Existing services were left running. The two integration application processes were stopped after the browser smoke checks. The exact executed paths are in the [35-suite CI manifest](../../deploy/staging/verification/suite-manifest.json).

## Requirements before production and rollback

- Obtain the actual deployed frontend and backend commit or image digest, and the production migration ledger including checksums and failures. Confirm runtime versions, capacity, network isolation, proxy and certificate configuration, and operational owners. The fetched GitHub commit identifies the reviewed source.
- Rehearse on an approved isolated Linux environment using the deployment’s actual version and a synthetic or owner-approved sanitized baseline. Reconcile drift and pending migrations there. Validate the backup restore, release checks, and scoped log redaction. Get deployment and security approval before touching production, and keep live Meta, scheduling, email and external AI disabled through the initial rollout.
- Retain the prior application artifacts and an independently verified backup. If rollout verification fails, restore the prior compatible application artifacts and disable Marketing access. Retain database volumes and migration history. Assess any database recovery separately with the database owner so legitimate intervening writes are preserved.

Production was left untouched. There were no pushes, merges into main, deployments, production database operations, real provider authorizations or external deliveries.

## Source file manifests

<details>
<summary>Colleague CRM changes from the common ancestor (24 files)</summary>

```text
M	slar-crm/backend/src/__tests__/phase3-money.test.ts
A	slar-crm/backend/src/__tests__/phase7-visits-notifications.test.ts
M	slar-crm/backend/src/controllers/customer.controller.ts
M	slar-crm/backend/src/controllers/escalation.controller.ts
M	slar-crm/backend/src/controllers/finance.controller.ts
M	slar-crm/backend/src/controllers/lead.controller.ts
M	slar-crm/backend/src/controllers/payment.controller.ts
M	slar-crm/backend/src/controllers/project-head.controller.ts
M	slar-crm/backend/src/controllers/rawLead.controller.ts
M	slar-crm/backend/src/controllers/visit.controller.ts
M	slar-crm/backend/src/routes/payment.routes.ts
M	slar-crm/backend/src/routes/visit.routes.ts
M	slar-crm/backend/src/services/deal.service.ts
M	slar-crm/backend/src/services/escalation-engine.service.ts
M	slar-crm/backend/src/services/fulfilment.service.ts
A	slar-crm/backend/src/services/lead-notification.service.ts
M	slar-crm/backend/src/services/project-head.service.ts
A	slar-crm/backend/src/services/visit.service.ts
M	slar-crm/backend/src/utils/access.ts
M	slar-crm/frontend/src/components/deal/DealClosingModal.tsx
M	slar-crm/frontend/src/pages/accountant/PaymentHistory.tsx
M	slar-crm/frontend/src/pages/customer/CustomerPage.tsx
M	slar-crm/frontend/src/pages/salesperson/VisitDetail.tsx
M	slar-crm/frontend/src/pages/salesperson/VisitMap.tsx
```

</details>

<details>
<summary>Verified Marketing-side changes from the common ancestor (301 files)</summary>

```text
M	.github/workflows/ci.yml
A	slar-crm/.dockerignore
M	slar-crm/backend/.env.example
M	slar-crm/backend/package.json
A	slar-crm/backend/prisma/migrations/20261222000000_add_marketing_automation_foundation/migration.sql
A	slar-crm/backend/prisma/migrations/20261223000000_add_marketing_provider_events/migration.sql
A	slar-crm/backend/prisma/migrations/20261224000000_add_marketing_social_connections/migration.sql
A	slar-crm/backend/prisma/migrations/20261225000000_add_marketing_scheduling/migration.sql
M	slar-crm/backend/prisma/schema.prisma
A	slar-crm/backend/src/__tests__/phase12b-spreadsheet.test.ts
A	slar-crm/backend/src/__tests__/solar-studio-persistence.test.ts
M	slar-crm/backend/src/controllers/solar-project.controller.ts
M	slar-crm/backend/src/index.ts
A	slar-crm/backend/src/marketing/__tests__/api-foundation.test.ts
A	slar-crm/backend/src/marketing/__tests__/audiences.test.ts
A	slar-crm/backend/src/marketing/__tests__/configuration.test.ts
A	slar-crm/backend/src/marketing/__tests__/discount-validation.test.ts
A	slar-crm/backend/src/marketing/__tests__/discounts.test.ts
A	slar-crm/backend/src/marketing/__tests__/email-events.test.ts
A	slar-crm/backend/src/marketing/__tests__/email-fixture.ts
A	slar-crm/backend/src/marketing/__tests__/emails.test.ts
A	slar-crm/backend/src/marketing/__tests__/events.test.ts
A	slar-crm/backend/src/marketing/__tests__/foundation.test.ts
A	slar-crm/backend/src/marketing/__tests__/meta-manual.test.ts
A	slar-crm/backend/src/marketing/__tests__/phase12-release.test.ts
A	slar-crm/backend/src/marketing/__tests__/phase12b-validation.test.ts
A	slar-crm/backend/src/marketing/__tests__/schedule-fixture.ts
A	slar-crm/backend/src/marketing/__tests__/schedule-queue.test.ts
A	slar-crm/backend/src/marketing/__tests__/scheduling.test.ts
A	slar-crm/backend/src/marketing/__tests__/social-files.ts
A	slar-crm/backend/src/marketing/__tests__/social-units.test.ts
A	slar-crm/backend/src/marketing/__tests__/social.test.ts
A	slar-crm/backend/src/marketing/__tests__/studio-reporting.test.ts
A	slar-crm/backend/src/marketing/__tests__/studio.test.ts
A	slar-crm/backend/src/marketing/__tests__/templates.test.ts
A	slar-crm/backend/src/marketing/config/email.ts
A	slar-crm/backend/src/marketing/config/feature-flags.ts
A	slar-crm/backend/src/marketing/config/meta-pilot.ts
A	slar-crm/backend/src/marketing/config/scheduler.ts
A	slar-crm/backend/src/marketing/config/social.ts
A	slar-crm/backend/src/marketing/routes/discounts.ts
A	slar-crm/backend/src/marketing/routes/emails.ts
A	slar-crm/backend/src/marketing/routes/events.ts
A	slar-crm/backend/src/marketing/routes/index.ts
A	slar-crm/backend/src/marketing/routes/library.ts
A	slar-crm/backend/src/marketing/routes/schedules.ts
A	slar-crm/backend/src/marketing/routes/social.ts
A	slar-crm/backend/src/marketing/routes/studio.ts
A	slar-crm/backend/src/marketing/services/access.ts
A	slar-crm/backend/src/marketing/services/approval-guard.ts
A	slar-crm/backend/src/marketing/services/approvals.ts
A	slar-crm/backend/src/marketing/services/audiences.ts
A	slar-crm/backend/src/marketing/services/audit.ts
A	slar-crm/backend/src/marketing/services/automation.ts
A	slar-crm/backend/src/marketing/services/business-time.ts
A	slar-crm/backend/src/marketing/services/calendar.ts
A	slar-crm/backend/src/marketing/services/consent-records.ts
A	slar-crm/backend/src/marketing/services/consent.ts
A	slar-crm/backend/src/marketing/services/discount-calculator.ts
A	slar-crm/backend/src/marketing/services/discounts.ts
A	slar-crm/backend/src/marketing/services/email-provider.ts
A	slar-crm/backend/src/marketing/services/emails.ts
A	slar-crm/backend/src/marketing/services/events.ts
A	slar-crm/backend/src/marketing/services/occurrences.ts
A	slar-crm/backend/src/marketing/services/provider-events.ts
A	slar-crm/backend/src/marketing/services/reminders.ts
A	slar-crm/backend/src/marketing/services/schedule-queue.ts
A	slar-crm/backend/src/marketing/services/schedule-state.ts
A	slar-crm/backend/src/marketing/services/schedules.ts
A	slar-crm/backend/src/marketing/services/serializable.ts
A	slar-crm/backend/src/marketing/services/social-accounts.ts
A	slar-crm/backend/src/marketing/services/social-image.ts
A	slar-crm/backend/src/marketing/services/social-media.ts
A	slar-crm/backend/src/marketing/services/social-posts.ts
A	slar-crm/backend/src/marketing/services/social-provider.ts
A	slar-crm/backend/src/marketing/services/social-publishing.ts
A	slar-crm/backend/src/marketing/services/social-vault.ts
A	slar-crm/backend/src/marketing/services/social-webhook.ts
A	slar-crm/backend/src/marketing/services/studio-ai.ts
A	slar-crm/backend/src/marketing/services/studio-analytics.ts
A	slar-crm/backend/src/marketing/services/studio-notifications.ts
A	slar-crm/backend/src/marketing/services/studio.ts
A	slar-crm/backend/src/marketing/services/template-renderer.ts
A	slar-crm/backend/src/marketing/services/templates.ts
A	slar-crm/backend/src/marketing/services/unsubscribe.ts
A	slar-crm/backend/src/marketing/utils/errors.ts
A	slar-crm/backend/src/marketing/validation/common.ts
M	slar-crm/backend/src/middlewares/logger.ts
M	slar-crm/backend/src/utils/s3.ts
M	slar-crm/backend/src/utils/server-error.ts
A	slar-crm/deploy/staging/Dockerfile
A	slar-crm/deploy/staging/backend.env.example
A	slar-crm/deploy/staging/ci.sh
A	slar-crm/deploy/staging/compose.env.example
A	slar-crm/deploy/staging/compose.yaml
A	slar-crm/deploy/staging/env-check.cjs
A	slar-crm/deploy/staging/meta-pilot.example.json
A	slar-crm/deploy/staging/migrate.env.example
A	slar-crm/deploy/staging/nginx.conf
A	slar-crm/deploy/staging/readiness.cjs
A	slar-crm/deploy/staging/verification/check.cjs
A	slar-crm/deploy/staging/verification/lint-baseline.json
A	slar-crm/deploy/staging/verification/suite-manifest.json
A	slar-crm/docs/marketing-automation/00-MASTER-IMPLEMENTATION-PLAN.md
A	slar-crm/docs/marketing-automation/01-REPOSITORY-AUDIT.md
A	slar-crm/docs/marketing-automation/02-EXISTING-FUNCTIONALITY-MAP.md
A	slar-crm/docs/marketing-automation/03-BASELINE-TEST-REPORT.md
A	slar-crm/docs/marketing-automation/04-REGRESSION-PROTECTION-MATRIX.md
A	slar-crm/docs/marketing-automation/05-PROPOSED-MARKETING-ARCHITECTURE.md
A	slar-crm/docs/marketing-automation/06-DATABASE-PROTECTION-STRATEGY.md
A	slar-crm/docs/marketing-automation/07-SECURITY-AND-PERMISSION-PLAN.md
A	slar-crm/docs/marketing-automation/08-ROLLBACK-STRATEGY.md
A	slar-crm/docs/marketing-automation/09-PHASE-1-COMPLETION-REPORT.md
A	slar-crm/docs/marketing-automation/10-PHASE-1B-VERIFICATION-REPORT.md
A	slar-crm/docs/marketing-automation/11-EXISTING-LINT-BASELINE.md
A	slar-crm/docs/marketing-automation/12-LOCAL-TEST-ENVIRONMENT-GUIDE.md
A	slar-crm/docs/marketing-automation/13-PHASE-2-DATABASE-DESIGN.md
A	slar-crm/docs/marketing-automation/14-MARKETING-ENTITY-RELATIONSHIPS.md
A	slar-crm/docs/marketing-automation/15-MARKETING-MIGRATION-REPORT.md
A	slar-crm/docs/marketing-automation/16-PHASE-2-REGRESSION-REPORT.md
A	slar-crm/docs/marketing-automation/17-PHASE-2-COMPLETION-REPORT.md
A	slar-crm/docs/marketing-automation/18-PHASE-3-BACKEND-ARCHITECTURE.md
A	slar-crm/docs/marketing-automation/19-MARKETING-API-CONTRACT.md
A	slar-crm/docs/marketing-automation/20-MARKETING-AUTHORIZATION-AND-SCOPE.md
A	slar-crm/docs/marketing-automation/21-MARKETING-FEATURE-FLAGS.md
A	slar-crm/docs/marketing-automation/22-MARKETING-CONSENT-AND-APPROVAL-GUARDS.md
A	slar-crm/docs/marketing-automation/23-MARKETING-AUDIT-SECURITY.md
A	slar-crm/docs/marketing-automation/24-PHASE-3-REGRESSION-REPORT.md
A	slar-crm/docs/marketing-automation/25-PHASE-3-COMPLETION-REPORT.md
A	slar-crm/docs/marketing-automation/26-PHASE-4-FRONTEND-ARCHITECTURE.md
A	slar-crm/docs/marketing-automation/27-MARKETING-ROUTES-AND-NAVIGATION.md
A	slar-crm/docs/marketing-automation/28-MARKETING-UI-PERMISSIONS-AND-SCOPES.md
A	slar-crm/docs/marketing-automation/29-MARKETING-DASHBOARD-AND-SETTINGS.md
A	slar-crm/docs/marketing-automation/30-PHASE-4-FRONTEND-VERIFICATION.md
A	slar-crm/docs/marketing-automation/31-EXTERNAL-SERVICE-TEST-ISOLATION.md
A	slar-crm/docs/marketing-automation/32-PHASE-4-REGRESSION-REPORT.md
A	slar-crm/docs/marketing-automation/33-PHASE-4-COMPLETION-REPORT.md
A	slar-crm/docs/marketing-automation/34-PHASE-5-EVENT-MANAGEMENT-ARCHITECTURE.md
A	slar-crm/docs/marketing-automation/35-MARKETING-EVENT-API-CONTRACT.md
A	slar-crm/docs/marketing-automation/36-FESTIVAL-CALENDAR-AND-RECURRENCE.md
A	slar-crm/docs/marketing-automation/37-PROMOTIONAL-EVENTS-USER-GUIDE.md
A	slar-crm/docs/marketing-automation/38-PHASE-5-SECURITY-AND-OWNERSHIP.md
A	slar-crm/docs/marketing-automation/39-PHASE-5-FRONTEND-VERIFICATION.md
A	slar-crm/docs/marketing-automation/40-PHASE-5-REGRESSION-REPORT.md
A	slar-crm/docs/marketing-automation/41-PHASE-5-COMPLETION-REPORT.md
A	slar-crm/docs/marketing-automation/42-PHASE-6-DISCOUNT-ARCHITECTURE.md
A	slar-crm/docs/marketing-automation/43-MARKETING-DISCOUNT-API-CONTRACT.md
A	slar-crm/docs/marketing-automation/44-DISCOUNT-CALCULATION-AND-ELIGIBILITY.md
A	slar-crm/docs/marketing-automation/45-MARKETING-APPROVAL-WORKFLOW.md
A	slar-crm/docs/marketing-automation/46-PHASE-6-SECURITY-AND-CONCURRENCY.md
A	slar-crm/docs/marketing-automation/47-PHASE-6-FRONTEND-VERIFICATION.md
A	slar-crm/docs/marketing-automation/48-PHASE-6-REGRESSION-REPORT.md
A	slar-crm/docs/marketing-automation/49-PHASE-6-COMPLETION-REPORT.md
A	slar-crm/docs/marketing-automation/50-PHASE-7-AUDIENCE-ARCHITECTURE.md
A	slar-crm/docs/marketing-automation/51-MARKETING-AUDIENCE-API-CONTRACT.md
A	slar-crm/docs/marketing-automation/52-MARKETING-CONSENT-AND-SUPPRESSION.md
A	slar-crm/docs/marketing-automation/53-MARKETING-TEMPLATE-LIBRARY.md
A	slar-crm/docs/marketing-automation/54-TEMPLATE-RENDERING-AND-SECURITY.md
A	slar-crm/docs/marketing-automation/55-PHASE-7-FRONTEND-VERIFICATION.md
A	slar-crm/docs/marketing-automation/56-PHASE-7-REGRESSION-REPORT.md
A	slar-crm/docs/marketing-automation/57-PHASE-7-COMPLETION-REPORT.md
A	slar-crm/docs/marketing-automation/58-PHASE-8-EMAIL-ARCHITECTURE.md
A	slar-crm/docs/marketing-automation/59-MARKETING-EMAIL-API-CONTRACT.md
A	slar-crm/docs/marketing-automation/60-EMAIL-DELIVERY-AND-IDEMPOTENCY.md
A	slar-crm/docs/marketing-automation/61-UNSUBSCRIBE-AND-SUPPRESSION.md
A	slar-crm/docs/marketing-automation/62-SENDGRID-CONFIGURATION-AND-WEBHOOKS.md
A	slar-crm/docs/marketing-automation/63-PHASE-8-FRONTEND-VERIFICATION.md
A	slar-crm/docs/marketing-automation/64-PHASE-8-REGRESSION-REPORT.md
A	slar-crm/docs/marketing-automation/65-PHASE-8-COMPLETION-REPORT.md
A	slar-crm/docs/marketing-automation/66-PHASE-9-SOCIAL-ARCHITECTURE.md
A	slar-crm/docs/marketing-automation/67-SOCIAL-ACCOUNT-AUTHORIZATION-AND-SECURITY.md
A	slar-crm/docs/marketing-automation/68-SOCIAL-POST-API-CONTRACT.md
A	slar-crm/docs/marketing-automation/69-MEDIA-AND-PUBLISHING-PROVIDERS.md
A	slar-crm/docs/marketing-automation/70-SOCIAL-DELIVERY-AND-IDEMPOTENCY.md
A	slar-crm/docs/marketing-automation/72-PHASE-9-REGRESSION-REPORT.md
A	slar-crm/docs/marketing-automation/73-PHASE-10-INTEGRATION-REPORT.md
A	slar-crm/docs/marketing-automation/74-PHASE-10-COMPLETION-REPORT.md
A	slar-crm/docs/marketing-automation/75-PHASE-11-COMPLETION-REPORT.md
A	slar-crm/docs/marketing-automation/76-PHASE-12-FINAL-VERIFICATION-REPORT.md
A	slar-crm/docs/marketing-automation/77-PHASE-13-PRODUCTION-ACTIVATION-CHECKLIST.md
A	slar-crm/docs/marketing-automation/78-PHASE-12B-SECURITY-REMEDIATION-REPORT.md
A	slar-crm/docs/marketing-automation/79-PHASE-13A-PRODUCTION-PREPARATION-REPORT.md
A	slar-crm/docs/marketing-automation/80-PHASE-13B1-META-LIVE-PREPARATION-REPORT.md
A	slar-crm/docs/marketing-automation/81-PHASE-13B2-STAGING-AND-META-CONFIGURATION-REPORT.md
A	slar-crm/docs/marketing-automation/PHASE-10-INTEGRATION-REQUIREMENTS.md
A	slar-crm/docs/marketing-automation/PHASE-10-SHARED-FILE-MANIFEST.md
A	slar-crm/docs/marketing-automation/PHASE-11-SHARED-FILE-MANIFEST.md
A	slar-crm/docs/marketing-automation/PHASE-12-RELEASE-MANIFEST.md
A	slar-crm/docs/marketing-automation/PHASE-5-EVENT-INTEGRATION-CONTRACT.md
A	slar-crm/docs/marketing-automation/phase10-browser/outage.cjs
A	slar-crm/docs/marketing-automation/phase10-browser/schedule.cjs
A	slar-crm/docs/marketing-automation/phase10-browser/seed.cjs
A	slar-crm/docs/marketing-automation/phase11-browser/seed.cjs
A	slar-crm/docs/marketing-automation/phase11-browser/verify.cjs
A	slar-crm/docs/marketing-automation/phase12-browser/matrix.cjs
A	slar-crm/docs/marketing-automation/phase12-browser/seed-roles.cjs
A	slar-crm/docs/marketing-automation/phase12b-browser/editor.cjs
A	slar-crm/docs/marketing-automation/phase12b-browser/pdf.cjs
A	slar-crm/docs/marketing-automation/phase12b-browser/solar-persistence.cjs
A	slar-crm/docs/marketing-automation/phase12b-browser/solar.cjs
A	slar-crm/docs/marketing-automation/phase13b-browser/manual-meta.cjs
A	slar-crm/docs/marketing-automation/phase6b-browser/approvals.cjs
A	slar-crm/docs/marketing-automation/phase6b-browser/calendar.cjs
A	slar-crm/docs/marketing-automation/phase6b-browser/corrections.cjs
A	slar-crm/docs/marketing-automation/phase6b-browser/discounts.cjs
A	slar-crm/docs/marketing-automation/phase6b-browser/display.cjs
A	slar-crm/docs/marketing-automation/phase6b-browser/lib.cjs
A	slar-crm/docs/marketing-automation/phase6b-browser/roles.cjs
A	slar-crm/docs/marketing-automation/phase6b-browser/screenshots/6c-approval-dates-en.jpg
A	slar-crm/docs/marketing-automation/phase6b-browser/screenshots/6c-approval-dates-hi.jpg
A	slar-crm/docs/marketing-automation/phase6b-browser/screenshots/6c-clear-filters-en.jpg
A	slar-crm/docs/marketing-automation/phase6b-browser/screenshots/6c-clear-filters-hi.jpg
A	slar-crm/docs/marketing-automation/phase6b-browser/screenshots/6c-event-links-dark-en.jpg
A	slar-crm/docs/marketing-automation/phase6b-browser/screenshots/6c-event-links-light-en.jpg
A	slar-crm/docs/marketing-automation/phase6b-browser/screenshots/approval-review.jpg
A	slar-crm/docs/marketing-automation/phase6b-browser/screenshots/approval-self.jpg
A	slar-crm/docs/marketing-automation/phase6b-browser/screenshots/calendar-month.jpg
A	slar-crm/docs/marketing-automation/phase6b-browser/screenshots/defect-clear-filters-key.jpg
A	slar-crm/docs/marketing-automation/phase6b-browser/screenshots/defect-dark-event-links.jpg
A	slar-crm/docs/marketing-automation/phase6b-browser/screenshots/desktop-hi-dark-discounts.jpg
A	slar-crm/docs/marketing-automation/phase6b-browser/screenshots/discount-fixed-form.jpg
A	slar-crm/docs/marketing-automation/phase6b-browser/screenshots/mobile-en-discounts.jpg
A	slar-crm/docs/marketing-automation/phase6b-browser/screenshots/mobile-hi-dark-form.jpg
A	slar-crm/docs/marketing-automation/phase6b-browser/screenshots/overview.jpg
A	slar-crm/docs/marketing-automation/phase6b-browser/screenshots/tablet-hi-dark-approval.jpg
A	slar-crm/docs/marketing-automation/phase7-browser/audiences.cjs
A	slar-crm/docs/marketing-automation/phase7-browser/disabled.cjs
A	slar-crm/docs/marketing-automation/phase7-browser/display.cjs
A	slar-crm/docs/marketing-automation/phase7-browser/screenshots/audience-breakdown.jpg
A	slar-crm/docs/marketing-automation/phase7-browser/screenshots/consent-history.jpg
A	slar-crm/docs/marketing-automation/phase7-browser/screenshots/p7-desktop-hi-dark-audiences.jpg
A	slar-crm/docs/marketing-automation/phase7-browser/screenshots/p7-desktop-hi-dark-templates.jpg
A	slar-crm/docs/marketing-automation/phase7-browser/screenshots/p7-mobile-en-template-preview.jpg
A	slar-crm/docs/marketing-automation/phase7-browser/screenshots/p7-tablet-en-consent-history.jpg
A	slar-crm/docs/marketing-automation/phase7-browser/screenshots/template-email.jpg
A	slar-crm/docs/marketing-automation/phase7-browser/screenshots/template-social.jpg
A	slar-crm/docs/marketing-automation/phase7-browser/screenshots/template-versions.jpg
A	slar-crm/docs/marketing-automation/phase7-browser/templates.cjs
A	slar-crm/docs/marketing-automation/phase8-browser/dealer.cjs
A	slar-crm/docs/marketing-automation/phase8-browser/disabled.cjs
A	slar-crm/docs/marketing-automation/phase8-browser/display.cjs
A	slar-crm/docs/marketing-automation/phase8-browser/emails.cjs
A	slar-crm/docs/marketing-automation/phase8-browser/screenshots/email-dry-run.jpg
A	slar-crm/docs/marketing-automation/phase8-browser/screenshots/email-pending.jpg
A	slar-crm/docs/marketing-automation/phase8-browser/screenshots/p8-desktop-en-settings.jpg
A	slar-crm/docs/marketing-automation/phase8-browser/screenshots/p8-mobile-hi-dark-email-details.jpg
A	slar-crm/docs/marketing-automation/phase8-browser/screenshots/p8-tablet-hi-dark-emails.jpg
A	slar-crm/docs/marketing-automation/phase8-browser/screenshots/unsubscribe.jpg
A	slar-crm/docs/marketing-automation/phase9-browser/dealer.cjs
A	slar-crm/docs/marketing-automation/phase9-browser/disabled.cjs
A	slar-crm/docs/marketing-automation/phase9-browser/display.cjs
A	slar-crm/docs/marketing-automation/phase9-browser/isolation.cjs
A	slar-crm/docs/marketing-automation/phase9-browser/social.cjs
A	slar-crm/docs/marketing-automation/verify-phase6-lifecycle.cjs
A	slar-crm/docs/marketing-automation/verify-phase6-marketing.cjs
M	slar-crm/frontend/package.json
M	slar-crm/frontend/src/App.tsx
M	slar-crm/frontend/src/components/solar-studio/store/designStore.ts
M	slar-crm/frontend/src/components/solar-studio/toolbar/TopBar.tsx
M	slar-crm/frontend/src/components/solar-studio/views/ThreeJSView.tsx
M	slar-crm/frontend/src/i18n/locales/en.json
M	slar-crm/frontend/src/i18n/locales/hi.json
M	slar-crm/frontend/src/layouts/AppShell.tsx
A	slar-crm/frontend/src/marketing/Approvals.tsx
A	slar-crm/frontend/src/marketing/Audiences.tsx
A	slar-crm/frontend/src/marketing/Calendar.tsx
A	slar-crm/frontend/src/marketing/ContentStudio.tsx
A	slar-crm/frontend/src/marketing/Discounts.tsx
A	slar-crm/frontend/src/marketing/Emails.tsx
A	slar-crm/frontend/src/marketing/EventDrawer.tsx
A	slar-crm/frontend/src/marketing/EventSelect.tsx
A	slar-crm/frontend/src/marketing/History.tsx
A	slar-crm/frontend/src/marketing/Marketing.tsx
A	slar-crm/frontend/src/marketing/MarketingAnalytics.tsx
A	slar-crm/frontend/src/marketing/PostPreview.tsx
A	slar-crm/frontend/src/marketing/Schedules.tsx
A	slar-crm/frontend/src/marketing/SocialAccounts.tsx
A	slar-crm/frontend/src/marketing/SocialCallback.tsx
A	slar-crm/frontend/src/marketing/SocialPosts.tsx
A	slar-crm/frontend/src/marketing/Templates.tsx
A	slar-crm/frontend/src/marketing/Unsubscribe.tsx
A	slar-crm/frontend/src/marketing/api.ts
A	slar-crm/frontend/src/marketing/discounts-api.ts
A	slar-crm/frontend/src/marketing/email-api.ts
A	slar-crm/frontend/src/marketing/events.ts
A	slar-crm/frontend/src/marketing/library-api.ts
A	slar-crm/frontend/src/marketing/library-ui.tsx
A	slar-crm/frontend/src/marketing/navigation.tsx
A	slar-crm/frontend/src/marketing/preview-frame.ts
A	slar-crm/frontend/src/marketing/schedule-api.ts
A	slar-crm/frontend/src/marketing/social-api.ts
A	slar-crm/frontend/src/marketing/studio-api.ts
A	slar-crm/frontend/src/pages/calling-staff/TemplateRichText.tsx
M	slar-crm/frontend/src/pages/calling-staff/Templates.tsx
A	slar-crm/frontend/src/pages/calling-staff/template-html.ts
M	slar-crm/frontend/src/pages/solar-designer/StudioPage.tsx
M	slar-crm/frontend/vite.config.ts
M	slar-crm/package-lock.json
M	slar-crm/package.json
M	slar-crm/shared/package.json
M	slar-crm/shared/src/schemas/index.ts
```

</details>

<details>
<summary>Integration changes outside the 24 colleague files (11 files)</summary>

```text
M	slar-crm/backend/src/marketing/__tests__/meta-manual.test.ts
M	slar-crm/backend/src/marketing/config/meta-pilot.ts
M	slar-crm/backend/src/marketing/services/social-accounts.ts
M	slar-crm/backend/src/marketing/services/social-publishing.ts
M	slar-crm/deploy/staging/backend.env.example
M	slar-crm/deploy/staging/ci.sh
M	slar-crm/deploy/staging/compose.yaml
M	slar-crm/deploy/staging/verification/check.cjs
M	slar-crm/deploy/staging/verification/suite-manifest.json
M	slar-crm/frontend/src/i18n/locales/en.json
M	slar-crm/frontend/src/i18n/locales/hi.json
```

</details>
