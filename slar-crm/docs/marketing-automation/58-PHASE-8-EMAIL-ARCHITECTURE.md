# Phase 8 email architecture

Phase 8 adds email campaigns, recipient snapshots, dry runs, public opt-out and signed provider events. Live delivery stays closed. Nothing in this phase schedules or queues work.

## Parts

| Part | File in backend/src/marketing |
|---|---|
| Campaigns, recipients, preview, execution contract, figures | services/emails.ts |
| Provider interface, mock, SendGrid adapter | services/email-provider.ts |
| Opt-out tokens and requests | services/unsubscribe.ts |
| Signed events, provider suppressions | services/provider-events.ts |
| Server configuration and live blockers | config/email.ts |
| Routes | routes/emails.ts |

Audiences, consent, templates, rendering, approvals and audit come from Phases 6 and 7 and are reused. The renderer is unchanged, so triple braces are still refused.

## Campaign and content

An email campaign is one MarketingCampaign with one EMAIL MarketingContent. Content is written in the campaign or copied from an active template. A copy never follows later template changes.

| Stage shown | Stored state |
|---|---|
| Draft | No approval request yet |
| Pending approval | Submitted, not both parts approved |
| Approved | Campaign and content both approved |
| Rejected | Either part rejected |
| Cancelled | Campaign cancelled with a reason |

The campaign and its content are submitted together and reviewed separately in Approvals. Both need a decision by another authorized administrator. Submitted revisions are immutable (database trigger from Phase 2), so a change after submission starts from a duplicate.

An unverified event may be used in a draft but not submitted. Only an approved, unexpired offer can be linked.

## Recipient snapshot

- Preparing recipients stores one MarketingRecipient for each eligible address, with the consent record it relied on.
- Repeating the step changes nothing unless the audience, its records or their consent changed.
- Changing the audience of a draft removes the prepared recipients. Editing the audience itself makes the snapshot stale, and submission is refused until it is prepared again.
- After submission nobody can be added. Later eligibility changes can only remove people.

## Database change

Migration 20261223000000_add_marketing_provider_events was approved for this phase. It adds:

- MarketingProviderEvent: one row for each provider event, unique by provider, account and event key.
- MarketingProviderSuppression: one row for each blocked address of a provider account.
- A unique index on MarketingDelivery (scopeId, id), needed by the owner-safe foreign key.

No existing column, table, row or migration was changed. See report 64 for the checks and document 61 for the rollback strategy.

## Email page

Marketing, Email Automation: overview figures, campaign list, composer, recipient list, personal preview, dry run and a read-only setup status. The same status is in Marketing Settings. Live sending and scheduling are shown as disabled controls that say they are not available.
