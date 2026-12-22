# Authorization and ownership

Every request uses CRM authentication. The enabled policy checks current active user, role and dealer assignment against the authenticated identity. Changes invalidate stale authority. Authorization takes shared locks on actor and applicable active dealer rows.

| Identity | Scope | Grants when enabled |
|---|---|---|
| ADMIN without dealer | company | MARKETING_VIEW, MARKETING_MANAGE, MARKETING_VIEW_AUDIT |
| DEALER_ADMIN with active allowlisted dealer | dealer:<dealer UUID> | Same three, own scope only |
| Other admins or inactive identities | None | None |
| CALLING_STAFF, SALESPERSON, PROJECT_HEAD, DOCUMENTATION, WAREHOUSE, INSTALLATION, ACCOUNTANT, DEALER_STAFF | None | None |

MANAGE only provisions the derived scope. No grants for approval, audience, settings, account management, scheduling or publishing. Capability inspection grants no data access. Future granular administration needs a separately approved policy and UI with independent creator, reviewer and publisher grants.

Scope lists constrain both ID and dealer. Requested scope syntax is checked before matching the authorized key. A mismatch fails without looking up the foreign record. An absent permitted scope returns 404 for audit reads. No client chooses ownership. Future by-ID reads, relations, counts, searches, writes and deletes must include the same owner predicate and recheck affected rows.
