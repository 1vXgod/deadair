import { APP_NAME } from '@deadair/shared';
import type { MailMessage } from './mailer.js';

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function layout(title: string, bodyHtml: string): string {
  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:32px 16px;background:#0f1020;font-family:Segoe UI,Helvetica,Arial,sans-serif;color:#f3eee4;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
      <tr><td align="center">
        <table role="presentation" width="100%" style="max-width:520px;background:#181a2e;border-radius:16px;padding:32px;" cellspacing="0" cellpadding="0">
          <tr><td style="font-size:22px;font-weight:800;letter-spacing:0.08em;color:#f5b841;">${APP_NAME}</td></tr>
          <tr><td style="padding-top:20px;font-size:20px;font-weight:700;">${escapeHtml(title)}</td></tr>
          <tr><td style="padding-top:12px;font-size:15px;line-height:1.6;color:#d6d1c4;">${bodyHtml}</td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
}

function button(href: string, label: string): string {
  return `<p style="padding:20px 0;"><a href="${escapeHtml(href)}" style="display:inline-block;background:#f5b841;color:#14152a;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:10px;">${escapeHtml(label)}</a></p>
<p style="font-size:13px;color:#9a97a8;">Or paste this link into your browser:<br><span style="word-break:break-all;">${escapeHtml(href)}</span></p>`;
}

export function verificationEmail(params: {
  to: string;
  username: string;
  link: string;
}): MailMessage {
  const subject = `Verify your ${APP_NAME} email`;
  return {
    to: params.to,
    subject,
    text: [
      `Hi ${params.username},`,
      '',
      `Confirm your email address for ${APP_NAME} by opening this link (valid for 24 hours):`,
      params.link,
      '',
      "If you didn't create an account, you can ignore this email.",
    ].join('\n'),
    html: layout(
      'Confirm your email',
      `<p>Hi ${escapeHtml(params.username)},</p>
<p>Confirm your email address to finish setting up your account. The link is valid for 24 hours.</p>
${button(params.link, 'Verify email')}
<p style="font-size:13px;color:#9a97a8;">If you didn't create an account, you can ignore this email.</p>`,
    ),
  };
}

export function passwordResetEmail(params: {
  to: string;
  username: string;
  link: string;
}): MailMessage {
  const subject = `Reset your ${APP_NAME} password`;
  return {
    to: params.to,
    subject,
    text: [
      `Hi ${params.username},`,
      '',
      'Someone (hopefully you) asked to reset your password. Open this link to choose a new one (valid for 1 hour):',
      params.link,
      '',
      "If you didn't ask for this, you can ignore this email; your password stays the same.",
    ].join('\n'),
    html: layout(
      'Reset your password',
      `<p>Hi ${escapeHtml(params.username)},</p>
<p>Someone (hopefully you) asked to reset your password. The link is valid for 1 hour and works once.</p>
${button(params.link, 'Choose a new password')}
<p style="font-size:13px;color:#9a97a8;">If you didn't ask for this, you can ignore this email; your password stays the same.</p>`,
    ),
  };
}
