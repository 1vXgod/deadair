import { describe, expect, it } from 'vitest';
import { fieldErrorsFromZod } from '../validation.js';
import {
  emailSchema,
  forgotPasswordSchema,
  inviteRegisterSchema,
  isPasswordTooSimilar,
  loginSchema,
  newPasswordSchema,
  normalizeInviteCode,
  registerSchema,
  resetPasswordSchema,
  tokenSchema,
  usernameSchema,
  verifyEmailSchema,
} from './auth.js';

const VALID_TOKEN = 'a'.repeat(43);

/** First validation message for a single-field schema, or null when valid. */
function firstMessage(
  schema: { safeParse: (v: unknown) => { success: boolean; error?: unknown } },
  value: unknown,
) {
  const result = schema.safeParse(value) as
    { success: true } | { success: false; error: { issues: { message: string }[] } };
  return result.success ? null : (result.error.issues[0]?.message ?? null);
}

describe('emailSchema', () => {
  it('trims and lowercases valid emails', () => {
    expect(emailSchema.parse('  Arta.Krasniqi@Example.COM ')).toBe('arta.krasniqi@example.com');
  });

  it.each([
    [undefined, 'email.required'],
    ['', 'email.required'],
    ['   ', 'email.required'],
    [42, 'email.invalid'],
    ['not-an-email', 'email.invalid'],
    ['missing@tld', 'email.invalid'],
    ['two@@example.com', 'email.invalid'],
    [`${'a'.repeat(250)}@x.com`, 'email.tooLong'],
  ])('rejects %j with %s', (value, message) => {
    expect(firstMessage(emailSchema, value)).toBe(message);
  });
});

describe('invite codes', () => {
  const invited = { inviteCode: ' k7qm-4xwd ', username: 'Ana', password: 'a long passphrase' };

  it('ignores case, spaces and dashes', () => {
    for (const code of ['K7QM-4XWD', 'k7qm4xwd', ' k7qm 4xwd ', 'K7QM–4XWD']) {
      expect(normalizeInviteCode(code)).toBe('K7QM4XWD');
    }
  });

  it('sign up with a name and a password, without an email address', () => {
    expect(inviteRegisterSchema.parse(invited)).toEqual({ ...invited, inviteCode: 'k7qm-4xwd' });
    const { inviteCode: _, ...without } = invited;
    expect(firstMessage(inviteRegisterSchema, without)).toBe('invite.required');
    expect(firstMessage(inviteRegisterSchema, { ...invited, inviteCode: ' ' })).toBe(
      'invite.required',
    );
    expect(inviteRegisterSchema.safeParse({ ...invited, email: 'a@b.co' }).success).toBe(false);
    expect(
      firstMessage(inviteRegisterSchema, {
        ...invited,
        username: 'Passphrase',
        password: 'passphrase',
      }),
    ).toBe('password.tooSimilar');
  });
});

describe('usernameSchema', () => {
  it.each(['ana', 'Dardan_99', 'B12345678901234567_9', 'x_y'])('accepts %s', (value) => {
    expect(usernameSchema.safeParse(value).success).toBe(true);
  });

  it('trims surrounding whitespace but preserves case', () => {
    expect(usernameSchema.parse('  Dardan ')).toBe('Dardan');
  });

  it.each([
    [undefined, 'username.required'],
    ['', 'username.required'],
    ['ab', 'username.tooShort'],
    ['a'.repeat(21), 'username.tooLong'],
    ['9lives', 'username.mustStartWithLetter'],
    ['_hidden', 'username.mustStartWithLetter'],
    ['has space', 'username.invalidChars'],
    ['dash-name', 'username.invalidChars'],
    ['ëmri', 'username.mustStartWithLetter'],
    ['emri_ë', 'username.invalidChars'],
    ['admin', 'username.reserved'],
    ['ADMIN', 'username.reserved'],
    ['me', 'username.tooShort'],
    ['Deadair', 'username.reserved'],
  ])('rejects %j with %s', (value, message) => {
    expect(firstMessage(usernameSchema, value)).toBe(message);
  });
});

describe('newPasswordSchema', () => {
  it('accepts 8 to 128 characters without trimming', () => {
    expect(newPasswordSchema.parse('  spaced  ')).toBe('  spaced  ');
    expect(newPasswordSchema.safeParse('x'.repeat(128)).success).toBe(true);
  });

  it.each([
    [undefined, 'password.required'],
    ['', 'password.required'],
    ['short', 'password.tooShort'],
    ['x'.repeat(129), 'password.tooLong'],
  ])('rejects %j with %s', (value, message) => {
    expect(firstMessage(newPasswordSchema, value)).toBe(message);
  });
});

