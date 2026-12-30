# Phase 10 integration requirements

## 1. Integrate

1. Start from the verified Phase 9 commit `9ff55dbd1387a62d3da301aa379d6387572fee08` on a new branch.
2. Apply only the Phase 10 commits after `509133b` when integration is authorized. The snapshot and verified Phase 9 commit have identical backend, frontend and shared trees. Start from the verified commit to retain its final report and master plan.
   Fetch by local path or export the Phase 10 commits with `git format-patch 509133b..feature/marketing-phase10`.
3. Resolve conflicts with `PHASE-10-SHARED-FILE-MANIFEST.md`.
4. Compare the 13 earlier migrations with the ones used here. Migration 14 needs migration 13 with the same tables and the function
   `marketing_validate_timezone()`. If Phase 11A also adds a migration, order both by time stamp and test a fresh and a populated database.
5. Build `shared` first, then generate the Prisma client, then backend and frontend.
6. Run all tests again. Expected from this side: 589 existing tests in 25 files and 56 new tests in 2 files.

Rollback: set `MARKETING_SCHEDULER_ENABLED=false`, or deploy the earlier code. Keep the new tables and columns; earlier code ignores them.

## 2. Configuration

| Variable | Default | Meaning |
|---|---|---|
| `MARKETING_SCHEDULER_ENABLED` | `false` | Needs `MARKETING_ENABLED=true` as well |
| `MARKETING_REDIS_URL` | empty | Separate Redis. `REDIS_URL` is never used. Empty: schedules are stored and nothing runs |
| `MARKETING_QUEUE_PREFIX` | `rscrm-marketing` | Key prefix; choose one per environment |

`MARKETING_DRY_RUN` has to stay `true`. While it is `false`, nothing is executed.

Redis requirements: version 5 or later, `maxmemory-policy noeviction`, append-only file on, not reachable publicly, a login. If the
`default` user is switched off, it still needs its command and key permissions (`user default off resetpass ~* &* +@all`), because Redis
replays the append-only file as this user. Without them a restart after a crash refuses the stored transactions and loses the jobs. The
CRM recreates lost jobs from PostgreSQL, so this delays work and does not lose schedules.
The community build of Redis used here is for local development only.

## 3. Scheduler API for Phase 11B

Base `/api/marketing`, query `scopeId` (`company` or `dealer:<id>`), answer `{ success, data }`. Reading needs `MARKETING_VIEW`,
changing needs `MARKETING_MANAGE`. The server compares `scopeId` with the caller; another scope gets 403.

| Request | Body | Result |
|---|---|---|
| `GET /schedules?view=open\|problems\|history&channel&page` | | `{ total, page, items: Schedule[] }`, 20 per page |
| `GET /schedules/:id` | | `Schedule` with up to 50 latest attempts |
| `GET /schedules/candidates?page` | | Approved campaigns that can be scheduled |
| `GET /schedules/status` | | Scheduler, queue, channels, emergency stop |
| `POST /schedules` | `campaignId, revision, updatedAt, runAt, timezone` | 201. `runAt` is local time `YYYY-MM-DDTHH:mm` |
| `PATCH /schedules/:id` | `generation, runAt, timezone` | New time |
| `POST /schedules/:id/pause`, `/resume` | `generation` | |
| `POST /schedules/:id/cancel` | `generation, reason` | Final |
| `POST /schedules/:id/reconcile` | `generation, reason?` | Reads results again; with a reason it closes an unclear one. Never sends |
| `POST /schedules/stop` / `POST /schedules/resume` | `reason` / empty object | Emergency stop of the caller's scope |
| `GET /schedules/reminders`, `POST /schedules/reminders` | `eventId, occurrenceOn, kind, daysBefore` | Own reminders only |
| `POST /schedules/reminders/:id/cancel` | empty object | |

The types are in `frontend/src/marketing/schedule-api.ts`. `generation` is the version to send back; an old one gets 409 `STALE_REVISION`.
No field selects live execution.

### Execution states

