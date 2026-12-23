import { email } from '../validation/common';
import { safeUrl } from '../services/template-renderer';
import { marketingFlags } from './feature-flags';

export const accountPattern = /^[A-Za-z0-9_-]{3,64}$/;
const address = (value?: string) => { const v = email.safeParse(value); return v.success ? v.data : null; };
const line = (value?: string) => value && value.trim().length <= 120 && !/\p{Cc}/u.test(value) ? value.trim() || null : null;
const url = (value?: string) => value && safeUrl(value) ? value.replace(/\/+$/, '') : null;
const secret = (value?: string) => value && value.length >= 32 ? value : null;

// Server configuration only. An invalid value counts as missing.
export function emailConfig(env: NodeJS.ProcessEnv = process.env) {
  // "account:base64 public key" pairs. An account stays listed after a change of the sending account,
  // because its events for earlier messages still arrive.
  const webhookKeys = new Map<string, string>();
  for (const pair of (env.MARKETING_SENDGRID_WEBHOOK_KEYS ?? '').split(',')) {
    const at = pair.indexOf(':');
    const account = pair.slice(0, at).trim();
    if (at > 0 && accountPattern.test(account) && pair.length > at + 1) webhookKeys.set(account, pair.slice(at + 1).trim());
  }
  const account = env.MARKETING_SENDGRID_ACCOUNT_ID ?? '';
  return {
    apiKey: env.MARKETING_SENDGRID_API_KEY || null,
    // Names the SendGrid account or subuser whose reputation and suppressions are shared.
    accountKey: accountPattern.test(account) ? account : null,
    sender: address(env.MARKETING_SENDER_EMAIL), senderName: line(env.MARKETING_SENDER_NAME), replyTo: address(env.MARKETING_REPLY_TO),
    unsubscribeSecret: secret(env.MARKETING_UNSUBSCRIBE_SECRET),
    previousSecrets: (env.MARKETING_UNSUBSCRIBE_PREVIOUS_SECRETS ?? '').split(',').filter(v => secret(v)),
    apiUrl: url(env.MARKETING_PUBLIC_API_URL), appUrl: url(env.MARKETING_PUBLIC_APP_URL), webhookKeys,
  };
}

// Every reason that live delivery is impossible. An empty list is necessary but not sufficient:
// the caller also needs MARKETING_PUBLISH, which no role holds.
export function liveBlockers(env: NodeJS.ProcessEnv = process.env) {
  const flags = marketingFlags(env);
  const c = emailConfig(env);
  return ([
    ['MARKETING_DISABLED', flags.enabled], ['EMAIL_DISABLED', flags.requested.email], ['DRY_RUN', !flags.dryRun],
    ['PROVIDER_KEY', c.apiKey], ['PROVIDER_ACCOUNT', c.accountKey], ['SENDER_ADDRESS', c.sender], ['SENDER_NAME', c.senderName],
    ['UNSUBSCRIBE', c.unsubscribeSecret && c.apiUrl && c.appUrl], ['WEBHOOK', c.accountKey && c.webhookKeys.has(c.accountKey)],
  ] as const).filter(([, ok]) => !ok).map(([code]) => code);
}
