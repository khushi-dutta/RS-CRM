import { MailDataRequired, MailService } from '@sendgrid/mail';
import { emailConfig, liveBlockers } from '../config/email';

export type EmailMessage = {
  // The only correlation value sent to a provider. It carries no personal information.
  deliveryId: string; to: string; subject: string; html: string; text: string;
  from: { email: string; name: string }; replyTo: string | null; headers: Record<string, string>;
};
// REJECTED means the provider certainly did not take the message. Anything unclear is UNCERTAIN.
export type EmailOutcome = { outcome: 'ACCEPTED'; messageId: string | null } | { outcome: 'REJECTED' | 'UNCERTAIN'; code: string };
export interface EmailProvider { readonly name: 'MOCK' | 'SENDGRID'; send(message: EmailMessage): Promise<EmailOutcome> }

// Keeps messages in memory and never opens a connection.
export class MockEmailProvider implements EmailProvider {
  readonly name = 'MOCK';
  readonly sent: EmailMessage[] = [];
  constructor(private readonly respond: (message: EmailMessage) => EmailOutcome | Promise<EmailOutcome> =
    message => ({ outcome: 'ACCEPTED', messageId: 'mock-' + message.deliveryId })) {}
  async send(message: EmailMessage) { this.sent.push(message); return this.respond(message); }
}

type Transport = (data: MailDataRequired) => Promise<[{ statusCode: number; headers?: unknown }, unknown]>;
// A separate client, so the key and settings of the existing notification service stay untouched.
const network: Transport = data => {
  const client = new MailService();
  client.setApiKey(emailConfig().apiKey ?? '');
  client.setTimeout(15000);
  return client.send(data) as ReturnType<Transport>;
};

export class SendGridEmailProvider implements EmailProvider {
  readonly name = 'SENDGRID';
  constructor(private readonly transport: Transport = network) {}
  async send(m: EmailMessage): Promise<EmailOutcome> {
    if (liveBlockers().length) return { outcome: 'REJECTED', code: 'LIVE_DISABLED' };
    try {
      const [response] = await this.transport({
        to: m.to, from: m.from, ...(m.replyTo ? { replyTo: m.replyTo } : {}), subject: m.subject, headers: m.headers,
        content: [{ type: 'text/plain', value: m.text }, { type: 'text/html', value: m.html }],
        customArgs: { delivery_id: m.deliveryId },
        // Our own unsubscribe link is used, and recipients are not tracked.
        trackingSettings: { clickTracking: { enable: false, enableText: false }, openTracking: { enable: false },
          subscriptionTracking: { enable: false }, ganalytics: { enable: false } },
      });
      if (response?.statusCode !== 202) return { outcome: 'UNCERTAIN', code: 'UNEXPECTED_STATUS' };
      const id: unknown = (response.headers as Record<string, unknown> | undefined)?.['x-message-id'];
      return { outcome: 'ACCEPTED', messageId: typeof id === 'string' && /^[\w.-]{1,200}$/.test(id) ? id : null };
    } catch (error) {
      // The provider's error text can contain addresses, so only a status class is kept.
      const status = Number((error as { code?: unknown } | null)?.code);
      if (status === 429) return { outcome: 'REJECTED', code: 'RATE_LIMITED' };
      if (status === 401 || status === 403) return { outcome: 'REJECTED', code: 'PROVIDER_DENIED' };
      if (status >= 400 && status < 500 && status !== 408) return { outcome: 'REJECTED', code: 'PROVIDER_REFUSED' };
      return { outcome: 'UNCERTAIN', code: status >= 500 ? 'PROVIDER_ERROR' : 'NO_RESPONSE' };
    }
  }
}
