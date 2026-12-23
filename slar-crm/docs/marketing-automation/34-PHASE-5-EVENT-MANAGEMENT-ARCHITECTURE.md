# Event architecture and shared-file manifest

Phase 5 builds on d0f07dea394c5eea6ef3e879f11779195c0f46f6. The same MarketingEvent rows serve the calendar and promotional list. No schema, index, dependency, legacy route or startup changes. No seed, scheduler, provider, worker or discount operation.

## Dedicated code

Under backend/src/marketing, routes/events.ts mounts authenticated handlers, services/calendar.ts validates dates and projects occurrences, services/events.ts owns writes and locking, and __tests__/events.test.ts exercises PostgreSQL and HTTP behavior. Under frontend/src/marketing, events.ts validates responses and fetches scoped records, Calendar.tsx renders the three views, promotions and upcoming activity, and EventDrawer.tsx handles details and confirmed changes.

## Shared-file change manifest

| Path relative to slar-crm | Integration |
|---|---|
| backend/src/marketing/routes/index.ts | Mount event router after shared authentication and allow event audit projections |
| backend/src/marketing/services/audit.ts | Record event actions and opt in to combined history |
| backend/src/marketing/validation/common.ts | Allowlisted audit action and includeEvents query |
| frontend/src/marketing/api.ts | Reuse validated request helper for JSON writes, combined audit action schema |
| frontend/src/marketing/History.tsx | Localized event filters and entity labels |
| frontend/src/marketing/Marketing.tsx | Render calendar and promotions in existing slots, replace upcoming placeholder |
| frontend/src/marketing/navigation.tsx | Remove planned badges only for calendar and promotions |
| frontend/src/i18n/locales/en.json and hi.json | Append matching marketing keys without changing prior values |
| docs/marketing-automation/00-MASTER-IMPLEMENTATION-PLAN.md | Record Phase 5 outcome |

The two protected namespaces remain /admin/marketing and /dealer/marketing. All Phase 6 placeholders and permissions remain unchanged. See [integration contract](PHASE-5-EVENT-INTEGRATION-CONTRACT.md). No other worktree is required.
