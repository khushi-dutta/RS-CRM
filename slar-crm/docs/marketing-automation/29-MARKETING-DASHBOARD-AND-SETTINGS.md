# Dashboard, settings and activity

The shared header supplies breadcrumbs, title, scope, enablement and dry-run status. Overview has six KpiCards for total and scheduled campaigns, active promotions, pending approvals, sent email and published posts. A dash and unavailable label mean the backend has no metric. No dates, totals or performance results are inferred. Upcoming events points to Phase 5.

Capabilities distinguish server requests from implemented availability. Settings shows the scope, permissions, read-only switches and future SendGrid, Meta and AI support. Only confirmed provisioning changes state. Users can cancel, see progress, and see an error or confirmed result. No credentials are collected or rendered.

Recent activity requests three records. Audit History uses the CRM DataTable, including its phone layout. The scope comes from the current verified selection. Optional filters are action SCOPE_PROVISIONED and inclusive from/to timestamps converted from local input to UTC. The server returns page, limit and items without a total. Page 1 starts with ten rows. Limits are 1, 10, 25 and 50. Next requires a full page and stops at page 10000. An exact multiple can lead to an empty final page, with Previous available.

Rows display local time, actor ID, translated action, scope entity and identifier, and ownership when present. Only COMPANY or DEALER is accepted as metadata. Values render as text. No raw metadata viewer, edit, delete, publish or scheduling control is included.
