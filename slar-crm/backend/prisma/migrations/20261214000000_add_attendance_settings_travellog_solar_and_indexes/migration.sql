-- Sync missing tables, columns, enums, and Phase 6 performance indexes onto fresh installs
-- (Safe/idempotent where supported so both fresh databases and prior db-push databases can migrate cleanly)

-- CreateEnum
DO $$ BEGIN
  CREATE TYPE "TravelLogStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- AlterTable: User.monthlySalary & AIVoiceCall metadata
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "monthlySalary" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "AIVoiceCall" ADD COLUMN IF NOT EXISTS "conversationLogs" JSONB;
ALTER TABLE "AIVoiceCall" ADD COLUMN IF NOT EXISTS "sessionId" TEXT;

-- CreateTable: DailyAttendance
CREATE TABLE IF NOT EXISTS "DailyAttendance" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" VARCHAR(10) NOT NULL,
    "status" TEXT NOT NULL,
    "checkInAt" TIMESTAMP(3),
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "locationType" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DailyAttendance_pkey" PRIMARY KEY ("id")
);

-- CreateTable: Holiday
CREATE TABLE IF NOT EXISTS "Holiday" (
    "id" TEXT NOT NULL,
    "date" VARCHAR(10) NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Holiday_pkey" PRIMARY KEY ("id")
);

-- CreateTable: SystemSetting
CREATE TABLE IF NOT EXISTS "SystemSetting" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedBy" TEXT,

    CONSTRAINT "SystemSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable: TravelLog
CREATE TABLE IF NOT EXISTS "TravelLog" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "totalDistanceKm" DOUBLE PRECISION NOT NULL,
    "petrolAmount" DOUBLE PRECISION NOT NULL,
    "status" "TravelLogStatus" NOT NULL DEFAULT 'PENDING',
    "routeDetails" JSONB NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TravelLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable: SolarProject
CREATE TABLE IF NOT EXISTS "SolarProject" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "designData" JSONB NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SolarProject_pkey" PRIMARY KEY ("id")
);

-- CreateIndex (Missing tables + Phase 6 query indexes)
CREATE INDEX IF NOT EXISTS "RawLead_phone_idx" ON "RawLead"("phone");
CREATE INDEX IF NOT EXISTS "Lead_phone_idx" ON "Lead"("phone");
CREATE INDEX IF NOT EXISTS "Visit_scheduledAt_idx" ON "Visit"("scheduledAt");
CREATE INDEX IF NOT EXISTS "Customer_phone_idx" ON "Customer"("phone");
CREATE INDEX IF NOT EXISTS "Payment_paymentDate_idx" ON "Payment"("paymentDate");
CREATE INDEX IF NOT EXISTS "Notification_userId_isRead_createdAt_idx" ON "Notification"("userId", "isRead", "createdAt");
CREATE INDEX IF NOT EXISTS "DailyAttendance_userId_idx" ON "DailyAttendance"("userId");
CREATE INDEX IF NOT EXISTS "DailyAttendance_date_idx" ON "DailyAttendance"("date");
CREATE UNIQUE INDEX IF NOT EXISTS "DailyAttendance_userId_date_key" ON "DailyAttendance"("userId", "date");
CREATE UNIQUE INDEX IF NOT EXISTS "Holiday_date_key" ON "Holiday"("date");
CREATE UNIQUE INDEX IF NOT EXISTS "SystemSetting_key_key" ON "SystemSetting"("key");
CREATE INDEX IF NOT EXISTS "TravelLog_userId_idx" ON "TravelLog"("userId");
CREATE INDEX IF NOT EXISTS "TravelLog_date_idx" ON "TravelLog"("date");
CREATE INDEX IF NOT EXISTS "TravelLog_status_idx" ON "TravelLog"("status");
CREATE INDEX IF NOT EXISTS "SolarProject_createdById_idx" ON "SolarProject"("createdById");

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "DailyAttendance" ADD CONSTRAINT "DailyAttendance_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "TravelLog" ADD CONSTRAINT "TravelLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "SolarProject" ADD CONSTRAINT "SolarProject_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
