import type { Mailer, MailMessage } from './mailer.js';

/** Keeps sent messages in memory. Used by the test suite to capture outgoing email. */
export class MemoryMailer implements Mailer {
  readonly messages: MailMessage[] = [];

  send(message: MailMessage): Promise<void> {
    this.messages.push(message);
    return Promise.resolve();
  }

  /** Messages sent to an address, oldest first. */
  to(address: string): MailMessage[] {
    return this.messages.filter((message) => message.to === address);
  }

  clear(): void {
    this.messages.length = 0;
  }
}
