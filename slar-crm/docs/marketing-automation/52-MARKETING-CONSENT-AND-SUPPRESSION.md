# Marketing consent and suppression

Code: backend/src/marketing/services/consent-records.ts. Eligibility still comes only from the existing evaluateConsent guard.

## Rules

- Only a current GRANTED record makes an address eligible. Missing, unknown, withdrawn, unsubscribed and suppressed addresses are excluded.
- A CRM record, purchase or conversation is not consent. Nothing is granted automatically, and there is no bulk opt-in.
- A decision covers one address, one owner and the email channel. A company grant never helps a dealer, or the reverse.
- The server sets the actor and the times. Client timestamps, proof metadata and identities are refused.
- Every decision needs a source and at least 10 characters of evidence.

## Decisions

| Operation | Allowed from | Result |
|---|---|---|
| GRANT | No record, UNKNOWN, WITHDRAWN | GRANTED |
| WITHDRAW | No record, UNKNOWN, GRANTED | WITHDRAWN |
| UNSUBSCRIBE | Any state without an earlier opt-out. WITHDRAWN is also allowed | UNSUBSCRIBED, or SUPPRESSED with the opt-out remembered |
| SUPPRESS | Any state that is not suppressed | SUPPRESSED |
| RELEASE | SUPPRESSED | UNSUBSCRIBED if the person had opted out, otherwise UNKNOWN |

The more restrictive state always wins. An unsubscribe cannot be reversed here, because a manual note cannot replace the person's own renewed opt-in. Releasing a suppression never restores an earlier grant.

## Evidence

MarketingConsent has one source column and no history table. The source is stored as MANUAL:SOURCE. The auditMetadata JSON holds the marker MANUAL_ASSERTION and every decision with its source, evidence, actor and time. The page states that manual evidence has not been verified independently. No verified state exists until a trusted source is built.

The history lives in the consent row, so it is as durable as that row and is not append-only at database level. Each change is also written to MarketingAuditLog in the same transaction, without the address or evidence. If the audit write fails, the decision is rolled back.

Evidence is plain text shown as text. The form asks administrators not to enter identity numbers.

## Not included

Public unsubscribe links, provider bounce and complaint events, imports and double opt-in. An unsubscribe link and automatic suppression are needed before any real email is sent.
