# Marketing email API contract

All paths start with /api/marketing. Signed-in routes need the scopeId query parameter, JSON bodies, and the existing marketing access rules. Unknown fields are refused.

## Signed-in routes

| Method and path | Permission | Purpose |
|---|---|---|
| GET /emails | VIEW | List: page, search, stage |
| POST /emails | MANAGE | Create a draft |
| GET /emails/metrics | VIEW | Figures for the scope |
| GET /emails/configuration | VIEW | Presence of settings, never values |
| GET /emails/:id | VIEW | Details with current eligibility and figures |
| PATCH /emails/:id | MANAGE | Edit a draft |
| POST /emails/:id/duplicate | MANAGE | New draft from any campaign |
| GET /emails/:id/recipients | VIEW | Prepared people with masked addresses |
| POST /emails/:id/recipients | MANAGE | Prepare or refresh the snapshot of a draft |
| GET /emails/:id/preview | VIEW | Sample preview, or one person with recipientId |
| POST /emails/:id/submit | MANAGE | Request both approvals |
| POST /emails/:id/cancel | MANAGE | Cancel with a reason |
| POST /emails/:id/test | MANAGE | Simulate a message to the own address |
| POST /emails/:id/dry-run | MANAGE | Simulate up to 25 people per request |

Create body: name, description, audienceId, eventId, promotionId, and either templateId or content (language, subject, body, textBody). Edit body: revision, updatedAt and campaign with the same fields. Recipients, submit, cancel and dry run need revision and updatedAt.

No route or parameter selects live delivery. There is no send, schedule or publish route.

## Public routes

| Method and path | Purpose |
|---|---|
| GET /public/unsubscribe/:token | Redirects to the confirmation page. Changes nothing |
| POST /public/unsubscribe/:token | One-click request of mail programs (RFC 8058) |
| POST /public/unsubscribe | Confirmation page, token in the body |
| POST /webhooks/sendgrid/:account | Signed provider events |

## Error codes added

| Code | Status | Meaning |
|---|---|---|
| EMAIL_DISABLED | 503 | Email simulation is off |
| LIVE_DISABLED | 503 | Live delivery is not available |
| NOT_CONFIGURED | 503 | No opt-out key on the server |
| RECIPIENTS_REQUIRED | 409 | Prepare the recipients again |
| EVENT_UNVERIFIED | 409 | The linked event date is not verified |
| INVALID_TOKEN | 400 | The opt-out link is not valid |
| INVALID_SIGNATURE | 401 | The provider signature is missing or wrong |
| PAYLOAD_TOO_LARGE | 413 | Event request over the size limit |

Existing codes such as APPROVAL_REQUIRED, STALE_REVISION and PROMOTION_EXPIRED keep their meaning. The audit log has eight new EMAIL_ actions, returned only with includeEmail=true so that older clients still parse the response.
