# SendGrid configuration and webhooks

Everything here was developed with a mock provider and synthetic keys. No SendGrid account was contacted.

## Settings

| Variable | Use |
|---|---|
| MARKETING_SENDGRID_API_KEY | Separate key for marketing, with mail send permission only |
| MARKETING_SENDGRID_ACCOUNT_ID | Own short name for the account or subuser, 3 to 64 letters, digits, - or _ |
| MARKETING_SENDGRID_WEBHOOK_KEYS | account:public key pairs, separated by commas |
| MARKETING_SENDER_EMAIL, MARKETING_SENDER_NAME, MARKETING_REPLY_TO | Sender |
| MARKETING_UNSUBSCRIBE_SECRET, MARKETING_UNSUBSCRIBE_PREVIOUS_SECRETS | Keys for opt-out links, at least 32 characters |
| MARKETING_PUBLIC_API_URL, MARKETING_PUBLIC_APP_URL | Public https addresses |
| MARKETING_COMPANY_NAME, MARKETING_CONTACT_NUMBER, MARKETING_WEBSITE_URL, MARKETING_BOOKING_URL | Company-scope variables. Dealer scopes use the dealer record |

Keep all of them out of the repository. The setup status shows only whether a value is present. It does not test a value or prove that the sender is verified.

Keep the account name stable. A new name means a separate reputation, so earlier suppressions no longer apply.

## Signed events

Address: POST /api/marketing/webhooks/sendgrid/ACCOUNT, where ACCOUNT is a name in MARKETING_SENDGRID_WEBHOOK_KEYS.

- The signature is checked with ECDSA and SHA-256 over the timestamp and the exact request bytes, before the body is read. Unsigned, altered or unknown requests get 401.
- Limits: 2 MB and 5,000 events for each request.
- sg_event_id identifies an event, so repeats and replays are counted and ignored. Correctly signed old requests are therefore harmless, and no maximum age is applied because the provider retries late.
- An event must name a live delivery of the same account and the same address. Everything else is ignored, including events of other mail sent through the account.
- A database error returns 500 without saving anything, so the provider's repeat works.

## Existing webhook

The existing /api/webhooks SendGrid route was not changed. It checks an HMAC, while SendGrid signs with ECDSA, so genuine signed events would fail there. This is an existing finding outside Phase 8 and needs a separate decision.

## Before live delivery

1. A durable queue with Redis, monitoring and a stop control (Phase 10).
2. A decision on who receives MARKETING_PUBLISH.
3. A verified sender domain. DKIM must cover both List-Unsubscribe headers.
4. The signed event webhook switched on and tested with the real account.
5. Public https addresses, and a check that the reverse proxy keeps request bodies unchanged.
6. A higher or separate limit for the public routes. They share the limit of 100 requests a minute per address, and provider events arrive from few addresses.
7. Access logs that do not keep one-click tokens.
8. A legal review of consent wording and of the postal address or other sender details that the law requires in each message.
9. A trial with internal addresses.
