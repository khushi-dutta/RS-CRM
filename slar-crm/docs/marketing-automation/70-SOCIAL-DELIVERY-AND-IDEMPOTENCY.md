# Social delivery and idempotency

This is at most one publishing request for each approved post, not exactly-once publishing. Meta documents no idempotency key.

## Steps

1. startPublication stores one MarketingDelivery for mode, content revision and account. A unique key makes repeated and simultaneous calls return the same record.
2. Each step locks the record and checks again: switches, permission, both approvals, revision, offer dates, event, account state, picture and text.
3. For Facebook and for the last Instagram step, publishStartedAt is stored before the request leaves the server. While it is set, no caller can take the step again.
4. The answer is stored in its own transaction, which repeats after a database conflict.

Instagram has two more steps before publication: the container number and its 24-hour end are stored, then its state is asked. A container that is still processing is continued by a later call. An unused container is not a post, so its preparation may be repeated after two minutes without an answer.

## Results

| Situation | Stored | Another attempt |
|---|---|---|
| Returned post number | PUBLISHED | Never |
| Clear refusal | FAILED with reason | Only through a copy with new approvals |
| Timeout, lost connection, server error or no post number during publishing | UNCERTAIN | Not before reconciliation |
| Server stopped during publishing | Shown as unclear after two minutes | Not before reconciliation |
| Account disconnected or post cancelled before publishing | CANCELLED | Never |

**Reconciliation** only asks and never publishes. For Instagram, a container in state PUBLISHED proves success and EXPIRED proves that nothing was published. Facebook documents no equivalent, so a person must check the Page. There is no address or button for this yet.

## Simulation and live

They have separate modes, keys and totals. A passed simulation is stored as completed without a provider number, never as published. The database refuses a live delivery to a synthetic account and a real container number on a simulation. Each approved post has one simulation.

## Live conditions

All of these are needed: marketing on, social on, dry run off, app, redirect address, encryption key, webhook token, the permission MARKETING_PUBLISH, a real account with a stored credential, and two current approvals. No role has the permission, no address starts a live publication, and nothing calls it.

## Contract for Phase 10

| Subject | Requirement |
|---|---|
| Queue | A durable queue with Redis. There is no replacement in this phase |
| Job input | scopeId, deliveryId and the person or service that acts. Never text, token or address |
| Worker step | Call advance once. Schedule the next call while a container is processing |
| Safe retry | Only steps before publishStartedAt. Never repeat a job because it timed out |
| Unclear results | Reconcile, then a person decides. Report them |
| Token | Checked immediately before publishing. Warn before the end date |
| Cancellation | Possible until publishStartedAt. A global stop control is needed |
| Schedule | Time zone, offer end, event date and account state are checked at run time |
| Limits | Ask Meta for the remaining Instagram posts, and space requests |
