# Marketing Automation • implementation gates

Only phase 1 is authorized. Each later phase requires the preceding gate and explicit scope approval. Paths below are relative to slar-crm. B and F mean backend/src and frontend/src. New file names are proposals under the marketing directories in 05. All releases require the disabled regression matrix, tenant denial tests and the rollback sequence in 08.

Phase and objective | Existing touchpoints | New files | Dependencies | Required behavior and security | Acceptance and regression check | Rollback
---|---|---|---|---|---|---
1 Audit and isolate | Read only | Documents 00–09 | Verified main | Record evidence without live data | Verify docs-only diff and classify checks | Return to main
2 Database foundation | backend/prisma/schema.prisma | migration.sql, schema tests | Disposable PostgreSQL | Add scoped tables and unique delivery keys | Compare legacy rows, constraints and queries on restored copy | Keep unused tables
3 Backend and security | B/index.ts, backend/.env.example | marketing.routes.ts, policy.ts | Generated client | Default off, authorize each object | Off returns unavailable, foreign IDs denied, existing auth unchanged | Unmount router
4 Dashboard and navigation | F/App.tsx, layouts/AppShell.tsx | Dashboard.tsx, useSummary.ts | Authorized summary API | Lazy page with scoped counts | Check role menus, deep links and existing home redirects | Hide and unregister page
5 Festival calendar and events | Marketing router, Dashboard.tsx | Calendar.tsx, events.service.ts | Tenant timezone | Edit dated events with ownership checks | Test rollover and ensure Holiday unchanged | Disable calendar writes
6 Discount and approval management | Marketing router, Calendar.tsx | approvals.service.ts, Offers.tsx | Event versions | Separate proposer and reviewer, expire offers | Reject stale approvals and compare proposal totals | Freeze offers
7 Audiences and templates | Marketing router, policy.ts | audience.service.ts, consent.service.ts, Templates.tsx | Versioned approvals | Track channel consent, suppression and escaped previews | Withdraw consent, reject unsafe fields, compare old templates | Stop segmentation, retain suppression
8 Automatic email | backend/.env.example, marketing router | email.worker.ts, email.adapter.ts | Approved snapshots, sandbox | Deduplicate and recheck permission per send | Fake retry sends once, old queues idle | Pause email and revoke key
9 Automatic social posting | backend/.env.example, marketing router | social.worker.ts, meta.adapter.ts | Test pages and scoped grants | Bind Facebook and Instagram destinations to owner | Mock expired tokens and verify WhatsApp unchanged | Pause channel, revoke grants
10 Scheduling | B/index.ts | scheduler.service.ts, outbox.worker.ts | Durable jobs and clock | Claim due jobs once, honor cancellation | Simulate competing workers and check existing cron counts | Stop producer and consumers
11 Studio, analytics and notifications | Marketing router, dashboard, notification interface if needed | Studio.tsx, analytics.service.ts, audit.service.ts | Delivery receipts | Reusable assets, optional AI, settings, scoped metrics and alerts | Deduplicate callbacks, deny foreign assets, compare existing inbox | Disable adapters and views
12 Integration and regression | .github/workflows CI if approved | marketing.integration.test.ts, release checklist | Isolated fixtures, recovery rehearsal | Run all gates off and on with fake providers | Require signed matrix, no unintended writes or sends | Revert release per 08
