# Phase 2 database design

The scope table gives the thirteen business entities a non-null ownership key. No marketing rows are provisioned by migration. Existing CRM queries, draft campaigns, prices and notification schedules have no marketing dependency. The field dictionary below follows the Prisma definitions. A question mark means optional. String IDs use the existing Prisma UUID default except the canonical scope ID. PostgreSQL date is a civil day and timestamptz(3) stores an instant. Money uses numeric(18,2), capacity numeric(12,3).

## Integrity rules beyond Prisma

- Scope ID must be company with no dealer or dealer: followed by the referenced dealer ID. Each dealer has at most one scope. Every marketing business row requires scopeId.
- Events use a separate date and matching year per occurrence. Optional bounds must contain that date. Verification requires a source or manual verifier and timestamp. Use fixedAnnual only for genuine fixed dates. A movable festival needs independently verified yearly rows. Business zones on events and campaigns must be UTC or slash-qualified names known to PostgreSQL. Services should canonicalize IANA aliases.
- Promotions accept nonnegative finite discounts, percentage at most 100, uppercase three-letter currencies and optional uppercase codes using letters, digits, hyphens and underscores. Codes are unique per scope. Nonnegative optional amounts and capacities, ordered capacities and strictly increasing validity instants are checked. No price calculation is connected.
- Campaigns start as draft by default. Scheduled and cancelled states require their respective timestamps. Positive revisions and template versions are mandatory. Content keys separate language, channel and revision within a campaign. One optional media reference per version. Store reusable variables such as customerName, festivalName, promotion, companyName and offerValidity in the template array. New channels need an additive marketing enum change and review of target checks.
- Recipient snapshots store email and optional display name. The database rejects uppercase, whitespace and malformed single-at identities. Phase 3 must normalize before writes and validate address syntax. At most one typed source is allowed. A write-time guard checks dealer ownership. A linked email consent must match scope and email. Eligibility defaults to pending. ELIGIBLE requires a reference. Only a separate service recheck can establish effective permission.
- Consent defaults to UNKNOWN and is unique per scope, email and channel even for company records. A grant needs a timestamp and no withdrawal. Withdrawal and unsubscribe require an ordered timestamp. Maintain suppression independently of CRM deletion. Record transitions in sanitized audit history.
- Social accounts accept Facebook and Instagram, scoped provider IDs, chronological disconnection and optional vault:// references only. Media requires positive byte size and dimensions when present. Store private object keys only.
- Each delivery has one correctly typed target and matching campaign and content channel. Uniqueness covers scope, mode and execution key and also each content version, target and mode. Retry the same row. Attempts cannot be negative. Retry and completion cannot precede the last attempt. Provider acceptance, delivery, publication and uncertain outcomes are distinct. Dry runs cannot hold provider IDs or report these live outcomes.
- Approval references exactly one campaign, promotion or content revision. Decisions require a reviewer distinct from the submitter and an ordered review timestamp. A database trigger freezes the referenced payload after submission, except lifecycle state, update time and campaign cancellation fields. Create new rows for revisions. A replacement promotion needs a new or empty code while the old one retains its scoped code. Do not copy approval decisions. Audit entity identifiers are historical values independent of archival.


## Enum values

- **MarketingEventCategory** — FESTIVAL, NATIONAL_HOLIDAY, COMPANY, PROMOTION, OTHER
- **MarketingEventStatus** — DRAFT, VERIFIED, ARCHIVED
- **MarketingDiscountType** — FIXED, PERCENTAGE
- **MarketingPromotionStatus** — DRAFT, PENDING_APPROVAL, APPROVED, ACTIVE, EXPIRED, ARCHIVED
- **MarketingCampaignStatus** — DRAFT, PENDING_APPROVAL, APPROVED, SCHEDULED, RUNNING, COMPLETED, PARTIALLY_FAILED, FAILED, CANCELLED
- **MarketingChannel** — EMAIL, FACEBOOK, INSTAGRAM
- **MarketingContentStatus** — DRAFT, PENDING_APPROVAL, APPROVED, REJECTED, ARCHIVED
- **MarketingTemplateStatus** — ACTIVE, ARCHIVED
- **MarketingSource** — RAW_LEAD, LEAD, CUSTOMER
- **MarketingEligibility** — PENDING, ELIGIBLE, EXCLUDED
- **MarketingConsentStatus** — UNKNOWN, GRANTED, WITHDRAWN, UNSUBSCRIBED, SUPPRESSED
- **MarketingConnectionStatus** — DISCONNECTED, CONNECTED, EXPIRED, REVOKED
- **MarketingDeliveryStatus** — PENDING, QUEUED, PROCESSING, PROVIDER_ACCEPTED, DELIVERED, PUBLISHED, FAILED, CANCELLED, UNCERTAIN
- **MarketingExecutionMode** — DRY_RUN, LIVE
- **MarketingApprovalStatus** — PENDING, APPROVED, REJECTED, CANCELLED

