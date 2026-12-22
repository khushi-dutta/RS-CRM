# Marketing HTTP contract

Prefix all paths with /api/marketing. Supply the existing CRM Bearer access token. No endpoint accepts writable body fields. Omit the body or send an empty JSON object. Unknown fields, duplicate query keys and privileged identity overrides fail validation. Successful responses use the success/data envelope. Authenticated responses set Cache-Control to no-store.

| Method and path | Success | Data |
|---|---|---|
| GET /capabilities | 200 for authenticated users | Flags, authorization and operation names |
| GET /me | 200 | userId, eligible scopeId and permissions even before provisioning |
| GET /scopes | 200 | Empty array or one existing scope with id |
| POST /scopes | 201 | Created scope with server-derived id |
| GET /audit-logs | 200 | page, limit and items for a provisioned scope |

Only capabilities remains available when disabled. Example GET /api/marketing/capabilities with defaults

~~~json
{"success":true,"data":{"enabled":false,"dryRun":true,"authorized":false,"requested":{"email":false,"social":false,"ai":false},"available":{"email":false,"social":false,"ai":false},"operations":[]}}
~~~

An enabled authorized caller sees operations me, scopes, provisionScope and auditLogs. Example POST /api/marketing/scopes with {} as company admin

~~~json
{"success":true,"data":{"id":"company"}}
~~~

GET /api/marketing/audit-logs?scopeId=company&page=2&limit=20&action=SCOPE_PROVISIONED

~~~json
{"success":true,"data":{"page":2,"limit":20,"items":[]}}
~~~

scopeId is required. Optional page 1–10000 defaults to 1, limit 1–100 defaults to 20. Optional inclusive from and to require ISO timestamps with offsets in chronological order. Only SCOPE_PROVISIONED is supported. See 23 for item fields.

| HTTP | Codes including internal guard errors |
|---|---|
| 400 | INVALID_REQUEST |
| 401 | Existing authentication failure |
| 403 | PERMISSION_DENIED, SCOPE_DENIED, CONSENT_REQUIRED, SUPPRESSED |
| 404 | NOT_FOUND |
| 409 | DUPLICATE, INVALID_TRANSITION, APPROVAL_REQUIRED, STALE_REVISION, PROMOTION_EXPIRED, DATABASE_CONFLICT |
| 500 | INTERNAL_ERROR |
| 503 | MARKETING_DISABLED |

Malformed JSON is mapped locally. Prisma unique, missing, relation and serialization errors map to safe codes. Unknown failures use a generic message. No provider, audience, campaign or approval endpoints exist.
