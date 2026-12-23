BEGIN;
-- Additive only: four new marketing tables with their types, one nullable column on two marketing tables, and constraints.
-- No existing row is changed. Rollback without data loss: set MARKETING_SCHEDULER_ENABLED=false or deploy the previous
-- code, and keep these tables and columns. Nothing that existed before reads them.

-- The chosen date of a yearly event. The existing revision guard compares whole rows, so it freezes this column on
-- submission too. Earlier records stay NULL, because the intended year is not known.
ALTER TABLE "MarketingPromotion" ADD COLUMN "eventOccurrenceOn" DATE;
ALTER TABLE "MarketingCampaign" ADD COLUMN "eventOccurrenceOn" DATE;
ALTER TABLE "MarketingPromotion" ADD CONSTRAINT "MarketingPromotion_occurrence" CHECK ("eventOccurrenceOn" IS NULL OR "eventId" IS NOT NULL);
ALTER TABLE "MarketingCampaign" ADD CONSTRAINT "MarketingCampaign_occurrence" CHECK ("eventOccurrenceOn" IS NULL OR "eventId" IS NOT NULL);

CREATE TYPE "MarketingScheduleStatus" AS ENUM ('PENDING', 'QUEUED', 'RUNNING', 'PAUSED', 'UNCERTAIN', 'COMPLETED', 'FAILED', 'CANCELLED');
CREATE TYPE "MarketingAttemptOutcome" AS ENUM ('COMPLETED', 'RETRY', 'INTERRUPTED', 'ABANDONED', 'UNCERTAIN', 'FAILED');
CREATE TYPE "MarketingReminderKind" AS ENUM ('PREPARE_CONTENT', 'REVIEW_DISCOUNTS', 'REVIEW_CAMPAIGNS');
CREATE TYPE "MarketingReminderStatus" AS ENUM ('PENDING', 'SENT', 'SKIPPED', 'CANCELLED');

-- One planned execution of one approved revision. This row is the authority; a queue job only points to it.
CREATE TABLE "MarketingSchedule" (
    id TEXT NOT NULL PRIMARY KEY,
    "scopeId" TEXT NOT NULL,
    channel "MarketingChannel" NOT NULL,
    mode "MarketingExecutionMode" NOT NULL DEFAULT 'DRY_RUN',
    status "MarketingScheduleStatus" NOT NULL DEFAULT 'PENDING',
    "campaignId" TEXT NOT NULL,
    "campaignRevision" INTEGER NOT NULL,
    "contentId" TEXT NOT NULL,
    "contentRevision" INTEGER NOT NULL,
    "socialAccountId" TEXT,
    "recipientCount" INTEGER,
    "recipientDigest" TEXT,
    "eventId" TEXT,
    "eventOccurrenceOn" DATE,
    "runAt" TIMESTAMPTZ(3) NOT NULL,
    timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    generation INTEGER NOT NULL DEFAULT 1,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMPTZ(3),
    "queuedAt" TIMESTAMPTZ(3),
    "claimToken" TEXT,
    "leaseUntil" TIMESTAMPTZ(3),
    "errorCode" TEXT,
    "completedAt" TIMESTAMPTZ(3),
    "pausedAt" TIMESTAMPTZ(3),
    "pausedBy" TEXT,
    "cancelledAt" TIMESTAMPTZ(3),
    "cancelledBy" TEXT,
    "cancellationReason" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "MarketingSchedule_valid" CHECK (
        "campaignRevision" > 0 AND "contentRevision" > 0 AND generation > 0 AND "attemptCount" >= 0
        AND ((channel = 'EMAIL' AND "socialAccountId" IS NULL AND "recipientCount" IS NOT NULL AND "recipientCount" > 0
              AND "recipientDigest" IS NOT NULL AND "recipientDigest" ~ '^[0-9a-f]{64}$')
          OR (channel <> 'EMAIL' AND "socialAccountId" IS NOT NULL AND "recipientCount" IS NULL AND "recipientDigest" IS NULL))
        AND ("eventOccurrenceOn" IS NULL OR "eventId" IS NOT NULL)
        AND ((status = 'RUNNING') = ("claimToken" IS NOT NULL)) AND (("claimToken" IS NULL) = ("leaseUntil" IS NULL))
        AND (status <> 'QUEUED' OR "queuedAt" IS NOT NULL)
        AND (status <> 'PAUSED' OR ("pausedAt" IS NOT NULL AND "pausedBy" IS NOT NULL))
        AND ((status = 'CANCELLED') = ("cancelledAt" IS NOT NULL))
        AND (status <> 'CANCELLED' OR NULLIF(trim("cancellationReason"), '') IS NOT NULL)
        AND ((status IN ('COMPLETED','FAILED')) = ("completedAt" IS NOT NULL))
    )
);
CREATE UNIQUE INDEX "MarketingSchedule_scopeId_id_key" ON "MarketingSchedule"("scopeId", id);
CREATE INDEX "MarketingSchedule_scopeId_status_runAt_idx" ON "MarketingSchedule"("scopeId", status, "runAt");
CREATE INDEX "MarketingSchedule_status_runAt_idx" ON "MarketingSchedule"(status, "runAt");
CREATE INDEX "MarketingSchedule_campaignId_idx" ON "MarketingSchedule"("campaignId");
-- One open schedule for a campaign, also when two people save at the same moment. An unclear one stays open.
CREATE UNIQUE INDEX "MarketingSchedule_open_campaign_key" ON "MarketingSchedule"("campaignId")
    WHERE status IN ('PENDING','QUEUED','RUNNING','PAUSED','UNCERTAIN');