## Fields, relations and indexes

Each block includes the relation keys, deletion rules and indexes. Composite unique declarations also provide indexes.

### MarketingScope

```prisma
id String @id
dealerId String? @unique
dealer Dealer? @relation(fields: [dealerId], references: [id], onDelete: Restrict, onUpdate: Restrict)
eventRecords MarketingEvent[]
promotionRecords MarketingPromotion[]
campaignRecords MarketingCampaign[]
contentRecords MarketingContent[]
templateRecords MarketingTemplate[]
audienceRecords MarketingAudience[]
recipientRecords MarketingRecipient[]
consentRecords MarketingConsent[]
socialAccountRecords MarketingSocialAccount[]
mediaRecords MarketingMedia[]
deliveryRecords MarketingDelivery[]
approvalRecords MarketingApproval[]
auditLogRecords MarketingAuditLog[]
```

### MarketingEvent

```prisma
id String @id @default(uuid())
scopeId String
scope MarketingScope @relation(fields: [scopeId], references: [id], onDelete: Restrict, onUpdate: Restrict)
name String
description String?
category MarketingEventCategory
eventDate DateTime @db.Date
startDate DateTime? @db.Date
endDate DateTime? @db.Date
year Int
region String?
timezone String @default("Asia/Kolkata")
fixedAnnual Boolean @default(false)
dateSource String?
verifiedAt DateTime? @db.Timestamptz(3)
verifiedBy String?
status MarketingEventStatus @default(DRAFT)
createdBy String
createdAt DateTime @default(now()) @db.Timestamptz(3)
updatedAt DateTime @updatedAt @db.Timestamptz(3)
createdByUser User @relation("MarketingEventCreatedBy", fields: [createdBy], references: [id], onDelete: Restrict, onUpdate: Restrict)
promotionRecords MarketingPromotion[]
campaignRecords MarketingCampaign[]
@@unique([scopeId, id])
@@index([scopeId, status, eventDate])
```

### MarketingPromotion

```prisma
id String @id @default(uuid())
scopeId String
scope MarketingScope @relation(fields: [scopeId], references: [id], onDelete: Restrict, onUpdate: Restrict)
name String
code String?
description String?
discountType MarketingDiscountType
discountValue Decimal @db.Decimal(18, 2)
currency String @default("INR") @db.VarChar(3)
maxDiscount Decimal? @db.Decimal(18, 2)
minOrder Decimal? @db.Decimal(18, 2)
minCapacityKw Decimal? @db.Decimal(12, 3)
maxCapacityKw Decimal? @db.Decimal(12, 3)
projectCategories String[] @default([])
locations String[] @default([])
startsAt DateTime @db.Timestamptz(3)
expiresAt DateTime @db.Timestamptz(3)
terms String?
status MarketingPromotionStatus @default(DRAFT)
revision Int @default(1)
createdBy String
createdAt DateTime @default(now()) @db.Timestamptz(3)
updatedAt DateTime @updatedAt @db.Timestamptz(3)
createdByUser User @relation("MarketingPromotionCreatedBy", fields: [createdBy], references: [id], onDelete: Restrict, onUpdate: Restrict)
eventId String?
event MarketingEvent? @relation(fields: [scopeId, eventId], references: [scopeId, id], onDelete: Restrict, onUpdate: Restrict)
campaignRecords MarketingCampaign[]
approvalRecords MarketingApproval[]
@@unique([scopeId, code])
@@unique([scopeId, id])
@@unique([scopeId, id, revision])
@@index([scopeId, status, expiresAt])
```

