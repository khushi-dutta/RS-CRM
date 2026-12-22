# Marketing relationships

Every business entity belongs to one MarketingScope. The diagram shows the main foreign keys. Creator, submitter and connector references point to User. Lines for optional approval targets form an exclusive choice. The complete field reference is in 13.

```mermaid
erDiagram
  Dealer o|--o| MarketingScope : identifies
  MarketingScope ||--o{ MarketingEvent : owns
  MarketingScope ||--o{ MarketingPromotion : owns
  MarketingScope ||--o{ MarketingCampaign : owns
  MarketingScope ||--o{ MarketingTemplate : owns
  MarketingScope ||--o{ MarketingAudience : owns
  MarketingScope ||--o{ MarketingContent : owns
  MarketingScope ||--o{ MarketingMedia : owns
  MarketingScope ||--o{ MarketingConsent : owns
  MarketingScope ||--o{ MarketingRecipient : owns
  MarketingScope ||--o{ MarketingSocialAccount : owns
  MarketingScope ||--o{ MarketingDelivery : owns
  MarketingScope ||--o{ MarketingApproval : owns
  MarketingScope ||--o{ MarketingAuditLog : owns
  MarketingEvent o|--o{ MarketingPromotion : inspires
  MarketingEvent o|--o{ MarketingCampaign : motivates
  MarketingPromotion o|--o{ MarketingCampaign : offers
  MarketingAudience o|--o{ MarketingCampaign : selects
  MarketingCampaign ||--o{ MarketingContent : versions
  MarketingMedia o|--o{ MarketingContent : illustrates
  MarketingCampaign ||--o{ MarketingRecipient : snapshots
  MarketingConsent o|--o{ MarketingRecipient : references
  RawLead o|--o{ MarketingRecipient : source
  Lead o|--o{ MarketingRecipient : source
  Customer o|--o{ MarketingRecipient : source
  MarketingCampaign ||--o{ MarketingDelivery : tracks
  MarketingContent ||--o{ MarketingDelivery : supplies
  MarketingRecipient o|--o{ MarketingDelivery : receives
  MarketingSocialAccount o|--o{ MarketingDelivery : publishes
  MarketingCampaign o|--o{ MarketingApproval : submitted
  MarketingContent o|--o{ MarketingApproval : submitted
  MarketingPromotion o|--o{ MarketingApproval : submitted
  User o|--o{ MarketingAuditLog : acts
```

## Boundaries for Phase 3

Composite keys prevent cross-scope joins among marketing objects. They do not filter reads, authorize actors or prevent an authorized database writer from changing scope. Resolve company versus dealer explicitly from authenticated grants and check every actor, reviewer, nested reference, export and aggregate. Never trust a client-supplied scope. No row-level security is implied.

CRM source references use SET NULL on deletion. Recheck access after reassignment because legacy tables have no new triggers. Consent remains separate. Marketing foreign keys generally restrict deletion, including referenced dealers and creators. Prefer archival. Optional audit actor and reviewer links use SET NULL, but the decision check prevents clearing the reviewer of a final decision. Plan account retention accordingly.

Enforce draft-only creation at the service boundary. Defaults do not prevent explicit overrides. Lock the target during submission and edits, require current independent approval for each revision and verify dependent audience, event, media and promotion versions. Reject changes or deletion of historical approvals and audit rows through service policy and database privileges. Lifecycle transitions, consent refresh, role separation, suppression, retention, payload redaction, template sanitization, currency validation and credential handling require service checks. Never put secrets in metadata, URLs or provider errors. No delivery worker or privilege grant is part of this migration.
