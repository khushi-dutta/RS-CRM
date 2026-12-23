# Social account authorization and security

No real account was connected and no authenticated request was sent to Meta. The Meta adapter was tested only with a replaced transport.

## Meta contract

Graph API v27.0, the current version on 23 December 2026 according to the [changelog](https://developers.facebook.com/docs/graph-api/changelog). The version is a constant in config/social.ts and must be reviewed before live use.

| Step | Request | Source |
|---|---|---|
| Sign-in | https://www.facebook.com/v27.0/dialog/oauth with state | [Manual login flow](https://developers.facebook.com/docs/facebook-login/guides/advanced/manual-flow/) |
| Code exchange | GET oauth/access_token on the server | Same page |
| Long-lived token | grant_type=fb_exchange_token, about 60 days | [Long-lived tokens](https://developers.facebook.com/docs/facebook-login/guides/access-tokens/get-long-lived/) |
| Token check | debug_token: app, validity, permissions, end dates | [debug_token](https://developers.facebook.com/docs/graph-api/reference/v27.0/debug_token) |
| Pages and linked Instagram accounts | me/accounts with tasks and instagram_business_account | [Pages API](https://developers.facebook.com/docs/pages-api/getting-started/), [Instagram with Facebook Login](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login/get-started/) |
| Request proof | appsecret_proof | [Secure requests](https://developers.facebook.com/docs/graph-api/guides/secure-requests/) |

| Platform | Permissions | Other conditions |
|---|---|---|
| Facebook Page | pages_show_list, pages_read_engagement, pages_manage_posts | The person has the task CREATE_CONTENT on the Page |
| Instagram | instagram_basic, instagram_content_publish, pages_read_engagement, pages_show_list | Business or Creator account linked to a Page |

PKCE is not documented for this flow, so it is not used. State, exact redirect address, server-side secret and token check protect the exchange. Not confirmed in the pages that were read: sending the token in the Authorization header, and whether the Pages guide's additional engagement permissions are needed. Both must be checked at the first approved live verification.

## Sign-in attempts

- The state has 256 random bits. Only its SHA-256 hash is stored.
- An attempt belongs to one signed-in person, one scope, one provider and one redirect address, and ends after 10 minutes.
- It is used up in one conditional update before the provider is asked. A repeated, late, foreign or simultaneous answer finds nothing.
- The answer is posted by the signed-in browser. The page removes state and code from the address at once.
- The provider's answer is kept encrypted until accounts are chosen. The browser can choose only accounts from that answer and never supplies a token.
- An account without a required permission cannot be chosen.
- One Page or Instagram account can be connected in only one company or dealer scope at a time. A unique index enforces this for simultaneous requests too.

## Credentials

- AES-256-GCM from Node's crypto module, with a random 12-byte nonce for each value and a 16-byte tag. The pair of key name and nonce is unique in the database.
- The credential number, scope, account, platform and provider account are authenticated with the text. A value copied to another row does not open.
- Keys are only in MARKETING_SOCIAL_ENCRYPTION_KEYS, never in the database. A missing or malformed entry makes the whole setting invalid, and then nothing can be connected.
- No API answer, audit record or log contains a token, state, code or provider payload.

**Key rotation**

1. Create a key: 32 random bytes in base64, with a new name.
2. Put it first in the list, keep the old key after it, and restart every API process.
3. Run rotateCredentials() from services/social-accounts.ts as an operator. It has no API address. Repeat until remaining is 0.
4. Remove the old key and restart.

If a key was exposed, also withdraw the tokens at Meta and connect again, because encryption with a new key does not make a copied token invalid. A lost key cannot be recovered: disconnect and connect again.

## Account states

| State | Meaning |
|---|---|
| Connected for simulation | Synthetic account of the mock provider. Always labelled synthetic |
| Connected | Real account with a credential from a completed sign-in |
| Expired | The access end date passed, or Meta refused the token |
| Disconnected | Ended here. The credential is deleted, posts, approvals and results stay |
| Access withdrawn | Meta reported that the person removed the app |
| Not verified | A row without a completed sign-in. It can never publish |

The end date is the end of access to the person's data, because a long-lived Page token has no end date of its own. There is no automatic renewal. The person connects again.

Disconnecting does not call Meta. [Removing the permission](https://developers.facebook.com/docs/facebook-login/guides/permissions/request-revoke/) ends the app for that person completely, including accounts connected elsewhere. The person removes the app in their Facebook settings.

## Webhook

GET and POST /api/marketing/webhooks/meta. The address confirmation needs the configured token. Notices need a valid [X-Hub-Signature-256](https://developers.facebook.com/docs/graph-api/webhooks/getting-started/) over the raw body and are limited to 256 KB. Only the [permissions](https://developers.facebook.com/docs/graph-api/webhooks/reference/permissions/) notice with the value disconnected has an effect: it ends real connections of that person made before the notice. Notices never publish or connect anything.

Meta documents no sample of this notice and does not name the unit of its time. Seconds are assumed, and a time in the future is ignored. This must be confirmed with Meta's test tool before live use.

## Before live use

- Meta app with exact redirect address and strict matching, [App Review](https://developers.facebook.com/docs/graph-api/overview/access-levels/) with Advanced Access, [Business Verification](https://developers.facebook.com/docs/development/release/business-verification/) and the yearly Data Use Checkup.
- Privacy policy and the [data deletion callback](https://developers.facebook.com/docs/development/create-an-app/app-dashboard/data-deletion-callback/). The callback is not built.
- Keys in the production secret store, a new pair for each environment.
- A decision about who receives MARKETING_MANAGE_ACCOUNTS and MARKETING_PUBLISH. No role has them now.
- HTTPS, and access logs that leave out query strings.
