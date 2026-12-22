# Marketing UI access and scope rules

| Identity | Server policy | UI |
|---|---|---|
| ADMIN with no dealer | company only | Company workspace if authorized |
| DEALER_ADMIN | Active allowlisted dealer only | Own dealer workspace if authorized |
| All other roles | Denied | No group or management view |

Both enabled and authorized must be true. The me and scopes operations, matching userId, exact expected scopeId and MARKETING_VIEW are required. MARKETING_MANAGE plus provisionScope controls creation. MARKETING_VIEW_AUDIT plus auditLogs controls history and recent activity. Published, scheduled and approval operations have no controls. Malformed or unexpected capability values fail closed.

The selector is built from GET /marketing/scopes under the existing /api base. With no row it offers an authorized user a path to Settings. A single option is selected and locked. Selection is held in memory and rechecked against current options. The generic selector handles changes by dropping history queries and remounting scoped content. Phase 3 permits only one distinct owner for each identity. Extra or duplicate scope IDs are rejected. Multi-owner operation requires an expanded backend grant contract and new tests before use.

POST /marketing/scopes sends only {} after confirmation. It checks the resulting ID and invalidates the signed-in user's marketing queries. No automatic creation occurs.

Keys include marketing and user ID, then role and dealer for access or owner and filters for history. No previous-page data is retained. The existing main.tsx subscription clears the query cache on identity change. History additionally rejects rows for another owner, and access errors trigger revalidation. A server revocation can precede the next client refresh. The backend checks each operation independently.
