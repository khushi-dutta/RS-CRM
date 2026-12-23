# Security and ownership

Every event handler runs after CRM authentication. The existing authorized transaction checks the master flag, current actor, role, dealer status, explicit dealer policy and single permitted owner. MARKETING_VIEW permits reads. MARKETING_MANAGE permits writes. MARKETING_VIEW_AUDIT permits audit access. An authorized company admin has company only. Dealer admins can only use their allowlisted dealer. An owner mismatch returns 403. A foreign record ID in an authorized scope returns 404.

Strict Zod objects reject unknown keys, duplicate query fields, creator and lifecycle injection. The service scopes every Prisma operation and relation count. Edits, archival and restoration lock the parent row inside the serializable transaction. updatedAt is checked and advances by at least one millisecond. Raw PostgreSQL serialization conflicts on the lock return 409. Linked marketing promotions and campaigns block mutation. No destructive endpoint exists.

Audit writes share the transaction. Actions include EVENT_CREATED, EVENT_UPDATED, EVENT_ARCHIVED, EVENT_RESTORED, EVENT_VERIFICATION_CHANGED and EVENT_RECURRENCE_CHANGED. Metadata projection retains only ownership. Record IDs, actor and timestamp are separate fields. No request bodies, descriptions, sources or customer details enter metadata.

UI queries include authenticated user ID, scope ID, filters and target. Abort signals, immediate inactive cache collection, owner checks and session clearing protect against stale responses. A successful mutation invalidates only that user's event and audit queries. The backend remains authoritative on every request.
