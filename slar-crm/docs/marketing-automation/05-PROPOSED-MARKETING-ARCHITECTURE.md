# Isolation design

Use backend/src/{routes,controllers,services,workers,__tests__}/marketing and frontend/src/{pages,components,hooks}/marketing. A dedicated React Query namespace calls /api/marketing. Controllers resolve actor and tenant, services version content and recipients, then atomically record approval and pending work. A separate producer claims due work. Dedicated BullMQ queues carry opaque IDs. Consumers reload authorization, consent and a unique delivery record. Quarantine ambiguous provider timeouts for reconciliation before retry. No legacy campaign consumption.

Proposed environment defaults, documentation only

    MARKETING_ENABLED=false
    MARKETING_EMAIL_ENABLED=false
    MARKETING_SOCIAL_ENABLED=false
    MARKETING_AI_ENABLED=false
    MARKETING_DRY_RUN=true

Only explicit true enables a capability. Only explicit false permits leaving dry run. Master off means no router, links, dynamic provider imports, credentials checks, jobs, extra Redis connections or external calls. Dry run uses local previews and synthetic receipts only. Validate credentials lazily for each enabled channel and fail closed locally. Recheck gates at execution and on retries. Leave DISABLE_REDIS intact and suspend dispatch if queues are unavailable.

Shared file or boundary | Reason and exposure | Compatibility and test | Undo
---|---|---|---
backend/prisma/schema.prisma | Persist workflows alongside CRM | Add tables only, compare schema and lifecycle tests | Retain inactive data
backend/src/index.ts | Mount API and optionally start producer near cron | Late guarded initialization, compare health, route order and cron registrations | Remove mount and startup hook
frontend/src/App.tsx | Protected deep links affect redirects | Lazy guarded sibling, check login and all role landings | Remove sibling
frontend/src/layouts/AppShell.tsx, DashboardLayout.tsx, DealerLayout.tsx as applicable | Discoverability affects menus | Append only for authorized tenants, compare off snapshots | Remove entry
shared package exports if necessary | DTO consistency risks downstream builds | New named exports only, compile both clients | Remove consumers then exports
backend/.env.example and frontend/.env.example if needed | Document switches without changing startup | Server authoritative, no secrets in Vite, boot without keys | Remove examples
Notification service boundary | Optional approval notices may flood inbox | Adapter, existing payload, deduplicate and verify rooms | Disconnect adapter