### MarketingCampaign

```prisma
id String @id @default(uuid())
scopeId String
scope MarketingScope @relation(fields: [scopeId], references: [id], onDelete: Restrict, onUpdate: Restrict)
name String
description String?
status MarketingCampaignStatus @default(DRAFT)
scheduledAt DateTime? @db.Timestamptz(3)
timezone String @default("Asia/Kolkata")
revision Int @default(1)
cancelledAt DateTime? @db.Timestamptz(3)
cancelledBy String?
cancellationReason String?
createdBy String
createdAt DateTime @default(now()) @db.Timestamptz(3)
updatedAt DateTime @updatedAt @db.Timestamptz(3)
createdByUser User @relation("MarketingCampaignCreatedBy", fields: [createdBy], references: [id], onDelete: Restrict, onUpdate: Restrict)
eventId String?
event MarketingEvent? @relation(fields: [scopeId, eventId], references: [scopeId, id], onDelete: Restrict, onUpdate: Restrict)
promotionId String?
promotion MarketingPromotion? @relation(fields: [scopeId, promotionId], references: [scopeId, id], onDelete: Restrict, onUpdate: Restrict)
audienceId String?
audience MarketingAudience? @relation(fields: [scopeId, audienceId], references: [scopeId, id], onDelete: Restrict, onUpdate: Restrict)
contentRecords MarketingContent[]
recipientRecords MarketingRecipient[]
deliveryRecords MarketingDelivery[]
approvalRecords MarketingApproval[]
@@unique([scopeId, id])
@@unique([scopeId, id, revision])
@@index([scopeId, status, scheduledAt])
```

### MarketingContent

```prisma
id String @id @default(uuid())
scopeId String
scope MarketingScope @relation(fields: [scopeId], references: [id], onDelete: Restrict, onUpdate: Restrict)
channel MarketingChannel
subject String?
htmlBody String?
textBody String?
caption String?
hashtags String[] @default([])
callToAction String?
language String @default("en")
revision Int @default(1)
status MarketingContentStatus @default(DRAFT)
createdBy String
createdAt DateTime @default(now()) @db.Timestamptz(3)
updatedAt DateTime @updatedAt @db.Timestamptz(3)
createdByUser User @relation("MarketingContentCreatedBy", fields: [createdBy], references: [id], onDelete: Restrict, onUpdate: Restrict)
campaignId String
campaign MarketingCampaign @relation(fields: [scopeId, campaignId], references: [scopeId, id], onDelete: Restrict, onUpdate: Restrict)
mediaId String?
media MarketingMedia? @relation(fields: [scopeId, mediaId], references: [scopeId, id], onDelete: Restrict, onUpdate: Restrict)
deliveryRecords MarketingDelivery[]
approvalRecords MarketingApproval[]
@@unique([scopeId, id, revision])
@@unique([scopeId, id, campaignId, channel])
@@unique([campaignId, channel, language, revision])
```

### MarketingTemplate

```prisma
id String @id @default(uuid())
scopeId String
scope MarketingScope @relation(fields: [scopeId], references: [id], onDelete: Restrict, onUpdate: Restrict)
name String
channel MarketingChannel
category String
language String @default("en")
subject String?
body String
variables String[] @default([])
branding Json?
version Int @default(1)
status MarketingTemplateStatus @default(ACTIVE)
createdBy String
createdAt DateTime @default(now()) @db.Timestamptz(3)
updatedAt DateTime @updatedAt @db.Timestamptz(3)
createdByUser User @relation("MarketingTemplateCreatedBy", fields: [createdBy], references: [id], onDelete: Restrict, onUpdate: Restrict)
@@unique([scopeId, name, channel, language, version])
@@index([scopeId, status])
```

### MarketingAudience

```prisma
id String @id @default(uuid())
scopeId String
scope MarketingScope @relation(fields: [scopeId], references: [id], onDelete: Restrict, onUpdate: Restrict)
name String
description String?
sources MarketingSource[] @default([])
locations String[] @default([])
leadStatuses String[] @default([])
customerStatuses String[] @default([])
createdBy String
createdAt DateTime @default(now()) @db.Timestamptz(3)
updatedAt DateTime @updatedAt @db.Timestamptz(3)
createdByUser User @relation("MarketingAudienceCreatedBy", fields: [createdBy], references: [id], onDelete: Restrict, onUpdate: Restrict)
campaignRecords MarketingCampaign[]
@@unique([scopeId, id])
@@index([scopeId, name])
```

