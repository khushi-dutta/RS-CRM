BEGIN;

-- CreateEnum
CREATE TYPE "MarketingEventCategory" AS ENUM ('FESTIVAL', 'NATIONAL_HOLIDAY', 'COMPANY', 'PROMOTION', 'OTHER');

-- CreateEnum
CREATE TYPE "MarketingEventStatus" AS ENUM ('DRAFT', 'VERIFIED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "MarketingDiscountType" AS ENUM ('FIXED', 'PERCENTAGE');

-- CreateEnum
CREATE TYPE "MarketingPromotionStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'ACTIVE', 'EXPIRED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "MarketingCampaignStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'SCHEDULED', 'RUNNING', 'COMPLETED', 'PARTIALLY_FAILED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "MarketingChannel" AS ENUM ('EMAIL', 'FACEBOOK', 'INSTAGRAM');

-- CreateEnum
CREATE TYPE "MarketingContentStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "MarketingTemplateStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "MarketingSource" AS ENUM ('RAW_LEAD', 'LEAD', 'CUSTOMER');

-- CreateEnum
CREATE TYPE "MarketingEligibility" AS ENUM ('PENDING', 'ELIGIBLE', 'EXCLUDED');

-- CreateEnum
CREATE TYPE "MarketingConsentStatus" AS ENUM ('UNKNOWN', 'GRANTED', 'WITHDRAWN', 'UNSUBSCRIBED', 'SUPPRESSED');

-- CreateEnum
CREATE TYPE "MarketingConnectionStatus" AS ENUM ('DISCONNECTED', 'CONNECTED', 'EXPIRED', 'REVOKED');

-- CreateEnum
CREATE TYPE "MarketingDeliveryStatus" AS ENUM ('PENDING', 'QUEUED', 'PROCESSING', 'PROVIDER_ACCEPTED', 'DELIVERED', 'PUBLISHED', 'FAILED', 'CANCELLED', 'UNCERTAIN');

-- CreateEnum
CREATE TYPE "MarketingExecutionMode" AS ENUM ('DRY_RUN', 'LIVE');

-- CreateEnum
CREATE TYPE "MarketingApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateTable
CREATE TABLE "MarketingScope" (
    "id" TEXT NOT NULL,
    "dealerId" TEXT,

    CONSTRAINT "MarketingScope_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketingEvent" (
    "id" TEXT NOT NULL,
    "scopeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "category" "MarketingEventCategory" NOT NULL,
    "eventDate" DATE NOT NULL,
    "startDate" DATE,
    "endDate" DATE,
    "year" INTEGER NOT NULL,
    "region" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "fixedAnnual" BOOLEAN NOT NULL DEFAULT false,
    "dateSource" TEXT,
    "verifiedAt" TIMESTAMPTZ(3),
    "verifiedBy" TEXT,
    "status" "MarketingEventStatus" NOT NULL DEFAULT 'DRAFT',
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "MarketingEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketingPromotion" (
    "id" TEXT NOT NULL,
    "scopeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "description" TEXT,
    "discountType" "MarketingDiscountType" NOT NULL,
    "discountValue" DECIMAL(18,2) NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'INR',
    "maxDiscount" DECIMAL(18,2),
    "minOrder" DECIMAL(18,2),
    "minCapacityKw" DECIMAL(12,3),
    "maxCapacityKw" DECIMAL(12,3),
    "projectCategories" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "locations" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "terms" TEXT,
    "status" "MarketingPromotionStatus" NOT NULL DEFAULT 'DRAFT',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "eventId" TEXT,

    CONSTRAINT "MarketingPromotion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketingCampaign" (
    "id" TEXT NOT NULL,
    "scopeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "status" "MarketingCampaignStatus" NOT NULL DEFAULT 'DRAFT',
    "scheduledAt" TIMESTAMPTZ(3),
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "cancelledAt" TIMESTAMPTZ(3),
    "cancelledBy" TEXT,
    "cancellationReason" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "eventId" TEXT,
    "promotionId" TEXT,
    "audienceId" TEXT,

    CONSTRAINT "MarketingCampaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketingContent" (
    "id" TEXT NOT NULL,
    "scopeId" TEXT NOT NULL,
    "channel" "MarketingChannel" NOT NULL,
    "subject" TEXT,
    "htmlBody" TEXT,
    "textBody" TEXT,
    "caption" TEXT,
    "hashtags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "callToAction" TEXT,
    "language" TEXT NOT NULL DEFAULT 'en',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "status" "MarketingContentStatus" NOT NULL DEFAULT 'DRAFT',
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "campaignId" TEXT NOT NULL,
    "mediaId" TEXT,

    CONSTRAINT "MarketingContent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketingTemplate" (
    "id" TEXT NOT NULL,
    "scopeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "channel" "MarketingChannel" NOT NULL,
    "category" TEXT NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'en',
    "subject" TEXT,
    "body" TEXT NOT NULL,
    "variables" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "branding" JSONB,
    "version" INTEGER NOT NULL DEFAULT 1,
    "status" "MarketingTemplateStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "MarketingTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketingAudience" (
    "id" TEXT NOT NULL,
    "scopeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "sources" "MarketingSource"[] DEFAULT ARRAY[]::"MarketingSource"[],
    "locations" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "leadStatuses" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "customerStatuses" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "MarketingAudience_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketingRecipient" (
    "id" TEXT NOT NULL,
    "scopeId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "displayName" TEXT,
    "eligibility" "MarketingEligibility" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "campaignId" TEXT NOT NULL,
    "consentChannel" "MarketingChannel" NOT NULL DEFAULT 'EMAIL',
    "consentId" TEXT,
    "rawLeadId" TEXT,
    "leadId" TEXT,
    "customerId" TEXT,

    CONSTRAINT "MarketingRecipient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketingConsent" (
    "id" TEXT NOT NULL,
    "scopeId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "channel" "MarketingChannel" NOT NULL DEFAULT 'EMAIL',
    "status" "MarketingConsentStatus" NOT NULL DEFAULT 'UNKNOWN',
    "source" TEXT NOT NULL,
    "grantedAt" TIMESTAMPTZ(3),
    "withdrawnAt" TIMESTAMPTZ(3),
    "suppressionReason" TEXT,
    "auditMetadata" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "MarketingConsent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketingSocialAccount" (
    "id" TEXT NOT NULL,
    "scopeId" TEXT NOT NULL,
    "platform" "MarketingChannel" NOT NULL,
    "providerAccountId" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "status" "MarketingConnectionStatus" NOT NULL DEFAULT 'DISCONNECTED',
    "tokenExpiresAt" TIMESTAMPTZ(3),
    "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "credentialRef" TEXT,
    "connectedBy" TEXT NOT NULL,
    "connectedAt" TIMESTAMPTZ(3),
    "disconnectedAt" TIMESTAMPTZ(3),
    "disconnectReason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "MarketingSocialAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketingMedia" (
    "id" TEXT NOT NULL,
    "scopeId" TEXT NOT NULL,
    "objectKey" TEXT NOT NULL,
    "originalFilename" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" BIGINT NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "altText" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "MarketingMedia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketingDelivery" (
    "id" TEXT NOT NULL,
    "scopeId" TEXT NOT NULL,
    "channel" "MarketingChannel" NOT NULL,
    "executionKey" TEXT NOT NULL,
    "mode" "MarketingExecutionMode" NOT NULL DEFAULT 'DRY_RUN',
    "status" "MarketingDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "scheduledAt" TIMESTAMPTZ(3),
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "lastAttemptAt" TIMESTAMPTZ(3),
    "nextRetryAt" TIMESTAMPTZ(3),
    "providerId" TEXT,
    "errorCode" TEXT,
    "failureReason" TEXT,
    "completedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "campaignId" TEXT NOT NULL,
    "contentId" TEXT NOT NULL,
    "recipientId" TEXT,
    "socialAccountId" TEXT,

    CONSTRAINT "MarketingDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketingApproval" (
    "id" TEXT NOT NULL,
    "scopeId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "submittedBy" TEXT NOT NULL,
    "reviewerId" TEXT,
    "status" "MarketingApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "comments" TEXT,
    "submittedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "campaignId" TEXT,
    "promotionId" TEXT,
    "contentId" TEXT,

    CONSTRAINT "MarketingApproval_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketingAuditLog" (
    "id" TEXT NOT NULL,
    "scopeId" TEXT NOT NULL,
    "actorId" TEXT,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "changes" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketingAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MarketingScope_dealerId_key" ON "MarketingScope"("dealerId");

-- CreateIndex
CREATE INDEX "MarketingEvent_scopeId_status_eventDate_idx" ON "MarketingEvent"("scopeId", "status", "eventDate");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingEvent_scopeId_id_key" ON "MarketingEvent"("scopeId", "id");

-- CreateIndex
CREATE INDEX "MarketingPromotion_scopeId_status_expiresAt_idx" ON "MarketingPromotion"("scopeId", "status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingPromotion_scopeId_code_key" ON "MarketingPromotion"("scopeId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingPromotion_scopeId_id_key" ON "MarketingPromotion"("scopeId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingPromotion_scopeId_id_revision_key" ON "MarketingPromotion"("scopeId", "id", "revision");

-- CreateIndex
CREATE INDEX "MarketingCampaign_scopeId_status_scheduledAt_idx" ON "MarketingCampaign"("scopeId", "status", "scheduledAt");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingCampaign_scopeId_id_key" ON "MarketingCampaign"("scopeId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingCampaign_scopeId_id_revision_key" ON "MarketingCampaign"("scopeId", "id", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingContent_scopeId_id_revision_key" ON "MarketingContent"("scopeId", "id", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingContent_scopeId_id_campaignId_channel_key" ON "MarketingContent"("scopeId", "id", "campaignId", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingContent_campaignId_channel_language_revision_key" ON "MarketingContent"("campaignId", "channel", "language", "revision");

-- CreateIndex
CREATE INDEX "MarketingTemplate_scopeId_status_idx" ON "MarketingTemplate"("scopeId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingTemplate_scopeId_name_channel_language_version_key" ON "MarketingTemplate"("scopeId", "name", "channel", "language", "version");

-- CreateIndex
CREATE INDEX "MarketingAudience_scopeId_name_idx" ON "MarketingAudience"("scopeId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingAudience_scopeId_id_key" ON "MarketingAudience"("scopeId", "id");

-- CreateIndex
CREATE INDEX "MarketingRecipient_scopeId_email_idx" ON "MarketingRecipient"("scopeId", "email");

-- CreateIndex
CREATE INDEX "MarketingRecipient_rawLeadId_idx" ON "MarketingRecipient"("rawLeadId");

-- CreateIndex
CREATE INDEX "MarketingRecipient_leadId_idx" ON "MarketingRecipient"("leadId");

-- CreateIndex
CREATE INDEX "MarketingRecipient_customerId_idx" ON "MarketingRecipient"("customerId");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingRecipient_campaignId_email_key" ON "MarketingRecipient"("campaignId", "email");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingRecipient_scopeId_id_campaignId_key" ON "MarketingRecipient"("scopeId", "id", "campaignId");

-- CreateIndex
CREATE INDEX "MarketingConsent_scopeId_status_idx" ON "MarketingConsent"("scopeId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingConsent_scopeId_email_channel_key" ON "MarketingConsent"("scopeId", "email", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingConsent_scopeId_id_email_channel_key" ON "MarketingConsent"("scopeId", "id", "email", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingSocialAccount_scopeId_platform_providerAccountId_key" ON "MarketingSocialAccount"("scopeId", "platform", "providerAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingSocialAccount_scopeId_id_platform_key" ON "MarketingSocialAccount"("scopeId", "id", "platform");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingMedia_scopeId_objectKey_key" ON "MarketingMedia"("scopeId", "objectKey");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingMedia_scopeId_id_key" ON "MarketingMedia"("scopeId", "id");

-- CreateIndex
CREATE INDEX "MarketingDelivery_scopeId_status_scheduledAt_idx" ON "MarketingDelivery"("scopeId", "status", "scheduledAt");

-- CreateIndex
CREATE INDEX "MarketingDelivery_status_nextRetryAt_idx" ON "MarketingDelivery"("status", "nextRetryAt");

-- CreateIndex
CREATE INDEX "MarketingDelivery_scopeId_channel_providerId_idx" ON "MarketingDelivery"("scopeId", "channel", "providerId");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingDelivery_scopeId_mode_executionKey_key" ON "MarketingDelivery"("scopeId", "mode", "executionKey");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingDelivery_contentId_recipientId_mode_key" ON "MarketingDelivery"("contentId", "recipientId", "mode");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingDelivery_contentId_socialAccountId_mode_key" ON "MarketingDelivery"("contentId", "socialAccountId", "mode");

-- CreateIndex
CREATE INDEX "MarketingApproval_scopeId_status_submittedAt_idx" ON "MarketingApproval"("scopeId", "status", "submittedAt");

-- CreateIndex
CREATE INDEX "MarketingApproval_campaignId_revision_idx" ON "MarketingApproval"("campaignId", "revision");

-- CreateIndex
CREATE INDEX "MarketingApproval_promotionId_revision_idx" ON "MarketingApproval"("promotionId", "revision");

-- CreateIndex
CREATE INDEX "MarketingApproval_contentId_revision_idx" ON "MarketingApproval"("contentId", "revision");

-- CreateIndex
CREATE INDEX "MarketingAuditLog_scopeId_entityType_entityId_createdAt_idx" ON "MarketingAuditLog"("scopeId", "entityType", "entityId", "createdAt");

-- CreateIndex
CREATE INDEX "MarketingAuditLog_scopeId_createdAt_idx" ON "MarketingAuditLog"("scopeId", "createdAt");

-- AddForeignKey
ALTER TABLE "MarketingScope" ADD CONSTRAINT "MarketingScope_dealerId_fkey" FOREIGN KEY ("dealerId") REFERENCES "Dealer"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingEvent" ADD CONSTRAINT "MarketingEvent_scopeId_fkey" FOREIGN KEY ("scopeId") REFERENCES "MarketingScope"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingEvent" ADD CONSTRAINT "MarketingEvent_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingPromotion" ADD CONSTRAINT "MarketingPromotion_scopeId_fkey" FOREIGN KEY ("scopeId") REFERENCES "MarketingScope"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingPromotion" ADD CONSTRAINT "MarketingPromotion_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingPromotion" ADD CONSTRAINT "MarketingPromotion_scopeId_eventId_fkey" FOREIGN KEY ("scopeId", "eventId") REFERENCES "MarketingEvent"("scopeId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingCampaign" ADD CONSTRAINT "MarketingCampaign_scopeId_fkey" FOREIGN KEY ("scopeId") REFERENCES "MarketingScope"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingCampaign" ADD CONSTRAINT "MarketingCampaign_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingCampaign" ADD CONSTRAINT "MarketingCampaign_scopeId_eventId_fkey" FOREIGN KEY ("scopeId", "eventId") REFERENCES "MarketingEvent"("scopeId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingCampaign" ADD CONSTRAINT "MarketingCampaign_scopeId_promotionId_fkey" FOREIGN KEY ("scopeId", "promotionId") REFERENCES "MarketingPromotion"("scopeId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingCampaign" ADD CONSTRAINT "MarketingCampaign_scopeId_audienceId_fkey" FOREIGN KEY ("scopeId", "audienceId") REFERENCES "MarketingAudience"("scopeId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingContent" ADD CONSTRAINT "MarketingContent_scopeId_fkey" FOREIGN KEY ("scopeId") REFERENCES "MarketingScope"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingContent" ADD CONSTRAINT "MarketingContent_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingContent" ADD CONSTRAINT "MarketingContent_scopeId_campaignId_fkey" FOREIGN KEY ("scopeId", "campaignId") REFERENCES "MarketingCampaign"("scopeId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingContent" ADD CONSTRAINT "MarketingContent_scopeId_mediaId_fkey" FOREIGN KEY ("scopeId", "mediaId") REFERENCES "MarketingMedia"("scopeId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingTemplate" ADD CONSTRAINT "MarketingTemplate_scopeId_fkey" FOREIGN KEY ("scopeId") REFERENCES "MarketingScope"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingTemplate" ADD CONSTRAINT "MarketingTemplate_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingAudience" ADD CONSTRAINT "MarketingAudience_scopeId_fkey" FOREIGN KEY ("scopeId") REFERENCES "MarketingScope"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingAudience" ADD CONSTRAINT "MarketingAudience_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingRecipient" ADD CONSTRAINT "MarketingRecipient_scopeId_fkey" FOREIGN KEY ("scopeId") REFERENCES "MarketingScope"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingRecipient" ADD CONSTRAINT "MarketingRecipient_scopeId_campaignId_fkey" FOREIGN KEY ("scopeId", "campaignId") REFERENCES "MarketingCampaign"("scopeId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingRecipient" ADD CONSTRAINT "MarketingRecipient_scopeId_consentId_email_consentChannel_fkey" FOREIGN KEY ("scopeId", "consentId", "email", "consentChannel") REFERENCES "MarketingConsent"("scopeId", "id", "email", "channel") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingRecipient" ADD CONSTRAINT "MarketingRecipient_rawLeadId_fkey" FOREIGN KEY ("rawLeadId") REFERENCES "RawLead"("id") ON DELETE SET NULL ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingRecipient" ADD CONSTRAINT "MarketingRecipient_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingRecipient" ADD CONSTRAINT "MarketingRecipient_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingConsent" ADD CONSTRAINT "MarketingConsent_scopeId_fkey" FOREIGN KEY ("scopeId") REFERENCES "MarketingScope"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingSocialAccount" ADD CONSTRAINT "MarketingSocialAccount_scopeId_fkey" FOREIGN KEY ("scopeId") REFERENCES "MarketingScope"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingSocialAccount" ADD CONSTRAINT "MarketingSocialAccount_connectedBy_fkey" FOREIGN KEY ("connectedBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingMedia" ADD CONSTRAINT "MarketingMedia_scopeId_fkey" FOREIGN KEY ("scopeId") REFERENCES "MarketingScope"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingMedia" ADD CONSTRAINT "MarketingMedia_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingDelivery" ADD CONSTRAINT "MarketingDelivery_scopeId_fkey" FOREIGN KEY ("scopeId") REFERENCES "MarketingScope"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingDelivery" ADD CONSTRAINT "MarketingDelivery_scopeId_campaignId_fkey" FOREIGN KEY ("scopeId", "campaignId") REFERENCES "MarketingCampaign"("scopeId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingDelivery" ADD CONSTRAINT "MarketingDelivery_scopeId_contentId_campaignId_channel_fkey" FOREIGN KEY ("scopeId", "contentId", "campaignId", "channel") REFERENCES "MarketingContent"("scopeId", "id", "campaignId", "channel") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingDelivery" ADD CONSTRAINT "MarketingDelivery_scopeId_recipientId_campaignId_fkey" FOREIGN KEY ("scopeId", "recipientId", "campaignId") REFERENCES "MarketingRecipient"("scopeId", "id", "campaignId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingDelivery" ADD CONSTRAINT "MarketingDelivery_scopeId_socialAccountId_channel_fkey" FOREIGN KEY ("scopeId", "socialAccountId", "channel") REFERENCES "MarketingSocialAccount"("scopeId", "id", "platform") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingApproval" ADD CONSTRAINT "MarketingApproval_scopeId_fkey" FOREIGN KEY ("scopeId") REFERENCES "MarketingScope"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingApproval" ADD CONSTRAINT "MarketingApproval_submittedBy_fkey" FOREIGN KEY ("submittedBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingApproval" ADD CONSTRAINT "MarketingApproval_scopeId_campaignId_revision_fkey" FOREIGN KEY ("scopeId", "campaignId", "revision") REFERENCES "MarketingCampaign"("scopeId", "id", "revision") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingApproval" ADD CONSTRAINT "MarketingApproval_scopeId_promotionId_revision_fkey" FOREIGN KEY ("scopeId", "promotionId", "revision") REFERENCES "MarketingPromotion"("scopeId", "id", "revision") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingApproval" ADD CONSTRAINT "MarketingApproval_scopeId_contentId_revision_fkey" FOREIGN KEY ("scopeId", "contentId", "revision") REFERENCES "MarketingContent"("scopeId", "id", "revision") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingApproval" ADD CONSTRAINT "MarketingApproval_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingAuditLog" ADD CONSTRAINT "MarketingAuditLog_scopeId_fkey" FOREIGN KEY ("scopeId") REFERENCES "MarketingScope"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MarketingAuditLog" ADD CONSTRAINT "MarketingAuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE RESTRICT;

ALTER TABLE "MarketingScope" ADD CONSTRAINT "MarketingScope_valid" CHECK (
    ("dealerId" IS NULL AND id = 'company') OR ("dealerId" IS NOT NULL AND id = 'dealer:' || "dealerId")
);

ALTER TABLE "MarketingEvent" ADD CONSTRAINT "MarketingEvent_valid" CHECK (
    year = EXTRACT(YEAR FROM "eventDate") AND ("startDate" IS NULL OR "startDate" <= "eventDate") AND ("endDate" IS NULL OR "endDate" >= "eventDate") AND (status <> 'VERIFIED' OR NULLIF(trim("dateSource"), '') IS NOT NULL OR ("verifiedAt" IS NOT NULL AND "verifiedBy" IS NOT NULL))
);

ALTER TABLE "MarketingPromotion" ADD CONSTRAINT "MarketingPromotion_valid" CHECK (
    revision > 0 AND "discountValue" >= 0 AND "discountValue" <> 'NaN' AND ("discountType" <> 'PERCENTAGE' OR "discountValue" <= 100)
    AND currency ~ '^[A-Z]{3}$' AND (code IS NULL OR code ~ '^[A-Z0-9_-]+$')
    AND "startsAt" < "expiresAt" AND coalesce("maxDiscount",0) >= 0 AND coalesce("minOrder",0) >= 0
    AND coalesce("minCapacityKw",0) >= 0 AND coalesce("maxCapacityKw",0) >= 0
    AND ("minCapacityKw" IS NULL OR "maxCapacityKw" IS NULL OR "minCapacityKw" <= "maxCapacityKw")
    AND NOT ('NaN'::numeric = ANY(ARRAY[coalesce("minOrder",0),coalesce("maxDiscount",0),coalesce("minCapacityKw",0),coalesce("maxCapacityKw",0)]))
);

ALTER TABLE "MarketingCampaign" ADD CONSTRAINT "MarketingCampaign_valid" CHECK (
    revision > 0 AND (status <> 'SCHEDULED' OR "scheduledAt" IS NOT NULL) AND (status <> 'CANCELLED' OR "cancelledAt" IS NOT NULL)
);

ALTER TABLE "MarketingContent" ADD CONSTRAINT "MarketingContent_valid" CHECK (
    revision > 0 AND length(trim(language)) > 0
);

ALTER TABLE "MarketingTemplate" ADD CONSTRAINT "MarketingTemplate_valid" CHECK (
    version > 0
);

ALTER TABLE "MarketingRecipient" ADD CONSTRAINT "MarketingRecipient_valid" CHECK (
    num_nonnulls("rawLeadId", "leadId", "customerId") <= 1 AND "consentChannel" = 'EMAIL' AND (eligibility <> 'ELIGIBLE' OR "consentId" IS NOT NULL) AND email = lower(btrim(email)) AND email ~ '^[^@[:space:]]+@[^@[:space:]]+$'
);

ALTER TABLE "MarketingConsent" ADD CONSTRAINT "MarketingConsent_valid" CHECK (
    (status <> 'GRANTED' OR ("grantedAt" IS NOT NULL AND "withdrawnAt" IS NULL))
    AND (status NOT IN ('WITHDRAWN','UNSUBSCRIBED') OR "withdrawnAt" IS NOT NULL)
    AND ("withdrawnAt" IS NULL OR "grantedAt" IS NULL OR "withdrawnAt" >= "grantedAt") AND email = lower(btrim(email)) AND email ~ '^[^@[:space:]]+@[^@[:space:]]+$'
);

ALTER TABLE "MarketingSocialAccount" ADD CONSTRAINT "MarketingSocialAccount_valid" CHECK (
    platform IN ('FACEBOOK','INSTAGRAM') AND length(trim("providerAccountId")) > 0
    AND ("credentialRef" IS NULL OR "credentialRef" ~ '^vault://[a-zA-Z0-9_/-]+$')
    AND ("disconnectedAt" IS NULL OR "connectedAt" IS NULL OR "disconnectedAt" >= "connectedAt")
);

ALTER TABLE "MarketingMedia" ADD CONSTRAINT "MarketingMedia_valid" CHECK (
    "sizeBytes" > 0 AND coalesce(width,1) > 0 AND coalesce(height,1) > 0
);

ALTER TABLE "MarketingDelivery" ADD CONSTRAINT "MarketingDelivery_valid" CHECK (
    "attemptCount" >= 0 AND length(trim("executionKey")) > 0
    AND ((channel = 'EMAIL' AND "recipientId" IS NOT NULL AND "socialAccountId" IS NULL AND status <> 'PUBLISHED')
      OR (channel <> 'EMAIL' AND "socialAccountId" IS NOT NULL AND "recipientId" IS NULL AND status <> 'DELIVERED'))
    AND (mode = 'LIVE' OR ("providerId" IS NULL AND status NOT IN ('PROVIDER_ACCEPTED','DELIVERED','PUBLISHED','UNCERTAIN')))
    AND ("lastAttemptAt" IS NULL OR "nextRetryAt" IS NULL OR "nextRetryAt" >= "lastAttemptAt")
    AND ("lastAttemptAt" IS NULL OR "completedAt" IS NULL OR "completedAt" >= "lastAttemptAt")
);

ALTER TABLE "MarketingApproval" ADD CONSTRAINT "MarketingApproval_valid" CHECK (
    num_nonnulls("campaignId","promotionId","contentId") = 1 AND revision > 0
    AND ("reviewedAt" IS NULL OR "reviewedAt" >= "submittedAt")
    AND (status NOT IN ('APPROVED','REJECTED') OR ("reviewedAt" IS NOT NULL AND "reviewerId" IS NOT NULL AND "reviewerId" <> "submittedBy"))
);
-- Only new marketing rows are guarded. No triggers on existing CRM tables.
CREATE FUNCTION marketing_validate_source() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE owner_id text;
BEGIN
  IF NEW."rawLeadId" IS NOT NULL THEN
    SELECT "dealerId" INTO owner_id FROM "RawLead" WHERE id = NEW."rawLeadId" FOR SHARE;
  ELSIF NEW."leadId" IS NOT NULL THEN
    SELECT "dealerId" INTO owner_id FROM "Lead" WHERE id = NEW."leadId" FOR SHARE;
  ELSIF NEW."customerId" IS NOT NULL THEN
    SELECT "dealerId" INTO owner_id FROM "Customer" WHERE id = NEW."customerId" FOR SHARE;
  ELSE
    RETURN NEW;
  END IF;
  IF NEW."scopeId" <> coalesce('dealer:' || owner_id, 'company') THEN
    RAISE EXCEPTION 'Recipient source outside scope' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER marketing_recipient_owner BEFORE INSERT OR UPDATE ON "MarketingRecipient"
FOR EACH ROW EXECUTE FUNCTION marketing_validate_source();

CREATE FUNCTION marketing_validate_timezone() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = NEW.timezone)
     OR (NEW.timezone <> 'UTC' AND position('/' in NEW.timezone) = 0) THEN
    RAISE EXCEPTION 'Invalid business timezone' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER marketing_event_zone BEFORE INSERT OR UPDATE OF timezone ON "MarketingEvent"
FOR EACH ROW EXECUTE FUNCTION marketing_validate_timezone();
CREATE TRIGGER marketing_campaign_zone BEFORE INSERT OR UPDATE OF timezone ON "MarketingCampaign"
FOR EACH ROW EXECUTE FUNCTION marketing_validate_timezone();

-- Submission freezes the revision payload. Lifecycle changes remain possible.
CREATE FUNCTION marketing_guard_revision() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE ignored text[] := ARRAY['updatedAt','status'];
BEGIN
  IF TG_TABLE_NAME = 'MarketingCampaign' THEN
    ignored := ignored || ARRAY['cancelledAt','cancelledBy','cancellationReason'];
  END IF;
  IF (to_jsonb(OLD) - ignored) IS DISTINCT FROM (to_jsonb(NEW) - ignored)
     AND EXISTS (SELECT 1 FROM "MarketingApproval" a WHERE
          (TG_TABLE_NAME = 'MarketingCampaign' AND a."campaignId" = OLD.id)
       OR (TG_TABLE_NAME = 'MarketingPromotion' AND a."promotionId" = OLD.id)
       OR (TG_TABLE_NAME = 'MarketingContent' AND a."contentId" = OLD.id)) THEN
    RAISE EXCEPTION 'Submitted marketing revision is immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER marketing_campaign_revision BEFORE UPDATE ON "MarketingCampaign"
FOR EACH ROW EXECUTE FUNCTION marketing_guard_revision();
CREATE TRIGGER marketing_content_revision BEFORE UPDATE ON "MarketingContent"
FOR EACH ROW EXECUTE FUNCTION marketing_guard_revision();
CREATE TRIGGER marketing_promotion_revision BEFORE UPDATE ON "MarketingPromotion"
FOR EACH ROW EXECUTE FUNCTION marketing_guard_revision();

COMMIT;
