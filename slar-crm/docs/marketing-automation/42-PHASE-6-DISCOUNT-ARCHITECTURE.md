# Discount and approval architecture

Phase 6 extends Phase 5 at ae3c77d8ebce9bcb6307079d68a7b9d1fb035930. The isolated marketing router uses the existing MarketingPromotion, MarketingApproval, MarketingScope and MarketingEvent records. Campaign and content approvals use the existing MarketingCampaign and MarketingContent revision references. All migrations and application financial services remain as in Phase 5.

The calculator is pure. The discount service handles validation, scoped listing, lifecycle transitions, event associations, preview and counts. The approvals service handles submission, exact-revision review, queue and history. The existing authorized serializable transaction encloses these operations and their audit records. The frontend adds Discounts, Approvals and scoped Overview counts with links. Event details link to related discounts.

Submitted promotion payloads are frozen by the original database trigger. A material change creates a separate promotion UUID with incremented revision, archives the preceding offer in the same transaction, and preserves the earlier approval and code. A new code or null is required. Campaign and content authoring and replacement workflows belong to later phases.

New code files under backend/src/marketing are routes/discounts.ts, services/discount-calculator.ts, services/discounts.ts, services/approvals.ts and __tests__/discounts.test.ts. Frontend adds marketing/Discounts.tsx, Approvals.tsx and discounts-api.ts. Shared marketing router, permission service, audit service, error mapping, validation, API wrapper, History, Marketing, navigation, EventDrawer and both locale files have additive changes.
