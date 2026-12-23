# Email delivery and idempotency

## Provider interface

A provider has a name and one method, send(message). It returns one outcome:

| Outcome | Meaning | Stored live state |
|---|---|---|
| ACCEPTED | The provider took the message. This is not delivery | PROVIDER_ACCEPTED |
| REJECTED | The provider clearly refused it | FAILED |
| UNCERTAIN | Timeout, dropped connection, HTTP 408 or 5xx, or an unexpected answer | UNCERTAIN |

MockEmailProvider keeps messages in memory and never opens a connection. SendGridEmailProvider uses its own client instance, separate from the existing invoice mail. It refuses every message while any live blocker exists, sets no tracking, and sends only the delivery identifier as metadata.

## Checks before every attempt

Each recipient has its own serializable transaction, which locks the campaign and the delivery and checks:

1. Email switch and mode.
2. Access and scope of the signed-in user.
3. Approval of the exact campaign and content revisions, and that the reviewer is still authorized.
4. A verified event, an approved and unexpired offer, and a current snapshot.
5. That the delivery was never attempted.
6. That the CRM record still belongs to the scope.
7. Consent in the scope and provider suppressions of the configured account.
8. A value for every variable and, for live messages, a working opt-out link.

Any failure stops the attempt. Opt-outs between preparation and execution are recorded as excluded with the reason.

## Repeats

- A delivery is unique for one content revision, recipient and mode. Repeating a run adds nothing.
- Only a PENDING delivery without an attempt can be taken. The claim is stored before a live provider is called.
- A crash after the claim can lose a message but cannot repeat it. The row stays PROCESSING and needs a person.
- Uncertain outcomes are never retried automatically. A later signed event can resolve them.

This is at most one attempt for each delivery record. It is not a claim of exactly-once delivery: SendGrid offers no idempotency key, and a provider can itself deliver a message twice.

## Dry run

A dry run uses the same checks and the mock provider. It needs MARKETING_EMAIL_ENABLED=true and MARKETING_DRY_RUN=true. Rows have mode DRY_RUN and never a provider identifier; the database refuses provider states for them. A passed check is stored as PROCESSING with a completion time and shown as "Checks passed". Simulated and live figures are separate everywhere.

One request handles up to 25 people. There is one dry run for each recipient and content revision; a duplicate campaign can be simulated again.

## Contract for Phase 10

startExecution(ctx, id, version, mode) creates the deliveries, and attemptDelivery(run, deliveryId, provider) makes one attempt. A queue worker should call them with a real user or an approved service identity. Before live use, Phase 10 needs:

- A durable queue. Redis is not installed here, and the in-process fallback loses jobs on restart, so it must not carry live messages.
- A decision on who receives MARKETING_PUBLISH. No role has it now.
- Provider rate limits, a stop control, and a review list for PROCESSING and UNCERTAIN rows.
- Yearly repeats of fixed annual events. The event selector uses the stored first date, so a repeated year must be handled before schedules are built from events.
