BEGIN;
-- Additive only: two new marketing tables and one unique index. No existing column or row changes.
-- The primary key already makes this pair unique. It lets events reference a delivery together with its owner.
CREATE UNIQUE INDEX "MarketingDelivery_scopeId_id_key" ON "MarketingDelivery"("scopeId", "id");

-- One row per provider event that was applied. accountKey names the provider account, so that
-- independently configured accounts never share event identities or suppressions.
CREATE TABLE "MarketingProviderEvent" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "accountKey" TEXT NOT NULL,
    "eventKey" TEXT NOT NULL,
    "scopeId" TEXT NOT NULL,
    "deliveryId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketingProviderEvent_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "MarketingProviderEvent_valid" CHECK (
        provider IN ('SENDGRID') AND "accountKey" ~ '^[A-Za-z0-9_-]{3,64}$' AND "eventKey" ~ '^[0-9a-f]{64}$'
        AND type IN ('PROCESSED','DEFERRED','DELIVERED','BOUNCED','BLOCKED','DROPPED','SPAM_REPORT','UNSUBSCRIBED')
    )
);

-- Applies to every company and dealer scope that sends through the same provider account.
CREATE TABLE "MarketingProviderSuppression" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "accountKey" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "sourceEventId" TEXT NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "MarketingProviderSuppression_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "MarketingProviderSuppression_valid" CHECK (
        reason IN ('HARD_BOUNCE','SPAM_COMPLAINT','UNSUBSCRIBED','INVALID_ADDRESS')
        AND email = lower(btrim(email)) AND email ~ '^[^@[:space:]]+@[^@[:space:]]+$'
    )
);

CREATE UNIQUE INDEX "MarketingProviderEvent_provider_accountKey_eventKey_key" ON "MarketingProviderEvent"("provider", "accountKey", "eventKey");
CREATE UNIQUE INDEX "MarketingProviderEvent_id_provider_accountKey_key" ON "MarketingProviderEvent"("id", "provider", "accountKey");
CREATE INDEX "MarketingProviderEvent_scopeId_deliveryId_occurredAt_idx" ON "MarketingProviderEvent"("scopeId", "deliveryId", "occurredAt");
CREATE UNIQUE INDEX "MarketingProviderSuppression_provider_accountKey_email_key" ON "MarketingProviderSuppression"("provider", "accountKey", "email");
CREATE INDEX "MarketingProviderSuppression_sourceEventId_idx" ON "MarketingProviderSuppression"("sourceEventId");

ALTER TABLE "MarketingProviderEvent" ADD CONSTRAINT "MarketingProviderEvent_scopeId_deliveryId_fkey"
    FOREIGN KEY ("scopeId", "deliveryId") REFERENCES "MarketingDelivery"("scopeId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "MarketingProviderSuppression" ADD CONSTRAINT "MarketingProviderSuppression_sourceEventId_provider_accoun_fkey"
    FOREIGN KEY ("sourceEventId", "provider", "accountKey") REFERENCES "MarketingProviderEvent"("id", "provider", "accountKey") ON DELETE RESTRICT ON UPDATE RESTRICT;
COMMIT;
