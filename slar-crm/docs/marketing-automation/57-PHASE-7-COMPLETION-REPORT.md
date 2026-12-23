# Phase 7 completion report

## Status: PASS WITH BASELINED ISSUES

Started from e27c2ac4a2d2b7b577ded651f28663af24b36280 on feature/marketing-automation. The commit message is feat(marketing): implement audience management consent and templates. Git records its SHA.

## Delivered

- Saved audiences over raw leads, sales leads and customers, with scoped filters and exact counts, see [50](50-PHASE-7-AUDIENCE-ARCHITECTURE.md).
- Evidence-based consent, withdrawal, unsubscribe and suppression, see [52](52-MARKETING-CONSENT-AND-SUPPRESSION.md).
- Versioned email, Facebook and Instagram templates in English and Hindi, see [53](53-MARKETING-TEMPLATE-LIBRARY.md) and [54](54-TEMPLATE-RENDERING-AND-SECURITY.md).
- API routes in [51](51-MARKETING-AUDIENCE-API-CONTRACT.md), audit actions, and three Overview counts.

Evidence is in [55](55-PHASE-7-FRONTEND-VERIFICATION.md) and [56](56-PHASE-7-REGRESSION-REPORT.md).

## Changed application files

- backend/src/marketing: new routes/library.ts and services audiences.ts, consent-records.ts, templates.ts and template-renderer.ts. Changed routes/discounts.ts (exports only), routes/index.ts, services/audit.ts and validation/common.ts.
- frontend/src/marketing: new Audiences.tsx, Templates.tsx, library-api.ts and library-ui.tsx. Changed Marketing.tsx, api.ts and navigation.tsx.
- frontend/src/i18n/locales/en.json and hi.json: new marketing keys only.

Schema, migrations, dependencies, lockfiles, permissions, rate limits, authentication and non-marketing code are unchanged.

## Limitations

- **Audiences cannot be archived.** The table has no column for it, and no archive action is shown. It needs an approved additive migration.
- Consent evidence is an administrator's statement, not independent verification. Its history is stored in the consent row and is not append-only at database level.
- An unsubscribe cannot be reversed in this phase.
- Archived templates cannot be restored, only duplicated. Templates have no media.
- The server refuses HTML outside a small set of tags, because it has no sanitizer package.
- An audience preview stops at 20,000 matching records.
- The event selector on Discounts shows only the later date of an annual event that occurs twice in the upcoming list. This must be corrected before automatic campaign scheduling.
- The 143 baseline lint diagnostics remain, so frontend lint still exits 1. OneDrive still hides test files from Jest. Redis was disabled throughout.

## Before Phase 8

1. Explicit authorization, and a decision on audience archiving.
2. A public unsubscribe path, and suppression from bounces and complaints, before any real email.
3. Consent checked again immediately before each send, and refusal of any message with missing variables, an unverified event or an inactive offer.
4. Approved sender identity, test mode and credentials handled outside the repository.

## Environment and rollback

Temporary API and Vite processes were stopped and synthetic passwords retired. PostgreSQL and all isolated databases were kept. To roll back, disable marketing or revert the Phase 7 commit. Keep consent and suppression rows. No schema change needs reversing. Phase 8 has not started.
