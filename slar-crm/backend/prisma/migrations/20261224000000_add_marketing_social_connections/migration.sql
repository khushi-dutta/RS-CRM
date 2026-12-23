BEGIN;
-- Additive only: two new marketing tables, nullable or defaulted columns on marketing tables, and their constraints.
-- Before applying, this must return no row, or the last index cannot be created:
--   SELECT platform, "providerAccountId" FROM "MarketingSocialAccount" WHERE status = 'CONNECTED' GROUP BY 1, 2 HAVING count(*) > 1;

-- A synthetic account belongs to the mock provider. Existing rows keep the default, but they have no credential
-- from a verified sign-in, and without one no account can publish.
ALTER TABLE "MarketingSocialAccount" ADD COLUMN "isSynthetic" BOOLEAN NOT NULL DEFAULT false, ADD COLUMN "accountType" TEXT;
ALTER TABLE "MarketingSocialAccount" ADD CONSTRAINT "MarketingSocialAccount_synthetic" CHECK (
    NOT "isSynthetic" OR "providerAccountId" LIKE 'mock\_%'
);

-- The destination is part of the content, so the existing revision guard freezes it on submission.
-- The channel in the key means that an email can never have a destination account.
ALTER TABLE "MarketingContent" ADD COLUMN "socialAccountId" TEXT;
ALTER TABLE "MarketingContent" ADD CONSTRAINT "MarketingContent_scopeId_socialAccountId_channel_fkey"
    FOREIGN KEY ("scopeId", "socialAccountId", channel) REFERENCES "MarketingSocialAccount"("scopeId", id, platform) ON DELETE RESTRICT ON UPDATE RESTRICT;
CREATE INDEX "MarketingContent_socialAccountId_idx" ON "MarketingContent"("socialAccountId");

-- Progress of a publication. publishStartedAt is stored before the publishing request leaves the server.
-- Once it is set, the request is never repeated without a reconciliation.
ALTER TABLE "MarketingDelivery" ADD COLUMN "containerId" TEXT, ADD COLUMN "containerExpiresAt" TIMESTAMPTZ(3), ADD COLUMN "publishStartedAt" TIMESTAMPTZ(3);
ALTER TABLE "MarketingDelivery" ADD CONSTRAINT "MarketingDelivery_publishing" CHECK (
    (channel <> 'EMAIL' OR ("containerId" IS NULL AND "publishStartedAt" IS NULL))
    AND (channel = 'INSTAGRAM' OR "containerId" IS NULL)
    AND (("containerId" IS NULL) = ("containerExpiresAt" IS NULL))
    AND ("containerId" IS NULL OR (mode = 'DRY_RUN') = ("containerId" LIKE 'mock\_%'))
);

-- Access tokens, encrypted by the application with AES-256-GCM. The key is never stored here; keyId only names it.
CREATE TABLE "MarketingSocialCredential" (
    id TEXT NOT NULL PRIMARY KEY,
    "scopeId" TEXT NOT NULL,
    "socialAccountId" TEXT NOT NULL,
    platform "MarketingChannel" NOT NULL,
    "providerUserId" TEXT NOT NULL,
    "keyId" TEXT NOT NULL,
    nonce BYTEA NOT NULL,
    "authTag" BYTEA NOT NULL,
    ciphertext BYTEA NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "MarketingSocialCredential_sealed" CHECK (
        "keyId" ~ '^[A-Za-z0-9_-]{1,32}$' AND octet_length(nonce) = 12 AND octet_length("authTag") = 16 AND octet_length(ciphertext) > 0
        AND length("providerUserId") > 0
    )
);
CREATE UNIQUE INDEX "MarketingSocialCredential_scopeId_socialAccountId_platform_key" ON "MarketingSocialCredential"("scopeId", "socialAccountId", platform);
CREATE UNIQUE INDEX "MarketingSocialCredential_keyId_nonce_key" ON "MarketingSocialCredential"("keyId", nonce);
CREATE INDEX "MarketingSocialCredential_providerUserId_idx" ON "MarketingSocialCredential"("providerUserId");
ALTER TABLE "MarketingSocialCredential" ADD CONSTRAINT "MarketingSocialCredential_scopeId_socialAccountId_platform_fkey"
    FOREIGN KEY ("scopeId", "socialAccountId", platform) REFERENCES "MarketingSocialAccount"("scopeId", id, platform) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- One sign-in attempt. Only a hash of the state is stored. The encrypted part holds the provider's answer
-- between the sign-in and the choice of accounts, and is removed when the attempt ends.
CREATE TABLE "MarketingOAuthAttempt" (
    id TEXT NOT NULL PRIMARY KEY,
    "scopeId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    provider TEXT NOT NULL,
    "stateHash" TEXT NOT NULL,
    "redirectUri" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "consumedAt" TIMESTAMPTZ(3),
    "completedAt" TIMESTAMPTZ(3),
    "keyId" TEXT,
    nonce BYTEA,
    "authTag" BYTEA,
    ciphertext BYTEA,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MarketingOAuthAttempt_valid" CHECK (
        provider IN ('MOCK','META') AND "stateHash" ~ '^[0-9a-f]{64}$' AND length("redirectUri") > 0
        AND "expiresAt" > "createdAt" AND ("completedAt" IS NULL OR "consumedAt" IS NOT NULL)
        AND num_nonnulls("keyId", nonce, "authTag", ciphertext) IN (0, 4)
        AND (ciphertext IS NULL OR ("consumedAt" IS NOT NULL AND "completedAt" IS NULL AND "keyId" ~ '^[A-Za-z0-9_-]{1,32}$'
            AND octet_length(nonce) = 12 AND octet_length("authTag") = 16))
    )
);
CREATE UNIQUE INDEX "MarketingOAuthAttempt_stateHash_key" ON "MarketingOAuthAttempt"("stateHash");
CREATE INDEX "MarketingOAuthAttempt_scopeId_userId_expiresAt_idx" ON "MarketingOAuthAttempt"("scopeId", "userId", "expiresAt");
ALTER TABLE "MarketingOAuthAttempt" ADD CONSTRAINT "MarketingOAuthAttempt_scopeId_fkey"
    FOREIGN KEY ("scopeId") REFERENCES "MarketingScope"(id) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "MarketingOAuthAttempt" ADD CONSTRAINT "MarketingOAuthAttempt_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"(id) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- A Page or Instagram account is connected in one company or dealer scope at a time.
-- Mock account numbers contain their scope, so they never collide.
CREATE UNIQUE INDEX "MarketingSocialAccount_connected_owner_key" ON "MarketingSocialAccount"(platform, "providerAccountId") WHERE status = 'CONNECTED';

-- Whatever the application does, a synthetic account cannot have a live delivery.
CREATE FUNCTION marketing_guard_live_social() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "MarketingSocialAccount" a WHERE a.id = NEW."socialAccountId"
             AND (a."isSynthetic" OR a."providerAccountId" LIKE 'mock\_%')) THEN
    RAISE EXCEPTION 'Synthetic account in a live delivery' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER marketing_delivery_live_social BEFORE INSERT OR UPDATE ON "MarketingDelivery"
FOR EACH ROW WHEN (NEW.mode = 'LIVE' AND NEW."socialAccountId" IS NOT NULL) EXECUTE FUNCTION marketing_guard_live_social();
COMMIT;
