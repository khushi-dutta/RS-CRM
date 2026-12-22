# Audit security

The only state change is explicit scope creation. services/audit.ts writes SCOPE_PROVISIONED for MarketingScope using actorId from the trusted context and the derived scopeId as entityId. PostgreSQL supplies creation time. The serializable transaction commits both rows together or rolls both back. Concurrent duplicates yield a conflict. Re-read state before retrying.

Only ownership equal to COMPANY or DEALER survives metadata projection. Invalid input produces an empty object. Extra keys are discarded on write and again on read. Never pass raw bodies, headers, credentials, personal identifiers or financial details into audit storage.

MARKETING_VIEW_AUDIT plus verified ownership is required. Queries constrain scope, entity type, entity ID and action before filtering by time and paginating by descending createdAt then id. Returned fields are id, actorId, action, entityType, entityId, createdAt and changes. No public insert, edit or delete route exists. This does not prevent privileged database administration.

Add a typed action, minimal metadata allowlist, scoped read projection and rollback tests alongside each future operation. No synthetic history is generated for unimplemented workflows.