ALTER TABLE "MarketingSchedule" ADD CONSTRAINT "MarketingSchedule_scopeId_fkey"
    FOREIGN KEY ("scopeId") REFERENCES "MarketingScope"(id) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "MarketingSchedule" ADD CONSTRAINT "MarketingSchedule_scopeId_campaignId_campaignRevision_fkey"
    FOREIGN KEY ("scopeId", "campaignId", "campaignRevision") REFERENCES "MarketingCampaign"("scopeId", id, revision) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "MarketingSchedule" ADD CONSTRAINT "MarketingSchedule_scopeId_contentId_contentRevision_fkey"
    FOREIGN KEY ("scopeId", "contentId", "contentRevision") REFERENCES "MarketingContent"("scopeId", id, revision) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "MarketingSchedule" ADD CONSTRAINT "MarketingSchedule_scopeId_contentId_campaignId_channel_fkey"
    FOREIGN KEY ("scopeId", "contentId", "campaignId", channel) REFERENCES "MarketingContent"("scopeId", id, "campaignId", channel) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "MarketingSchedule" ADD CONSTRAINT "MarketingSchedule_scopeId_socialAccountId_channel_fkey"
    FOREIGN KEY ("scopeId", "socialAccountId", channel) REFERENCES "MarketingSocialAccount"("scopeId", id, platform) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "MarketingSchedule" ADD CONSTRAINT "MarketingSchedule_scopeId_eventId_fkey"
    FOREIGN KEY ("scopeId", "eventId") REFERENCES "MarketingEvent"("scopeId", id) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "MarketingSchedule" ADD CONSTRAINT "MarketingSchedule_createdBy_fkey"
    FOREIGN KEY ("createdBy") REFERENCES "User"(id) ON DELETE RESTRICT ON UPDATE RESTRICT;
CREATE TRIGGER marketing_schedule_zone BEFORE INSERT OR UPDATE OF timezone ON "MarketingSchedule"
FOR EACH ROW EXECUTE FUNCTION marketing_validate_timezone();

-- What was approved and scheduled never changes, and a finished schedule never runs again.
CREATE FUNCTION marketing_guard_schedule() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW."scopeId", NEW.channel, NEW.mode, NEW."campaignId", NEW."campaignRevision", NEW."contentId", NEW."contentRevision",
      NEW."socialAccountId", NEW."recipientCount", NEW."recipientDigest", NEW."eventId", NEW."eventOccurrenceOn", NEW."createdBy")
     IS DISTINCT FROM
     (OLD.id, OLD."scopeId", OLD.channel, OLD.mode, OLD."campaignId", OLD."campaignRevision", OLD."contentId", OLD."contentRevision",
      OLD."socialAccountId", OLD."recipientCount", OLD."recipientDigest", OLD."eventId", OLD."eventOccurrenceOn", OLD."createdBy") THEN
    RAISE EXCEPTION 'Scheduled marketing revision is immutable' USING ERRCODE = '23514';
  END IF;
  IF OLD.status IN ('COMPLETED','FAILED','CANCELLED') AND NEW.status <> OLD.status THEN
    RAISE EXCEPTION 'Finished marketing schedule cannot be reopened' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER marketing_schedule_binding BEFORE UPDATE ON "MarketingSchedule"
FOR EACH ROW EXECUTE FUNCTION marketing_guard_schedule();

