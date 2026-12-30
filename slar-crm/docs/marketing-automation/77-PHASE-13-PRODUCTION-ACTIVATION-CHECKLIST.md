# Phase 13 production activation checklist

Phase 13 requires explicit authorization and resolution of the Phase 12 release blockers. Current execution gates support simulations. Set production flags and use live credentials only after the production execution path has been implemented and verified under a separately approved scope.

## Production infrastructure and change control

- [ ] Approve the exact release commit, change window, accountable operator and rollback owner. Close the security and verification items in the Phase 12 report, and pass the combined gates again on the resulting release.
- [ ] Serve the built frontend through the production web server and use HTTPS for API, redirect and webhook endpoints. Confirm frontend API, CORS, cookies, Socket.IO and trusted proxy settings with the real topology.
- [ ] Provision supported PostgreSQL and Redis versions. Use authenticated, isolated queues with dedicated credentials, a unique prefix, persistence and a no-eviction policy. Confirm worker and database permissions, connectivity, time synchronization and storage limits.
- [ ] Rehearse database and Redis recovery and the disable, stop, reconcile and resume procedure. Agree on recovery targets, back up before roll-out and protect backups with access controls and encryption.
- [ ] Store JWT keys, provider credentials, webhook signing material and Marketing encryption keys in the approved secrets manager. Rehearse key rotation without exposing secret values in logs or source control. Configure monitoring and alerting for queue age, failures, retries, uncertain outcomes, webhook rejections, bounces, complaints and emergency stops.
- [ ] Limit administrative access. Confirm company and dealer boundaries, `MARKETING_SCHEDULE` and `MARKETING_PUBLISH`, independent review, approval binding, and scoped emergency-stop authorization. Plan how operators review and reconcile uncertain results before allowing retries.

## Meta

- [ ] Register the approved developer app and securely provision the app ID and secret. Select a currently supported Graph API version, register the exact HTTPS OAuth redirect URLs and confirm account and Page eligibility.
- [ ] Verify Facebook Page and Instagram professional account permissions against the chosen API and use case. Complete applicable app review, permission access and business verification. Confirm approval and token scopes with business owners.
- [ ] Confirm encrypted token storage, token expiry and renewal, revocation and reconnection procedures. Configure and verify the webhook callback, authenticity checks and expected subscriptions.
- [ ] With authorization, use an explicitly approved test Page and account to verify controlled manual and scheduled publications, evidence capture, cancellation and uncertain outcomes. [Meta Graph API versions](https://developers.facebook.com/docs/graph-api/changelog/versions)

## SendGrid

- [ ] Configure the approved sender account, verified sender identity or authenticated domain, least-privilege API key and rotation. Verify SPF and DKIM and review the applicable DMARC policy.
- [ ] Configure and verify signed event webhooks. Confirm provider suppression, unsubscribes, handling of bounces and complaints, idempotency and the distinction between provider acceptance and confirmed delivery.
- [ ] Obtain consent and legal review before sending. With authorization, use a small opt-in test list and confirm the controlled email delivery and unsubscribe workflow. [SendGrid onboarding](https://static1.twilio.com/docs/sendgrid/onboarding/email-api/build-and-test-your-application) · [Domain authentication](https://www.twilio.com/docs/sendgrid/api-reference/domain-authentication/authenticate-a-domain) · [DMARC](https://www.twilio.com/docs/sendgrid/ui/sending-email/dmarc)

## OpenRouter

- [ ] Approve the API key, model and provider policy. Review retention, logging, data collection and processing jurisdictions. Keep customer PII, provider credentials and employee notes out of prompts and logs.
- [ ] Set provider and application spending and rate limits. Confirm timeout handling, manual fallback, output validation and human review. With authorization, run one controlled generation using synthetic input. Confirm that generation creates draft text only. [Provider privacy](https://www.openrouter.ai/docs/guides/privacy/provider-logging) · [Data collection](https://www.openrouter.ai/docs/guides/privacy/data-collection) · [Rate limits](https://openrouter.ai/docs/api_reference/limits)

## Business, legal and operational sign-off

- [ ] Have qualified reviewers confirm recipient consent, unsubscribe practices, privacy and marketing obligations, provider terms, approved promotional claims, access restrictions, retention and deletion policies.
- [ ] Identify the owners for campaign approval, consent records, claims verification, provider accounts and support. Document incident escalation and the response to an incorrect send, publish or data disclosure.
- [ ] Approve separately controlled provider tests and a limited rollout. Confirm that each control works before widening access. Review results and approve production activation separately.
