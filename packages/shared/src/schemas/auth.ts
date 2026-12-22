import { z } from 'zod';
import {
  EMAIL_MAX_LENGTH,
  INVITE_CODE_MAX_LENGTH,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  RESERVED_USERNAMES,
  TOKEN_PATTERN,
  USERNAME_ALLOWED_CHARS_PATTERN,
  USERNAME_FIRST_CHAR_PATTERN,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
} from '../constants.js';
import { stringField } from './common.js';

/** Emails are trimmed and lowercased before validation and storage. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isReservedUsername(username: string): boolean {
  return RESERVED_USERNAMES.includes(username.trim().toLowerCase());
}

/** A password must not simply repeat the username or the email (or its local part). */
export function isPasswordTooSimilar(password: string, username: string, email: string): boolean {
  const candidate = password.trim().toLowerCase();
  const normalizedEmail = normalizeEmail(email);
  const localPart = normalizedEmail.split('@')[0] ?? '';
  return (
    candidate === username.trim().toLowerCase() ||
    candidate === normalizedEmail ||
    (localPart.length > 0 && candidate === localPart)
  );
}

export const emailSchema = stringField('email.required', 'email.invalid')
  .trim()
  .toLowerCase()
  .min(1, 'email.required')
  .max(EMAIL_MAX_LENGTH, 'email.tooLong')
  .pipe(z.email('email.invalid'));

export const usernameSchema = stringField('username.required', 'username.invalidChars')
  .trim()
  .min(1, 'username.required')
  .min(USERNAME_MIN_LENGTH, 'username.tooShort')
  .max(USERNAME_MAX_LENGTH, 'username.tooLong')
  .regex(USERNAME_FIRST_CHAR_PATTERN, 'username.mustStartWithLetter')
  .regex(USERNAME_ALLOWED_CHARS_PATTERN, 'username.invalidChars')
  .refine((value) => !isReservedUsername(value), 'username.reserved');

/** Rules for choosing a new password (registration and reset). */
export const newPasswordSchema = stringField('password.required', 'password.required')
  .min(1, 'password.required')
  .min(PASSWORD_MIN_LENGTH, 'password.tooShort')
  .max(PASSWORD_MAX_LENGTH, 'password.tooLong');

/** One-time tokens from email links: 32 random bytes, base64url encoded. */
export const tokenSchema = stringField('token.required', 'token.invalid')
  .trim()
  .min(1, 'token.required')
  .regex(TOKEN_PATTERN, 'token.invalid');

export const registerSchema = z
  .strictObject({
    email: emailSchema,
    username: usernameSchema,
    password: newPasswordSchema,
  })
  .refine((data) => !isPasswordTooSimilar(data.password, data.username, data.email), {
    error: 'password.tooSimilar',
    path: ['password'],
  });

/** "k7qm 4xwd" and "K7QM-4XWD" are the same invite code. */
export function normalizeInviteCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export const inviteCodeSchema = stringField('invite.required', 'invite.wrong')
  .trim()
  .min(1, 'invite.required')
  .max(INVITE_CODE_MAX_LENGTH, 'invite.wrong');

/** Signing up on a server for invited players: with its code, and without an email address. */
export const inviteRegisterSchema = z
  .strictObject({
    inviteCode: inviteCodeSchema,
    username: usernameSchema,
    password: newPasswordSchema,
  })
  .refine((data) => !isPasswordTooSimilar(data.password, data.username, ''), {
    error: 'password.tooSimilar',
    path: ['password'],
  });

export const loginSchema = z.strictObject({
  /** Email address or username. */
  identifier: stringField('identifier.required', 'identifier.required')
    .trim()
    .min(1, 'identifier.required')
    .max(EMAIL_MAX_LENGTH, 'identifier.tooLong'),
  // Login does not enforce the current minimum length: rules may change over time.
  password: stringField('password.required', 'password.required')
    .min(1, 'password.required')
    .max(PASSWORD_MAX_LENGTH, 'password.tooLong'),
});

export const verifyEmailSchema = z.strictObject({ token: tokenSchema });

export const forgotPasswordSchema = z.strictObject({ email: emailSchema });

export const resetPasswordSchema = z.strictObject({
  token: tokenSchema,
  password: newPasswordSchema,
});

export type RegisterInput = z.input<typeof registerSchema>;
export type RegisterData = z.output<typeof registerSchema>;
export type InviteRegisterInput = z.input<typeof inviteRegisterSchema>;
export type LoginInput = z.input<typeof loginSchema>;
export type VerifyEmailInput = z.input<typeof verifyEmailSchema>;
export type ForgotPasswordInput = z.input<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.input<typeof resetPasswordSchema>;