-- One row for each time a worker took the schedule. Rows are kept when a schedule is paused or cancelled.
CREATE TABLE "MarketingScheduleAttempt" (
    id TEXT NOT NULL PRIMARY KEY,
    "scopeId" TEXT NOT NULL,
    "scheduleId" TEXT NOT NULL,
    number INTEGER NOT NULL,
    generation INTEGER NOT NULL,
    "startedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(3),
    outcome "MarketingAttemptOutcome",
    "errorCode" TEXT,
    passed INTEGER NOT NULL DEFAULT 0,
    failed INTEGER NOT NULL DEFAULT 0,
    excluded INTEGER NOT NULL DEFAULT 0,
    uncertain INTEGER NOT NULL DEFAULT 0,
    waiting INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "MarketingScheduleAttempt_valid" CHECK (
        number > 0 AND generation > 0 AND least(passed, failed, excluded, uncertain, waiting) >= 0
        AND (("finishedAt" IS NULL) = (outcome IS NULL)) AND ("finishedAt" IS NULL OR "finishedAt" >= "startedAt")
    )
);
CREATE UNIQUE INDEX "MarketingScheduleAttempt_scheduleId_number_key" ON "MarketingScheduleAttempt"("scheduleId", number);
CREATE INDEX "MarketingScheduleAttempt_scopeId_startedAt_idx" ON "MarketingScheduleAttempt"("scopeId", "startedAt");
-- Two workers can never have the same schedule open.
CREATE UNIQUE INDEX "MarketingScheduleAttempt_open_key" ON "MarketingScheduleAttempt"("scheduleId") WHERE "finishedAt" IS NULL;
ALTER TABLE "MarketingScheduleAttempt" ADD CONSTRAINT "MarketingScheduleAttempt_scopeId_scheduleId_fkey"
    FOREIGN KEY ("scopeId", "scheduleId") REFERENCES "MarketingSchedule"("scopeId", id) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- A note to a person before one date of one event. It never starts, approves or changes a campaign.
CREATE TABLE "MarketingReminder" (
    id TEXT NOT NULL PRIMARY KEY,
    "scopeId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "occurrenceOn" DATE NOT NULL,
    kind "MarketingReminderKind" NOT NULL,
    "daysBefore" INTEGER NOT NULL,
    "dueAt" TIMESTAMPTZ(3) NOT NULL,
    status "MarketingReminderStatus" NOT NULL DEFAULT 'PENDING',
    "closedAt" TIMESTAMPTZ(3),
    "closedBy" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "MarketingReminder_valid" CHECK (
        "daysBefore" BETWEEN 0 AND 90 AND ((status = 'PENDING') = ("closedAt" IS NULL)) AND (status <> 'CANCELLED' OR "closedBy" IS NOT NULL)
    )
);
CREATE UNIQUE INDEX "MarketingReminder_open_key" ON "MarketingReminder"("eventId", "occurrenceOn", kind, "createdBy") WHERE status = 'PENDING';
CREATE INDEX "MarketingReminder_status_dueAt_idx" ON "MarketingReminder"(status, "dueAt");
CREATE INDEX "MarketingReminder_scopeId_dueAt_idx" ON "MarketingReminder"("scopeId", "dueAt");
ALTER TABLE "MarketingReminder" ADD CONSTRAINT "MarketingReminder_scopeId_fkey"
    FOREIGN KEY ("scopeId") REFERENCES "MarketingScope"(id) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "MarketingReminder" ADD CONSTRAINT "MarketingReminder_scopeId_eventId_fkey"
    FOREIGN KEY ("scopeId", "eventId") REFERENCES "MarketingEvent"("scopeId", id) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "MarketingReminder" ADD CONSTRAINT "MarketingReminder_createdBy_fkey"
    FOREIGN KEY ("createdBy") REFERENCES "User"(id) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- The emergency stop of one company or dealer scope. Active while stoppedAt is set and resumedAt is not.
CREATE TABLE "MarketingAutomationControl" (
    "scopeId" TEXT NOT NULL PRIMARY KEY,
    "stoppedAt" TIMESTAMPTZ(3) NOT NULL,
    "stoppedBy" TEXT NOT NULL,
    reason TEXT NOT NULL,
    "resumedAt" TIMESTAMPTZ(3),
    "resumedBy" TEXT,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "MarketingAutomationControl_valid" CHECK (
        length(trim(reason)) > 0 AND (("resumedAt" IS NULL) = ("resumedBy" IS NULL)) AND ("resumedAt" IS NULL OR "resumedAt" >= "stoppedAt")
    )
);
ALTER TABLE "MarketingAutomationControl" ADD CONSTRAINT "MarketingAutomationControl_scopeId_fkey"
    FOREIGN KEY ("scopeId") REFERENCES "MarketingScope"(id) ON DELETE RESTRICT ON UPDATE RESTRICT;
COMMIT;