| State | Meaning | Next |
|---|---|---|
| `PENDING` | Waits for its time, a retry or the end of an emergency stop | `QUEUED`, `PAUSED`, `CANCELLED`, `FAILED` |
| `QUEUED` | Handed to the queue | `RUNNING`, `PENDING`, `PAUSED`, `CANCELLED`, `FAILED` |
| `RUNNING` | A worker holds it with a 60-second lease | `COMPLETED`, `FAILED`, `UNCERTAIN`, `PENDING`, `PAUSED`, `CANCELLED` |
| `PAUSED` | Stopped by a person | `PENDING`, `CANCELLED` |
| `UNCERTAIN` | At least one result is unknown. Never repeated automatically | `COMPLETED`, `FAILED` by reconciliation |
| `COMPLETED`, `FAILED`, `CANCELLED` | Final; the database refuses to reopen them | |

`COMPLETED` does not mean that everything passed: some recipients can have failed or been excluded. Read the counts.
`COMPLETED` with `NOBODY_ELIGIBLE` means that nobody was addressed.

Attempt outcomes: `COMPLETED`, `RETRY`, `INTERRUPTED` (pause, cancellation, stop), `ABANDONED` (worker lost), `UNCERTAIN`, `FAILED`.

## 4. Data for analytics (Phase 11B)

| Source | Use |
|---|---|
| `MarketingSchedule` | One row per planned execution: `scopeId, channel, mode, status, campaignId, eventId, eventOccurrenceOn, runAt, completedAt, errorCode` |
| `MarketingScheduleAttempt` | One row per attempt: `startedAt, finishedAt, outcome, passed, failed, excluded, uncertain, waiting` |
| `MarketingDelivery` | One row per recipient or post: the source for all delivery figures |
| `MarketingAuditLog` | `SCHEDULE_*` actions, read with `includeSchedules=true` |

Rules:

- Always filter by `scopeId`, and always separate `mode`. Every figure so far is `DRY_RUN`; do not show it as sent, delivered or published.
- **Do not add up the counts of several attempts.** Each attempt stores the total for the content at its end. Use the last attempt, or count deliveries.
- Show `uncertain` as its own figure, neither as success nor as failure.
- Group a yearly event by `eventId` and `eventOccurrenceOn`. `NULL` on an earlier record of a yearly event means that the year is unknown; do not fill it in.
- To measure start delay for the current scheduled time, use the earliest `startedAt` from attempts in the current `generation` and subtract `runAt`. Older generations refer to earlier decisions.
- Index for scope and time: `("scopeId", status, "runAt")` and `("scopeId", "startedAt")`.
- There are no open, click or revenue figures in these tables.

## 5. Notifications

A due reminder adds one row to the existing `Notification` table: `type` `MARKETING_REMINDER`, `entityType` `MarketingEvent`, `entityId` the
event, English `title` and `message`, `userId` the person who created the reminder. It is stored together with the reminder's `SENT` state, so
it is created once. It is `SKIPPED` if the person lost access, or if the event is no longer verified or its date changed or passed.
Kinds: `PREPARE_CONTENT`, `REVIEW_DISCOUNTS`, `REVIEW_CAMPAIGNS`. Reminders reuse the current Marketing permission check, including the dealer allowlist and dealer active status. Notification creation stays inside the same transaction. No email, WhatsApp or push message is sent.

There is no notification for a failed or unclear schedule. Phase 11B can add one from the audit actions `SCHEDULE_FAILED` and
`SCHEDULE_UNCERTAIN`; both have no actor when the scheduler caused them.

## 6. For Content Studio (Phase 11A)

- New content becomes schedulable only through the existing campaign, content and approval records.
- Event fields need the year: use `EventSelect`, and send `eventOccurrenceOn` with `eventId`. Without it a yearly event cannot be scheduled.
- Changing an approved campaign needs a new version and a new approval. A schedule stays bound to its exact revision.

## 7. Before any live use

Not part of this phase: real providers (`simulated` in `automation.ts`), the `MARKETING_SCHEDULE` and `MARKETING_PUBLISH` permissions that nobody
holds, a supported production Redis, monitoring, and a separate approval.
