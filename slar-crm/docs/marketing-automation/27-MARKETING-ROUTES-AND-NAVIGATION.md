# Protected routes and navigation

The two bases are /admin/marketing and /dealer/marketing, each nested under the existing protected layout. The same page registry drives the sidebar and page content. Direct denied access uses the parent role redirect or an inline denied state. Unrecognized subpaths reveal no protected page.

| Suffix | Page | Availability |
|---|---|---|
| Base | Marketing Overview | Authorized view |
| /settings | Marketing Settings | Authorized view and conditional provisioning |
| /audit-logs | Audit History | Audit permission and operation required |
| /calendar | Festival Calendar | Phase 5 |
| /promotions | Promotional Events | Phase 5 |
| /discounts | Discount Management | Phase 6 |
| /approvals | Campaign approvals | Phase 6 onward |
| /audiences | Audience Management | Phase 7 |
| /templates | Template Library | Phase 7 |
| /emails | Email Automation | Phase 8 |
| /social-posts | Social Posts | Phase 9 |
| /campaigns | Campaign scheduling | Phase 10 |
| /content-studio | Content Studio | Phase 11 |
| /analytics | Analytics | Phase 11 |

All eleven future pages use one unavailable component with planned phase, description and return link. The existing sidebar, quick search, active styling, collapse and mobile drawer consume the appended group. Distinct names separate these entries from CRM Overview, Settings, Campaigns and Templates. Existing group order and routes remain intact. Missing access produces no new group.