### MarketingRecipient

```prisma
id String @id @default(uuid())
scopeId String
scope MarketingScope @relation(fields: [scopeId], references: [id], onDelete: Restrict, onUpdate: Restrict)
email String
displayName String?
eligibility MarketingEligibility @default(PENDING)
createdAt DateTime @default(now()) @db.Timestamptz(3)
updatedAt DateTime @updatedAt @db.Timestamptz(3)
campaignId String
campaign MarketingCampaign @relation(fields: [scopeId, campaignId], references: [scopeId, id], onDelete: Restrict, onUpdate: Restrict)
consentChannel MarketingChannel @default(EMAIL)
consentId String?
consent MarketingConsent? @relation(fields: [scopeId, consentId, email, consentChannel], references: [scopeId, id, email, channel], onDelete: Restrict, onUpdate: Restrict)
rawLeadId String?
rawLead RawLead? @relation(fields: [rawLeadId], references: [id], onDelete: SetNull, onUpdate: Restrict)
leadId String?
lead Lead? @relation(fields: [leadId], references: [id], onDelete: SetNull, onUpdate: Restrict)
customerId String?
customer Customer? @relation(fields: [customerId], references: [id], onDelete: SetNull, onUpdate: Restrict)
deliveryRecords MarketingDelivery[]
@@unique([campaignId, email])
@@unique([scopeId, id, campaignId])
@@index([scopeId, email])
@@index([rawLeadId])
@@index([leadId])
@@index([customerId])
```

### MarketingConsent

```prisma
id String @id @default(uuid())
scopeId String
scope MarketingScope @relation(fields: [scopeId], references: [id], onDelete: Restrict, onUpdate: Restrict)
email String
channel MarketingChannel @default(EMAIL)
status MarketingConsentStatus @default(UNKNOWN)
source String
grantedAt DateTime? @db.Timestamptz(3)
withdrawnAt DateTime? @db.Timestamptz(3)
suppressionReason String?
auditMetadata Json?
createdAt DateTime @default(now()) @db.Timestamptz(3)
updatedAt DateTime @updatedAt @db.Timestamptz(3)
recipientRecords MarketingRecipient[]
@@unique([scopeId, email, channel])
@@unique([scopeId, id, email, channel])
@@index([scopeId, status])
```

### MarketingSocialAccount

```prisma
id String @id @default(uuid())
scopeId String
scope MarketingScope @relation(fields: [scopeId], references: [id], onDelete: Restrict, onUpdate: Restrict)
platform MarketingChannel
providerAccountId String
displayName String
status MarketingConnectionStatus @default(DISCONNECTED)
tokenExpiresAt DateTime? @db.Timestamptz(3)
permissions String[] @default([])
credentialRef String?
connectedBy String
connectedAt DateTime? @db.Timestamptz(3)
disconnectedAt DateTime? @db.Timestamptz(3)
disconnectReason String?
createdAt DateTime @default(now()) @db.Timestamptz(3)
updatedAt DateTime @updatedAt @db.Timestamptz(3)
connectedByUser User @relation("MarketingSocialAccountConnectedBy", fields: [connectedBy], references: [id], onDelete: Restrict, onUpdate: Restrict)
deliveryRecords MarketingDelivery[]
@@unique([scopeId, platform, providerAccountId])
@@unique([scopeId, id, platform])
```

### MarketingMedia

```prisma
id String @id @default(uuid())
scopeId String
scope MarketingScope @relation(fields: [scopeId], references: [id], onDelete: Restrict, onUpdate: Restrict)
objectKey String
originalFilename String
mimeType String
sizeBytes BigInt
width Int?
height Int?
altText String?
createdBy String
createdAt DateTime @default(now()) @db.Timestamptz(3)
updatedAt DateTime @updatedAt @db.Timestamptz(3)
createdByUser User @relation("MarketingMediaCreatedBy", fields: [createdBy], references: [id], onDelete: Restrict, onUpdate: Restrict)
contentRecords MarketingContent[]
@@unique([scopeId, objectKey])
@@unique([scopeId, id])
```

