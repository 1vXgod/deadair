import {
  USERNAME_ALLOWED_CHARS_PATTERN,
  USERNAME_FIRST_CHAR_PATTERN,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
  emailSchema,
  inviteCodeSchema,
  inviteRegisterSchema,
  newPasswordSchema,
  registerSchema,
  usernameSchema,
  type AuthUser,
} from '@deadair/shared';
import { useState, type FormEvent } from 'react';
import { Button } from '../../components/Button';
import { Alert } from '../../components/Feedback';
import { TextField } from '../../components/TextField';
import { useT, validationKey } from '../../i18n';
import { useAuthStore } from '../../stores/auth';
import { PasswordStrength } from './PasswordStrength';
import { useFormErrors } from './useFormErrors';

type Field = 'inviteCode' | 'email' | 'username' | 'password';

const fieldSchemas = {
  inviteCode: inviteCodeSchema,
  email: emailSchema,
  username: usernameSchema,
  password: newPasswordSchema,
};
const NONE = { inviteCode: '', email: '', username: '', password: '' };
const UNTOUCHED = { inviteCode: false, email: false, username: false, password: false };

/** First validation message for a single field, or undefined when valid. */
function liveMessage(field: Field, value: string): string | undefined {
  const result = fieldSchemas[field].safeParse(value);
  return result.success ? undefined : result.error.issues[0]?.message;
}

export function RegisterForm({ onSuccess }: { onSuccess: (user: AuthUser) => void }) {
  const t = useT();
  const register = useAuthStore((state) => state.register);
  /** Then the code takes the place of the email address. */
  const invite = useAuthStore((state) => state.invite);
  const server = useFormErrors<Field>();
  const [values, setValues] = useState<Record<Field, string>>(NONE);
  const [touched, setTouched] = useState<Record<Field, boolean>>(UNTOUCHED);
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Live validation: a field shows its first problem once it has been left (or the
  // form was submitted); server messages (e.g. "taken") win until the value changes.
  function errorFor(field: Field): string | undefined {
    const serverMessage = server.fieldError(field);
    if (serverMessage) return serverMessage;
    if (!touched[field] && !submitted) return undefined;
    const key = validationKey(liveMessage(field, values[field]));
    return key ? t(key) : undefined;
  }
  const isValid = (field: Field) =>
    values[field].length > 0 && !liveMessage(field, values[field]) && !server.fields[field];

  function update(field: Field, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    server.clearField(field);
    server.setFormError(null);
  }

  const username = values.username.trim();
  const rules = [
    {
      key: 'auth.register.rule.length' as const,
      ok: username.length >= USERNAME_MIN_LENGTH && username.length <= USERNAME_MAX_LENGTH,
    },
    { key: 'auth.register.rule.letter' as const, ok: USERNAME_FIRST_CHAR_PATTERN.test(username) },
    {
      key: 'auth.register.rule.chars' as const,
      ok: username.length > 0 && USERNAME_ALLOWED_CHARS_PATTERN.test(username),
    },
  ];

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSubmitted(true);
    server.reset();
    const { inviteCode, email, ...account } = values;
    const parsed = invite
      ? inviteRegisterSchema.safeParse({ inviteCode, ...account })
      : registerSchema.safeParse({ email, ...account });
    if (!parsed.success) {
      server.fromZod(parsed.error);
      return;
    }
    setSubmitting(true);
    try {
      onSuccess(await register(parsed.data));
    } catch (error) {
      server.fromApi(error);
      setSubmitting(false);
    }
  }

  const blur = (field: Field) => () => setTouched((current) => ({ ...current, [field]: true }));

  return (
    <form className="form" onSubmit={(event) => void handleSubmit(event)} noValidate>
      {server.formError && <Alert tone="error">{server.formError}</Alert>}
      {invite ? (
        <TextField
          label={t('auth.register.invite')}
          name="inviteCode"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          value={values.inviteCode}
          onChange={(event) => update('inviteCode', event.target.value)}
          onBlur={blur('inviteCode')}
          error={errorFor('inviteCode')}
          hint={t('auth.register.inviteHint')}
          autoFocus
        />
      ) : (
        <TextField
          label={t('auth.register.email')}
          name="email"
          type="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          value={values.email}
          onChange={(event) => update('email', event.target.value)}
          onBlur={blur('email')}
          error={errorFor('email')}
          valid={isValid('email')}
          autoFocus
        />
      )}
      <TextField
        label={t('auth.register.username')}
        name="username"
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={USERNAME_MAX_LENGTH + 5}
        value={values.username}
        onChange={(event) => update('username', event.target.value)}
        onBlur={blur('username')}
        error={errorFor('username')}
        valid={isValid('username')}
      >
        <ul className="rules" aria-label={t('auth.register.rules')}>
          {rules.map((rule) => (
            <li key={rule.key} data-ok={rule.ok}>
              {t(rule.key)}
            </li>
          ))}
        </ul>
      </TextField>
      <TextField
        label={t('auth.register.password')}
        name="password"
        type="password"
        autoComplete="new-password"
        value={values.password}
        onChange={(event) => update('password', event.target.value)}
        onBlur={blur('password')}
        error={errorFor('password')}
        hint={t('auth.register.passwordHint')}
      >
        <PasswordStrength password={values.password} />
      </TextField>
      <Button type="submit" variant="primary" size="lg" block loading={submitting}>
        {submitting ? t('auth.register.submitting') : t('auth.register.submit')}
      </Button>
    </form>
  );
}
