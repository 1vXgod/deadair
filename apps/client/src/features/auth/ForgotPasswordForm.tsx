import { forgotPasswordSchema } from '@deadair/shared';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { Button } from '../../components/Button';
import { buttonClass } from '../../components/button-class';
import { Alert, StatePanel } from '../../components/Feedback';
import { Icon } from '../../components/Icon';
import { TextField } from '../../components/TextField';
import { useT } from '../../i18n';
import { api } from '../../lib/api';
import { useFormErrors } from './useFormErrors';

export function ForgotPasswordForm() {
  const t = useT();
  const errors = useFormErrors<'email'>();
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    errors.reset();
    const parsed = forgotPasswordSchema.safeParse({ email });
    if (!parsed.success) {
      errors.fromZod(parsed.error);
      return;
    }
    setSubmitting(true);
    try {
      await api.forgotPassword(parsed.data.email);
      setSentTo(parsed.data.email);
    } catch (error) {
      errors.fromApi(error);
    } finally {
      setSubmitting(false);
    }
  }

  if (sentTo) {
    return (
      <StatePanel
        tone="success"
        icon={<Icon name="mail" size={30} />}
        title={t('auth.forgot.sentTitle')}
      >
        <p className="muted">{t('auth.forgot.sent', { email: sentTo })}</p>
        <Link to="/login" className={buttonClass({ variant: 'ghost' })}>
          {t('auth.forgot.backToLogin')}
        </Link>
      </StatePanel>
    );
  }

  return (
    <form className="form" onSubmit={(event) => void handleSubmit(event)} noValidate>
      {errors.formError && <Alert tone="error">{errors.formError}</Alert>}
      <TextField
        label={t('auth.forgot.email')}
        name="email"
        type="email"
        autoComplete="email"
        autoCapitalize="none"
        value={email}
        onChange={(event) => {
          setEmail(event.target.value);
          errors.clearField('email');
        }}
        error={errors.fieldError('email')}
        autoFocus
      />
      <Button type="submit" variant="primary" size="lg" block loading={submitting}>
        {submitting ? t('auth.forgot.submitting') : t('auth.forgot.submit')}
      </Button>
    </form>
  );
}
