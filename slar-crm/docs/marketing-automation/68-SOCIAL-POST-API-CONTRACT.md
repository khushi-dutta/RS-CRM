# Social post API contract

Base path /api/marketing. Every address except the webhook needs a session, a marketing permission and scopeId in the query. Unknown fields are refused. Lists have 20 items a page.

| Method and path | Body | Result |
|---|---|---|
| GET /social/configuration | | Switches, presence of settings, API version. Never values |
| GET /social/accounts | | Accounts with state, synthetic flag, permissions and end date |
| POST /social/accounts/connect | {} | provider, authorizationUrl, expiresAt |
| POST /social/accounts/callback | state and code, or state and error | attemptId and the accounts that were found |
| POST /social/accounts | attemptId, accounts of platform and providerAccountId | Connected accounts |
| POST /social/accounts/:id/disconnect | reason | Account |
| GET /social/media | | Pictures with size and problems for each platform |
| POST /social/media | Multipart: image, altText | Picture |
| GET /social/media/:id/image | | The picture bytes |
| GET /social/posts | Query: search, stage, platform, page | Posts |
| POST /social/posts | Post fields | Post |
| GET /social/posts/metrics | | Drafts, pending, approved, simulated and live figures separately |
| GET /social/posts/:id | | Post |
| PATCH /social/posts/:id | revision, updatedAt, post | Post |
| POST /social/posts/:id/duplicate | name | New draft |
| GET /social/posts/:id/preview | | Exact text, sampled variables, warnings, problems |
| POST /social/posts/:id/submit | revision, updatedAt | Post, pending |
| POST /social/posts/:id/cancel | revision, updatedAt, reason | Post, cancelled |
| POST /social/posts/:id/dry-run | revision, updatedAt, simulate | simulated: true, provider: MOCK, post |
| GET, POST /webhooks/meta | Signed notice | See [67](67-SOCIAL-ACCOUNT-AUTHORIZATION-AND-SECURITY.md) |

**Post fields:** name, description, platform, accountId, language, caption, hashtags, callToAction, eventId, promotionId, mediaId. The template text is filled in by the page, so there is no template field.

**Live mode:** no address, field or header selects it. The simulate field only selects which answer the mock provider gives.

## Errors

| Status and code | Meaning |
|---|---|
| 400 INVALID_REQUEST | "field: REASON" when one field is wrong |
| 400 CONNECTION_INVALID | Sign-in attempt unknown, used, expired or of someone else |
| 401, 403, 404 | No session, no access to the scope, or record of another owner |
| 409 STALE_REVISION, INVALID_TRANSITION, APPROVAL_REQUIRED | The record changed or is in another stage |
| 409 ACCOUNT_IN_USE, ACCOUNT_UNAVAILABLE | Connected elsewhere, or not usable |
| 413 PAYLOAD_TOO_LARGE | Picture above 8 MB |
| 503 SOCIAL_DISABLED, NOT_CONFIGURED, LIVE_DISABLED, STORAGE_UNAVAILABLE | Switched off or not available |

With marketing disabled every address returns 503.
