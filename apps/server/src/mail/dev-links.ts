import type { Mailer, MailMessage } from './mailer.js';

/**
 * Development only: also prints the link of every outgoing email, because local mail stays
 * in Mailpit. The link is printed before sending, so it is there even without a mail server.
 * Never use it in production: these links sign people in or reset their password.
 */
export class DevLinkMailer implements Mailer {
  constructor(
    private readonly inner: Mailer,
    private readonly print: (line: string) => void = console.info,
  ) {}

  async send(message: MailMessage): Promise<void> {
    const link = /https?:\/\/\S+/.exec(message.text)?.[0];
    if (link) this.print(`\n[dev mail] ${message.subject} (${message.to})\n  ${link}\n`);
    await this.inner.send(message);
  }

  async close(): Promise<void> {
    await this.inner.close?.();
  }
}
