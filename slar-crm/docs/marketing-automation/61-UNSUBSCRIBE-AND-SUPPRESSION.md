# Unsubscribe and suppression

## Links

Every message has an opt-out link and the List-Unsubscribe headers of RFC 8058. The token is a random recipient identifier plus an HMAC-SHA-256 signature over the identifier, owner and address. It contains no address and is accepted only for opting out.

- Opening a link changes nothing, so mail scanners cannot unsubscribe anyone. The page /unsubscribe asks for confirmation and reads the token from the URL fragment, which browsers do not send to servers.
- Mail programs use the one-click POST address. It answers without a redirect, cookie or session.
- Links do not expire. After a key change, keep the old key in MARKETING_UNSUBSCRIBE_PREVIOUS_SECRETS so earlier links still work.
- Repeating a request gives the same answer. An opt-out never restores consent, and an existing suppression stays.
- Opt-out works while marketing, email or a dealer's access is switched off.
- All invalid tokens get the same answer.

## Provider suppressions

| Event | Address blocked | Reason |
|---|---|---|
| Bounce, type bounce | Yes | HARD_BOUNCE |
| Spam report | Yes | SPAM_COMPLAINT |
| Unsubscribe, group unsubscribe | Yes | UNSUBSCRIBED |
| Dropped for a known bounce, spam report, unsubscribe or invalid address | Yes | Matching reason |
| Bounce, type blocked; deferred; other drops | No | Temporary or local failure |

A suppression belongs to the provider account named by MARKETING_SENDGRID_ACCOUNT_ID, not to SendGrid in general:

- It blocks the address in every company and dealer scope that sends through that account.
- Another independently configured account is not affected.
- Other owners see only that the address is suppressed. They do not see the reason, the source message or its owner.
- Recording or releasing consent does not lift it. There is no release function in this phase.

The event record, delivery state, provider suppression and the owner's consent are saved in one transaction. The newest event decides, whatever the order of arrival, and repeated or older events never replace a newer decision.

## Rollback without data loss

1. Set MARKETING_EMAIL_ENABLED=false, or MARKETING_ENABLED=false. Opt-out links and signed events keep working.
2. Deploy the previous application version if needed. It ignores the two new tables and the extra index.
3. Keep the tables. They hold opt-out and complaint evidence, and dropping them could allow mail to people who objected. No rollback script drops them.
4. If the previous version will send marketing email, first copy active provider suppressions into the consent records. Phase 7 has no sending function, so this does not arise when returning to Phase 7.

Removing the tables is a separate decision that needs an export, a retention check and explicit approval.
