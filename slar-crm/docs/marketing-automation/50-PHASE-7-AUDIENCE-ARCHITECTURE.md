# Phase 7 audience architecture

Backend: backend/src/marketing/services/audiences.ts, with routes in routes/library.ts. Frontend: frontend/src/marketing/Audiences.tsx, library-api.ts and library-ui.tsx. The schema, migrations and dependencies are unchanged.

## Saved audiences

A saved audience stores filters, not people. Every preview reads the current CRM records of the authorized owner.

| Filter | Applies to | Stored in MarketingAudience |
|---|---|---|
| Sources | RawLead, Lead, Customer | sources |
| Raw lead status | RawLead | leadStatuses as RAW_LEAD:VALUE |
| Sales lead status | Lead | leadStatuses as LEAD:VALUE |
| Customer status | Customer | customerStatuses |
| City or six-digit pincode | All sources | locations |
| Zone name | Lead and Customer. Raw leads have no zone | locations |

The schema has one lead status column, and both lead enums contain NEW and FOLLOW_UP, so stored values carry their source. The API exposes separate fields. Different filters combine with AND, and values within one filter with OR. Location matching ignores case and is exact. A status for an unselected source is refused. An unreadable stored filter stops the preview, so it can never widen an audience.

Ownership always comes from the server context: company records have no dealer, and dealer records must carry that dealer's identifier.

An audience used by a submitted or approved campaign cannot be edited, so a reviewer's decision keeps its meaning.

**Archiving audiences is not available.** MarketingAudience has no status column. Archiving needs an approved additive migration, for example a status column that defaults to ACTIVE.

## Counts

| Request item | API field | Meaning |
|---|---|---|
| A | matched | Source records that match. bySource sums to it |
| H | missingEmail, invalidEmail | Records without a usable address |
| B | validRecords | matched minus missingEmail and invalidEmail |
| C | uniqueEmails | Distinct normalized addresses. duplicateRecords is validRecords minus uniqueEmails |
| D | eligible | Addresses with current granted consent |
| E | exclusions.MISSING, exclusions.UNKNOWN | No consent record, or state unknown |
| F | exclusions.WITHDRAWN, exclusions.UNSUBSCRIBED | Opted out |
| G | exclusions.SUPPRESSED | Blocked |

Each address has exactly one outcome, so eligible plus all exclusions equals uniqueEmails.

## Email addresses

Addresses are trimmed, lower-cased and checked with the existing marketing email rule. Dots and plus tags are kept. No mailbox is contacted, and stored CRM addresses are never changed.

## Duplicates and names

The same address in several records counts once. People are never matched by name, and CRM records are never merged. For each address:

1. The source record is chosen in the order customer, sales lead, raw lead, then newest, then identifier.
2. The name is used only when every matching record has the same name, ignoring case and spacing. Otherwise displayName is null and a later email must use a neutral greeting.

## Interface for Phase 8

- resolveAudience(ctx, { audienceId } or { filters }) returns the internal destinations and counts.
- recipientSnapshots(ctx, audienceId, campaignId) returns eligible rows shaped for MarketingRecipient, including the consent identifier.
- currentOutcomes(ctx, emails) evaluates consent again. Call it immediately before any delivery, because a stored snapshot is not permission to send.

These functions only read. Previews create no recipient, campaign or delivery. A resolution stops at 20,000 matching records and asks for narrower filters.
