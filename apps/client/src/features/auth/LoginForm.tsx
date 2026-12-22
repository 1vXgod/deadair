import { loginSchema, type AuthUser } from '@deadair/shared';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { Button } from '../../components/Button';
import { Alert } from '../../components/Feedback';
import { TextField } from '../../components/TextField';
import { useT } from '../../i18n';
import { useAuthStore } from '../../stores/auth';
import { useFormErrors } from './useFormErrors';

export function LoginForm({ onSuccess }: { onSuccess: (user: AuthUser) => void }) {
  const t = useT();
  const login = useAuthStore((state) => state.login);
  /** Invited players have no email address that a link could be sent to. */
  const invite = useAuthStore((state) => state.invite);
  const errors = useFormErrors<'identifier' | 'password'>();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    errors.reset();
    const parsed = loginSchema.safeParse({ identifier, password });
    if (!parsed.success) {
      errors.fromZod(parsed.error);
      return;
    }
    setSubmitting(true);
    try {
      onSuccess(await login(parsed.data));
    } catch (error) {
      errors.fromApi(error);
      setSubmitting(false);
    }
  }

  return (
    <form className="form" onSubmit={(event) => void handleSubmit(event)} noValidate>
      {errors.formError && <Alert tone="error">{errors.formError}</Alert>}
      <TextField
        label={t('auth.login.identifier')}
        name="identifier"
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        value={identifier}
        onChange={(event) => {
          setIdentifier(event.target.value);
          errors.clearField('identifier');
        }}
        error={errors.fieldError('identifier')}
        autoFocus
      />
      <TextField
        label={t('auth.login.password')}
        name="password"
        type="password"
        autoComplete="current-password"
        value={password}
        onChange={(event) => {
          setPassword(event.target.value);
          errors.clearField('password');
        }}
        error={errors.fieldError('password')}
      />
      {!invite && (
        <div className="auth-card__links">
          <Link to="/forgot-password">{t('auth.login.forgot')}</Link>
        </div>
      )}
      <Button type="submit" variant="primary" size="lg" block loading={submitting}>
        {submitting ? t('auth.login.submitting') : t('auth.login.submit')}
      </Button>
    </form>
  );
}
