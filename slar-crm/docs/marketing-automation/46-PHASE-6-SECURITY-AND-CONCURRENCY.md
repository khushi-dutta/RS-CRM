# Security and concurrency

Phase 6 reuses the authenticated active identity, enabled flag, explicit single-scope owner and serializable transaction from [20](20-MARKETING-AUTHORIZATION-AND-SCOPE.md). All scoped reads and related records use the owner predicate. Strict schemas reject mass assignment, duplicate query keys, actor and lifecycle injection. The frontend checks returned row scopes and keys queries by actor and owner.

Event locks precede promotion locks for new associations. Approval writers lock the exact target before checking revision and state. Content writers lock campaign then content, following the Phase 3 approval guard. The decision update is conditional on PENDING and must affect one row. Serialization conflicts map to 409. Submitted targets and their immutable payloads remain protected by the existing PostgreSQL trigger and composite revision foreign keys. A second submission, self-review, stale version or expired approval is rejected. Independent reviewer decisions also check the submitter's active same-scope role.

Audits in the same transaction use DISCOUNT_CREATED, DISCOUNT_EDITED, DISCOUNT_SUBMITTED, DISCOUNT_APPROVED, DISCOUNT_REJECTED, DISCOUNT_ARCHIVED, DISCOUNT_EVENT_CHANGED, DISCOUNT_REVISION_CHANGED, APPROVAL_SUBMITTED, APPROVAL_APPROVED and APPROVAL_REJECTED. Record owner metadata only. The audit list preserves the Phase 3 and 5 default behavior; combined history opts into includeDiscounts=true. Comments remain in the scoped approval record. No request bodies or secrets enter the audit projection.

The test environment reuses the outbound guard, loopback and local rejecting storage mock, disables Redis and provider flags, and keeps dry-run enabled.
