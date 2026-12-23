# Phase 9 social media architecture

Phase 9 adds connected accounts, Facebook and Instagram posts, pictures, approvals and simulated publishing. Live connections and live posts stay closed. Nothing in this phase schedules or queues work.

## Parts

| Part | File in backend/src/marketing |
|---|---|
| Settings and live blockers | config/social.ts |
| Credential encryption | services/social-vault.ts |
| Sign-in, connected accounts, key rotation | services/social-accounts.ts |
| Picture checks | services/social-image.ts |
| Stored pictures | services/social-media.ts |
| Posts, preview, submission, figures | services/social-posts.ts |
| Provider interface, Meta adapter, mock | services/social-provider.ts |
| Publishing steps and reconciliation | services/social-publishing.ts |
| Signed provider notices | services/social-webhook.ts |
| Routes | routes/social.ts |

Events, discounts, templates, rendering, approvals and audit from earlier phases are reused.

## Post and content

A post is one MarketingCampaign with one MarketingContent on the channel FACEBOOK or INSTAGRAM. The content holds caption, hashtags, call to action, language, picture and destination account. English and Hindi versions are separate posts.

A template is copied into the composer. Later template changes do not affect the post. Only a verified event and an approved, unexpired offer pass submission, and discount text comes from the approved offer.

| Stage shown | Stored state |
|---|---|
| Draft | No approval request yet |
| Pending approval | Submitted, not both parts approved |
| Approved | Campaign and content both approved |
| Rejected | Either part rejected |
| Cancelled | Campaign cancelled with a reason |

## Approval of the exact post

- Submission replaces every variable with its value and stores the result. A missing value stops submission.
- The reviewer sees the exact words, picture and destination in Approvals.
- Submitted revisions are immutable by the database trigger from Phase 2. The destination account is part of the content, so the same trigger protects it.
- A stored picture never changes. Its storage name is a checksum of its bytes and description.
- Changing words, picture or account starts from a copy, which needs its own two approvals.
- Nobody can approve their own submission.

## Database change

Migration 20261224000000_add_marketing_social_connections was approved for this phase. It adds:

1. MarketingSocialCredential for encrypted access tokens.
2. MarketingOAuthAttempt for sign-in attempts.
3. MarketingContent.socialAccountId, nullable.
4. MarketingSocialAccount.isSynthetic and accountType.
5. MarketingDelivery.containerId, containerExpiresAt and publishStartedAt, nullable.
6. A unique index that allows one connected owner for each platform and account, foreign keys that include the scope, integrity checks, and a trigger that refuses a live delivery to a synthetic account.

No earlier column, table, row or migration was changed. Checks are in [72](72-PHASE-9-REGRESSION-REPORT.md).

**Rollback:** set MARKETING_SOCIAL_ENABLED=false, or deploy the previous code and keep the new tables and columns. The Phase 8 database client was run against the upgraded database and could read and write its records. Nothing has to be deleted.

## Page

Marketing, Social Posts: figures, list with search and filters, composer with picture upload, preview, approval status, simulation and results, connected accounts, and a read-only setup status that is also in Marketing Settings. Publish and schedule are disabled controls that say they are not available.

The preview is approximate. It shows text as text only and loads the picture through the API.