describe('tokenSchema', () => {
  it('accepts 43-character base64url tokens', () => {
    expect(tokenSchema.parse('Ab-_09'.padEnd(43, 'z'))).toHaveLength(43);
  });

  it.each([
    [undefined, 'token.required'],
    ['', 'token.required'],
    ['abc', 'token.invalid'],
    ['a'.repeat(44), 'token.invalid'],
    [`${'a'.repeat(42)}=`, 'token.invalid'],
  ])('rejects %j with %s', (value, message) => {
    expect(firstMessage(tokenSchema, value)).toBe(message);
  });
});

describe('registerSchema', () => {
  const valid = { email: 'Era@Example.com', username: 'Era_K', password: 'correct horse battery' };

  it('parses and normalizes a valid registration', () => {
    expect(registerSchema.parse(valid)).toEqual({
      email: 'era@example.com',
      username: 'Era_K',
      password: 'correct horse battery',
    });
  });

  it('reports every invalid field at once', () => {
    const result = registerSchema.safeParse({ email: 'nope', username: '1', password: 'x' });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(fieldErrorsFromZod(result.error)).toEqual({
        email: 'email.invalid',
        username: 'username.tooShort',
        password: 'password.tooShort',
      });
    }
  });

  it('rejects unknown keys such as currency', () => {
    const result = registerSchema.safeParse({ ...valid, ojroBalance: 1_000_000 });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(fieldErrorsFromZod(result.error)).toEqual({ ojroBalance: 'field.unknown' });
    }
  });

  it.each([
    ['the username', { username: 'Era_Long', password: 'era_long' }],
    ['the email', { email: 'era@example.com', password: 'ERA@example.com' }],
    ['the email local part', { email: 'dardanxyz@example.com', password: 'DardanXYZ' }],
  ])('rejects a password equal to %s', (_label, override) => {
    const result = registerSchema.safeParse({ ...valid, ...override });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(fieldErrorsFromZod(result.error)).toEqual({ password: 'password.tooSimilar' });
    }
  });
});

describe('isPasswordTooSimilar', () => {
  it('compares case-insensitively', () => {
    expect(isPasswordTooSimilar('DARDAN_99', 'dardan_99', 'd@example.com')).toBe(true);
    expect(isPasswordTooSimilar('dardan@example.com', 'someone', 'Dardan@Example.com')).toBe(true);
    expect(isPasswordTooSimilar('dardanxyz', 'someone', 'dardanxyz@example.com')).toBe(true);
    expect(isPasswordTooSimilar('a different secret', 'dardan', 'dardan@example.com')).toBe(false);
  });
});

describe('loginSchema', () => {
  it('accepts an email or a username and does not enforce new-password rules', () => {
    expect(loginSchema.parse({ identifier: ' Era_K ', password: 'x' })).toEqual({
      identifier: 'Era_K',
      password: 'x',
    });
  });

  it('requires both fields', () => {
    const result = loginSchema.safeParse({});
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(fieldErrorsFromZod(result.error)).toEqual({
        identifier: 'identifier.required',
        password: 'password.required',
      });
    }
  });
});

describe('token request schemas', () => {
  it('verifyEmailSchema requires a well-formed token', () => {
    expect(verifyEmailSchema.safeParse({ token: VALID_TOKEN }).success).toBe(true);
    expect(verifyEmailSchema.safeParse({ token: 'short' }).success).toBe(false);
    expect(verifyEmailSchema.safeParse({ token: VALID_TOKEN, extra: 1 }).success).toBe(false);
  });

  it('forgotPasswordSchema normalizes the email', () => {
    expect(forgotPasswordSchema.parse({ email: ' X@Y.com ' })).toEqual({ email: 'x@y.com' });
  });

  it('resetPasswordSchema validates the token and the new password', () => {
    expect(
      resetPasswordSchema.safeParse({ token: VALID_TOKEN, password: 'long enough' }).success,
    ).toBe(true);
    const result = resetPasswordSchema.safeParse({ token: VALID_TOKEN, password: 'short' });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(fieldErrorsFromZod(result.error)).toEqual({ password: 'password.tooShort' });
    }
  });
});
