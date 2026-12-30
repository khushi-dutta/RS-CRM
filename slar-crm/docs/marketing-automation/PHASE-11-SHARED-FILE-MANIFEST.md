# Phase 11 shared-file manifest

Phase 11 starts at the Phase 10I checkpoint 3f53e65f31e579dd185c289c044f7fb8864eca1a on feature/marketing-phase11-integrated. The separate Phase 11 workspace was left intact. Its five Studio backend files were reviewed and reused in the integrated branch.

| Shared path under slar-crm | Integration and verification |
| --- | --- |
| backend/src/marketing/routes/index.ts | Mounts one Studio and reporting router after existing authentication and scope handling. Public unsubscribe and provider webhook ordering is preserved. |
| backend/src/marketing/services/audit.ts | Dispatches in-app approval and schedule notifications in the same transaction as the existing audit action. Scope and authorized recipient checks are in the dedicated notification module. |
| backend/.env.example | Adds MARKETING_AI_MOCK=false. No provider credential or actual environment file changes. |
| frontend/src/marketing/Marketing.tsx and navigation.tsx | Connects the Studio and Analytics pages to existing protected Marketing navigation. |
| frontend/src/marketing/Emails.tsx and SocialPosts.tsx | Validates the Studio draft ID before opening it in the existing composer. Existing editing, submission, and send or publish guards remain in their original services. |
| frontend/src/i18n/locales/en.json and hi.json | Adds the same Studio and reporting keys for English and Hindi. |
| docs/marketing-automation/phase6b-browser/lib.cjs | Extends the retained headless test guard to accept only the new isolated Phase 11 dashboard database in addition to prior supported databases. |
| docs/marketing-automation/00-MASTER-IMPLEMENTATION-PLAN.md | Records the isolated Phase 11 verification gate. Phase 9 and Phase 10 reports are preserved. |

## Phase 11 modules

- backend/src/marketing/routes/studio.ts and services/studio*.ts supply draft editing through the existing campaign and template services, mock AI, safe previews, scoped aggregates, CSV and notifications.
- frontend/src/marketing/ContentStudio.tsx, MarketingAnalytics.tsx and studio-api.ts supply the user interface and validated response shapes.
- backend/src/marketing/__tests__/studio.test.ts and studio-reporting.test.ts cover the additional automated behavior. The browser scripts in docs/marketing-automation/phase11-browser use synthetic data.
- No migration, dependency or lockfile changes were needed. The fourteen historical migrations are unchanged.

When integrating, keep the Phase 10I namespace validation and the shared audit hooks. Review the two locale additions by key. Provider execution and legacy workers remain disabled.
