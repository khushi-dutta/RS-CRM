# Event API

Prefix /api/marketing. Existing Bearer authentication and success/data envelope apply. Every operation requires scopeId in the query. Only the server assigns ownership, actor, status, year, verification timestamps and IDs.

| Method and suffix | Contract |
|---|---|
| GET /events or /calendar | Required inclusive from and to, up to 366 days. Paged occurrence list |
| GET /events/upcoming | Today through 365 days ahead including ongoing events. No date overrides, archive filter or descending order |
| GET /events/:id | Persisted series by UUID, including archived rows |
| POST /events | Create, HTTP 201 |
| PATCH /events/:id | One or more editable fields and updatedAt |
| POST /events/:id/archive | Only updatedAt |
| POST /events/:id/restore | Only updatedAt, returns draft |

All other successes are HTTP 200. Example POST /api/marketing/events?scopeId=company

~~~json
{"name":"Solar open house","category":"PROMOTION","eventDate":"2028-04-10","endDate":"2028-04-12","region":"North","timezone":"Asia/Kolkata","fixedAnnual":false,"verify":false}
~~~

Required name (1–120), category and eventDate. Optional nullable description (1000), region (80), startDate, endDate and dateSource (240). Single-line trimmed text. Optional timezone defaults to Asia/Kolkata. fixedAnnual and verify default false. Verification requires a source. On PATCH omission of verify returns the row to draft. Use the exact updatedAt returned on the last read. Calendar details and mutation responses return the schema fields, date-only strings and ISO timestamps. The write-only verify instruction becomes status, verifiedAt and verifiedBy.

GET /api/marketing/calendar?scopeId=company&from=2028-04-01&to=2028-04-30&category=PROMOTION&page=1&limit=20

List data includes page, limit, total, today and items. Each item includes its series fields plus projected on, start and end. Filters are literal case-insensitive name search and region (80 each), category, status and sort asc or desc by projected start with stable tie breakers. Defaults page 1, limit 30, ascending. Maximum page 10000, limit 100. Over 2000 candidate series fails closed with 400. Narrow the filters. Pagination follows projection.

Errors include 400 INVALID_REQUEST, 401 for missing authentication, 403 PERMISSION_DENIED or SCOPE_DENIED, 404 NOT_FOUND, 409 STALE_REVISION, DATABASE_CONFLICT or INVALID_TRANSITION and 503 MARKETING_DISABLED. Refresh before retrying a conflict.

GET /audit-logs remains scope-only by default. Add includeEvents=true for combined entries or specify an event action. The existing capabilities operation list stays unchanged. Event reads and writes use the existing view and manage grants.
