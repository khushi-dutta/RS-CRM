# Phase 10 shared-file manifest

Base: snapshot `509133baff5f810fa22be9d46b531e758ab8819a` (`refs/snapshots/phase9-source`, parent `f05bbb4`). List it again with
`git diff --name-status 509133b..feature/marketing-phase10`. Paths are relative to `slar-crm/`.

## New files

| File | Purpose |
|---|---|
| `backend/prisma/migrations/20261225000000_add_marketing_scheduling/migration.sql` | 14th migration, additive |
| `backend/src/marketing/config/scheduler.ts` | Scheduler switch, Redis address, key prefix |
| `backend/src/marketing/routes/schedules.ts` | Scheduler API |
| `backend/src/marketing/services/automation.ts` | Dispatcher, worker, recovery, health |
| `backend/src/marketing/services/schedules.ts` | Create, change, pause, cancel, reconcile, emergency stop |
| `backend/src/marketing/services/schedule-state.ts` | States, locks, result counting |
| `backend/src/marketing/services/schedule-queue.ts` | BullMQ queue and worker, namespace readiness and bounded offline shutdown |
| `backend/src/marketing/services/{business-time,occurrences,reminders}.ts` | Local time, yearly dates, reminders |
| `backend/src/marketing/__tests__/{scheduling,schedule-queue}.test.ts`, `schedule-fixture.ts` | 56 tests and their helper, including access revocation for reminders |
| `frontend/src/marketing/{Schedules,EventSelect}.tsx`, `schedule-api.ts` | Campaign Scheduling page, event selector with year |
| `docs/marketing-automation/phase10-browser/{seed,schedule,outage}.cjs` | Browser checks |
| `docs/marketing-automation/74-…`, `PHASE-10-…` | Report, this manifest, integration requirements |

## Changed existing files

Conflict risk is an estimate for eventual integration with Phase 11A. Git confirms the backend, frontend and shared trees in the snapshot match verified Phase 9 (`9ff55db`). Use the verified Phase 9 commit as the integration base to retain its final documentation.

| File | Exact purpose | Conflict risk |
|---|---|---|
| `backend/prisma/schema.prisma` | 4 models, 4 enums, `eventOccurrenceOn` on `MarketingPromotion` and `MarketingCampaign`, back-relations | High: merge both sides, then `prisma validate` and a drift check |
| `backend/src/index.ts` | Import and one `startAutomation()` call after the notification start | Low |
| `backend/src/marketing/routes/index.ts` | Mounts `scheduleRoutes`; three audit entity types | High: Phase 11A probably adds routes here |
| `backend/src/marketing/validation/common.ts` | Audit actions and `includeSchedules` | High: the same action list grows in each phase |
| `backend/src/marketing/services/audit.ts` | `recordSchedule` and the filter for schedule entries | Medium |
| `backend/src/marketing/utils/errors.ts` | Six error codes | Medium |
| `backend/src/marketing/services/approval-guard.ts` | Optional third parameter `now`, so an offer is checked for the planned time | Low |
| `backend/src/marketing/services/{discounts,discount-calculator}.ts` | Stores and checks the chosen year of an event | Low |
| `backend/src/marketing/services/emails.ts` | Chosen year; schedule ends with a cancelled campaign; released deliveries can be claimed again | Medium |
| `backend/src/marketing/services/social-posts.ts` | Chosen year; schedule ends with a cancelled campaign | Medium |
| `backend/src/marketing/services/social-publishing.ts` | One value: clears `nextRetryAt` on a claim. **Keep it.** Without it a repeated post violates a database check | Medium |
| `backend/.env.example` | Three new entries, all off or empty | Low |
| `frontend/src/marketing/{Discounts,Emails,SocialPosts}.tsx` | Event selector with year; Schedule button opens the new page | Medium |
| `frontend/src/marketing/SocialAccounts.tsx` | Removes two status rows that always said "not configured" | Low |
| `frontend/src/marketing/Approvals.tsx` | Shows the chosen event date to the reviewer | Medium |
| `frontend/src/marketing/Marketing.tsx`, `navigation.tsx` | Replaces the Campaign Scheduling placeholder | Medium: Content Studio changes the same lists |
| `frontend/src/marketing/{api,discounts-api,email-api,social-api,events}.ts` | Response types, audit labels, one date formatter | Medium |
| `frontend/src/i18n/locales/{en,hi}.json` | `marketing.sched.*` and related labels | High: merge by key, then compare both key sets |
| `docs/…/phase6b-browser/lib.cjs` | Ports from the environment (old values stay the default); accepts a phase10 database name | Low |
| `docs/…/{phase8,phase9}-browser/*.cjs` | Four checks no longer expect a disabled Schedule button or the removed status rows | Low |
| docs/marketing-automation/00-MASTER-IMPLEMENTATION-PLAN.md | Records the isolated Phase 10 integration gate | Medium. Retain the verified Phase 9 entries from the integration base |

No Phase 9 baseline test, dependency, lockfile, Jest or lint setting, actual `.env` file or earlier migration was changed. The Phase 10 browser scripts verify the additional Instagram, dark mode and restart scenarios.

## Phase 9 parts that Phase 10 relies on

- `social-publishing.ts`: `startPublication`, `advance`, `reconcile`
- `social-posts.ts`: `postRow`, `approvedText`, `requireReady`
- `social-provider.ts`: `SocialProvider`, `MockSocialProvider`, `MetaProvider`
- `MarketingDelivery` columns `publishStartedAt`, `containerId`, `containerExpiresAt`, `nextRetryAt`, `errorCode` and their checks
- Phase 8 `emails.ts`: `startExecution`, `attemptDelivery`, `emailReady`, type `Run`

If the final Phase 9 commit changed one of these signatures or error codes, adapt `automation.ts` and `schedule-state.ts`.
