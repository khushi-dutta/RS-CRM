# Audience, consent and template API

Base path /api/marketing. Every request needs scopeId in the query. Bodies are JSON, and unknown fields are refused. Responses use the existing success and error envelopes.

| Method and path | Permission | Purpose |
|---|---|---|
| GET /audiences | VIEW | List. page, search. 20 a page |
| POST /audiences | MANAGE | Create. Returns 201 |
| GET /audiences/:id | VIEW | Details |
| PATCH /audiences/:id | MANAGE | Body: updatedAt, audience |
| POST /audiences/preview | VIEW | Preview unsaved filters. Query: page, outcome |
| GET /audiences/:id/preview | VIEW | Preview a saved audience. Query: page, outcome |
| POST /consents/search | VIEW | Body: page, search, channel, status |
| POST /consents | MANAGE | Record one decision, see report 52 |
| GET /consents/:id | VIEW | State and decision history |
| GET /templates | VIEW | Newest version of each template. page, search, channel, language, category, status (default ACTIVE) |
| POST /templates | MANAGE | Create version 1. Returns 201 |
| GET /templates/:id | VIEW | One version and its version list |
| PATCH /templates/:id | MANAGE | Body: version, updatedAt, template. Adds a version |
| POST /templates/:id/duplicate | MANAGE | Body: name, optional language. Returns 201 |
| POST /templates/:id/archive | MANAGE | Body: version, updatedAt |
| POST /templates/preview | VIEW | Body: template, optional eventId, promotionId, values. Stores nothing |
| GET /library/metrics | VIEW | Audience, active template and granted consent counts |

VIEW and MANAGE are the existing MARKETING_VIEW and MARKETING_MANAGE grants. No permission or role was added.

Consent search is a POST so that email addresses stay out of URLs and access logs. The three consent changes suggested in the request share one endpoint with an operation field, so they share one validation, locking and audit path.

An audience body holds name, description, sources, locations, rawLeadStatuses, leadStatuses and customerStatuses. Preview items hold a masked address, displayName, sources and outcome only.

## Errors

| Status | Cases |
|---|---|
| 400 INVALID_REQUEST | The message is "field: REASON" where a field is known. Submitted values are never repeated |
| 403 | Role, permission or scope refused |
| 404 | Not in this scope |
| 409 | DUPLICATE name, STALE_REVISION, INVALID_TRANSITION, or a concurrent database conflict that is safe to retry |
| 503 | Marketing disabled |

GET /audit-logs returns the new actions when includeLibrary=true or when filtered by one of them. Default results are unchanged.
