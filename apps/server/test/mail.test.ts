import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { createMailer, MemoryMailer } from '../src/mail/index.js';
import { DevLinkMailer } from '../src/mail/dev-links.js';
import { verificationEmail } from '../src/mail/templates.js';

const link = 'http://localhost:5273/verify-email?token=abc_-123';
const message = verificationEmail({ to: 'a@example.com', username: 'a', link });
const env = { DATABASE_URL: 'postgres://x', REDIS_URL: 'redis://x' };

describe('development mail links', () => {
  it('prints the link and still sends the email', async () => {
    const lines: string[] = [];
    const inner = new MemoryMailer();
    await new DevLinkMailer(inner, (line) => lines.push(line)).send(message);
    expect(lines.join('\n').split(/\s+/)).toContain(link);
    expect(inner.to('a@example.com')).toHaveLength(1);
  });

  it('prints the link even when no mail server is running', async () => {
    const lines: string[] = [];
    const down = { send: () => Promise.reject(new Error('ECONNREFUSED')) };
    const mailer = new DevLinkMailer(down, (line) => lines.push(line));
    await expect(mailer.send(message)).rejects.toThrow('ECONNREFUSED');
    expect(lines.join('\n')).toContain(link);
  });

  it('is used in development and never in production or tests', () => {
    const mailer = (NODE_ENV: string) => {
      const config = loadConfig({ ...env, NODE_ENV });
      return createMailer(config.mail, config.env);
    };
    expect(mailer('development')).toBeInstanceOf(DevLinkMailer);
    expect(mailer('production')).not.toBeInstanceOf(DevLinkMailer);
    expect(mailer('test')).not.toBeInstanceOf(DevLinkMailer);
  });
});
