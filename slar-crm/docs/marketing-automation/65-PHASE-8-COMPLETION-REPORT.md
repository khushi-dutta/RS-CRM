# Phase 8 completion report

## Status: PASS WITH BASELINED ISSUES

Started from ab79b25bc64d9f6dd546643254a4317d5b029ede on feature/marketing-automation. The commit message is feat(marketing): implement secure email automation foundation. Git records its SHA.

Automatic live sending is not production-ready and stays closed. The status covers the foundation in this phase only.

## Delivered

- Email campaigns with composer, audience, template, verified event and approved offer, see [58](58-PHASE-8-EMAIL-ARCHITECTURE.md) and [59](59-MARKETING-EMAIL-API-CONTRACT.md).
- Recipient snapshots that cannot grow after submission, and two independent approvals for each campaign.
- A provider interface with a mock and an isolated SendGrid adapter, dry runs, and a full recheck before every attempt, see [60](60-EMAIL-DELIVERY-AND-IDEMPOTENCY.md).
- Public opt-out links and suppression by provider account, see [61](61-UNSUBSCRIBE-AND-SUPPRESSION.md).
- Signed SendGrid event processing, see [62](62-SENDGRID-CONFIGURATION-AND-WEBHOOKS.md).
- The Email Automation page, a public opt-out page and a read-only setup status, in English and Hindi.

Evidence is in [63](63-PHASE-8-FRONTEND-VERIFICATION.md) and [64](64-PHASE-8-REGRESSION-REPORT.md).

## Database

Migration 20261223000000_add_marketing_provider_events adds MarketingProviderEvent, MarketingProviderSuppression and one unique index on MarketingDelivery. It was approved for this phase and applied only to the two isolated Phase 8 test databases. The 11 earlier migrations are unchanged.

## Changed application files

- backend/src/marketing: new config/email.ts, routes/emails.ts and services emails.ts, email-provider.ts, provider-events.ts, serializable.ts and unsubscribe.ts. Changed routes/index.ts, services audiences.ts, audit.ts, consent-records.ts, consent.ts and templates.ts, utils/errors.ts and validation/common.ts.
- backend/prisma: schema.prisma and the new migration. backend/.env.example: new empty settings.
- frontend/src/marketing: new Emails.tsx, email-api.ts, preview-frame.ts (moved out of Templates.tsx) and Unsubscribe.tsx. Changed Audiences.tsx, Marketing.tsx, Templates.tsx, api.ts, library-api.ts and navigation.tsx.
- frontend/src/App.tsx: one public route. en.json and hi.json: new marketing keys only.

Dependencies, lockfiles, permissions, rate limits, authentication, the existing webhook and all non-marketing business code are unchanged.

## Limitations

- No live delivery, queue or schedule. No role has MARKETING_PUBLISH.
- At most one attempt for each delivery record, not exactly-once delivery. Interrupted live attempts need manual review.
- One request simulates up to 25 people. There is one dry run for each recipient and content revision, and one language for each campaign.
- A provider suppression cannot be released in the application. Without a configured provider account no provider suppression is evaluated, and live delivery is then impossible.
- Events of other mail on the same SendGrid account are ignored. A group unsubscribe counts as an unsubscribe from all marketing mail.
- The texts that SendGrid uses for dropped messages were not confirmed by the documentation that was read. An unknown text fails the message without blocking the address.
- Public routes share the limit of 100 requests a minute for each address. A one-click token appears in the request path, so access logs must not keep it.
- The existing SendGrid webhook outside marketing checks an HMAC, not SendGrid's ECDSA signature. Genuine signed events would fail there. It was not changed.
- The event selector shows only the later date of an annual event that occurs twice in the upcoming list. This must be corrected before Phase 10 builds schedules from events.
- Audiences still cannot be archived; that needs a separate approved migration.
- The 143 baseline lint diagnostics remain. OneDrive still hides test files from Jest. Redis was disabled throughout.

## Needed by later phases

- **Phase 9, social publishing:** the approval guard, content records, provider outcome types and signed-event ledger can be reused. Meta needs its own approved provider name, credentials storage and webhook check. Social content must stay free of customer names.
- **Phase 10, scheduling:** a durable queue, a stop control, the annual-event correction, a decision on MARKETING_PUBLISH and the conditions in [60](60-EMAIL-DELIVERY-AND-IDEMPOTENCY.md).

Production prerequisites are listed in [62](62-SENDGRID-CONFIGURATION-AND-WEBHOOKS.md). The non-destructive rollback is in [61](61-UNSUBSCRIBE-AND-SUPPRESSION.md).

## Environment

Temporary API and Vite processes were stopped and synthetic passwords retired. PostgreSQL and all isolated databases were kept. Phase 9 has not started.