### MarketingDelivery

```prisma
id String @id @default(uuid())
scopeId String
scope MarketingScope @relation(fields: [scopeId], references: [id], onDelete: Restrict, onUpdate: Restrict)
channel MarketingChannel
executionKey String
mode MarketingExecutionMode @default(DRY_RUN)
status MarketingDeliveryStatus @default(PENDING)
scheduledAt DateTime? @db.Timestamptz(3)
attemptCount Int @default(0)
lastAttemptAt DateTime? @db.Timestamptz(3)
nextRetryAt DateTime? @db.Timestamptz(3)
providerId String?
errorCode String?
failureReason String?
completedAt DateTime? @db.Timestamptz(3)
createdAt DateTime @default(now()) @db.Timestamptz(3)
updatedAt DateTime @updatedAt @db.Timestamptz(3)
campaignId String
campaign MarketingCampaign @relation(fields: [scopeId, campaignId], references: [scopeId, id], onDelete: Restrict, onUpdate: Restrict)
contentId String
content MarketingContent @relation(fields: [scopeId, contentId, campaignId, channel], references: [scopeId, id, campaignId, channel], onDelete: Restrict, onUpdate: Restrict)
recipientId String?
recipient MarketingRecipient? @relation(fields: [scopeId, recipientId, campaignId], references: [scopeId, id, campaignId], onDelete: Restrict, onUpdate: Restrict)
socialAccountId String?
socialAccount MarketingSocialAccount? @relation(fields: [scopeId, socialAccountId, channel], references: [scopeId, id, platform], onDelete: Restrict, onUpdate: Restrict)
@@unique([scopeId, mode, executionKey])
@@unique([contentId, recipientId, mode])
@@unique([contentId, socialAccountId, mode])
@@index([scopeId, status, scheduledAt])
@@index([status, nextRetryAt])
@@index([scopeId, channel, providerId])
```

### MarketingApproval

```prisma
id String @id @default(uuid())
scopeId String
scope MarketingScope @relation(fields: [scopeId], references: [id], onDelete: Restrict, onUpdate: Restrict)
revision Int
submittedBy String
reviewerId String?
status MarketingApprovalStatus @default(PENDING)
comments String?
submittedAt DateTime @default(now()) @db.Timestamptz(3)
reviewedAt DateTime? @db.Timestamptz(3)
createdAt DateTime @default(now()) @db.Timestamptz(3)
updatedAt DateTime @updatedAt @db.Timestamptz(3)
submittedByUser User @relation("MarketingApprovalSubmittedBy", fields: [submittedBy], references: [id], onDelete: Restrict, onUpdate: Restrict)
campaignId String?
campaign MarketingCampaign? @relation(fields: [scopeId, campaignId, revision], references: [scopeId, id, revision], onDelete: Restrict, onUpdate: Restrict)
promotionId String?
promotion MarketingPromotion? @relation(fields: [scopeId, promotionId, revision], references: [scopeId, id, revision], onDelete: Restrict, onUpdate: Restrict)
contentId String?
content MarketingContent? @relation(fields: [scopeId, contentId, revision], references: [scopeId, id, revision], onDelete: Restrict, onUpdate: Restrict)
reviewer User? @relation("MarketingReviewer", fields: [reviewerId], references: [id], onDelete: SetNull, onUpdate: Restrict)
@@index([scopeId, status, submittedAt])
@@index([campaignId, revision])
@@index([promotionId, revision])
@@index([contentId, revision])
```

### MarketingAuditLog

```prisma
id String @id @default(uuid())
scopeId String
scope MarketingScope @relation(fields: [scopeId], references: [id], onDelete: Restrict, onUpdate: Restrict)
actorId String?
action String
entityType String
entityId String
changes Json?
createdAt DateTime @default(now()) @db.Timestamptz(3)
actor User? @relation("MarketingActor", fields: [actorId], references: [id], onDelete: SetNull, onUpdate: Restrict)
@@index([scopeId, entityType, entityId, createdAt])
@@index([scopeId, createdAt])
```
