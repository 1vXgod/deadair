import { newPasswordSchema, resetPasswordSchema } from '@deadair/shared';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { Button } from '../../components/Button';
import { Alert } from '../../components/Feedback';
import { TextField } from '../../components/TextField';
import { useT, validationKey } from '../../i18n';
import { api, isApiError } from '../../lib/api';
import { PasswordStrength } from './PasswordStrength';
import { useFormErrors } from './useFormErrors';

const TOKEN_ERRORS = new Set(['TOKEN_INVALID', 'TOKEN_EXPIRED', 'TOKEN_USED']);

export function ResetPasswordForm({ token, onDone }: { token: string; onDone: () => void }) {
  const t = useT();
  const errors = useFormErrors<'password' | 'token'>();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [touched, setTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [tokenProblem, setTokenProblem] = useState(false);

  const live = newPasswordSchema.safeParse(password);
  const liveKey =
    touched && !live.success ? validationKey(live.error.issues[0]?.message) : undefined;
  const passwordError = errors.fieldError('password') ?? (liveKey ? t(liveKey) : undefined);
  const mismatch = touched && confirm.length > 0 && confirm !== password;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setTouched(true);
    errors.reset();
    const parsed = resetPasswordSchema.safeParse({ token, password });
    if (!parsed.success) {
      if (parsed.error.issues.some((issue) => issue.path[0] === 'token')) {
        setTokenProblem(true);
        errors.setFormError(t('error.TOKEN_INVALID'));
      } else {
        errors.fromZod(parsed.error);
      }
      return;
    }
    if (confirm !== password) return;
    setSubmitting(true);
    try {
      await api.resetPassword(parsed.data.token, parsed.data.password);
      onDone();
    } catch (error) {
      if (isApiError(error) && TOKEN_ERRORS.has(error.code)) setTokenProblem(true);
      errors.fromApi(error);
      setSubmitting(false);
    }
  }

  return (
    <form className="form" onSubmit={(event) => void handleSubmit(event)} noValidate>
      {errors.formError && (
        <Alert tone="error">
          {errors.formError}{' '}
          {tokenProblem && <Link to="/forgot-password">{t('auth.reset.requestNew')}</Link>}
        </Alert>
      )}
      <TextField
        label={t('auth.reset.password')}
        name="password"
        type="password"
        autoComplete="new-password"
        value={password}
        onChange={(event) => {
          setPassword(event.target.value);
          errors.clearField('password');
        }}
        onBlur={() => setTouched(true)}
        error={passwordError}
        autoFocus
      >
        <PasswordStrength password={password} />
      </TextField>
      <TextField
        label={t('auth.reset.confirm')}
        name="confirm"
        type="password"
        autoComplete="new-password"
        value={confirm}
        onChange={(event) => setConfirm(event.target.value)}
        error={mismatch ? t('auth.reset.mismatch') : undefined}
        valid={confirm.length > 0 && confirm === password && live.success}
      />
      <Button type="submit" variant="primary" size="lg" block loading={submitting}>
        {submitting ? t('auth.reset.submitting') : t('auth.reset.submit')}
      </Button>
    </form>
  );
}
