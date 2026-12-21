# Database change gate

Direct Campaign reuse saves joins but would overload startedAt, existing status validation, contact ownership and delivery counters. Editing CampaignTemplate in place could change approved content. Prefer independent MarketingCampaign and MarketingTemplateVersion with optional scoped source IDs for explicit imports. Snapshot approved content and keep legacy rows read-only. No bidirectional status synchronization.

Propose MarketingEvent, OfferVersion, Approval, ConsentEvent, Suppression, AudienceSnapshot, Delivery, Outbox, ProviderReceipt and MarketingAudit records with explicit tenant identity including a distinct company scope. Use tenant-aware references and unique keys for campaign version, recipient, channel and occurrence. Index due time and state. Store UTC plus source timezone. Avoid cascades into CRM. Keep personal payloads out of audit records.

1. Verify backup restore and migration history against an isolated synthetic database. Capture counts, key sets, foreign keys, defaults, enums, indexes and representative financial and solar outputs.
2. Generate SQL for review only in Phase 2. Reject drops, renames, rewrites, legacy enum edits, changed constraints and required legacy fields. Preserve all ten existing migration directories. Review lock duration and test concurrent reads.
3. Apply only to disposable copies with explicit approval. Compare snapshots, run old and new clients with flags off, test tenant uniqueness, replay and lifecycle. Stop on any discrepancy.
4. Roll back application first. Retain new records and consent history. Correct forward after review. No reset or automatic reverse migration.
