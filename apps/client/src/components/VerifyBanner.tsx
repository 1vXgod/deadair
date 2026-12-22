import { useState } from 'react';
import { useErrorMessage, useT } from '../i18n';
import { api, isApiError } from '../lib/api';
import { useAuthStore } from '../stores/auth';
import { Button } from './Button';
import { Icon } from './Icon';

type State =
  { kind: 'idle' } | { kind: 'sending' } | { kind: 'sent' } | { kind: 'error'; message: string };

/** Shown to signed-in users whose email is not verified yet. */
export function VerifyBanner({ email }: { email: string }) {
  const t = useT();
  const errorMessage = useErrorMessage();
  const refreshUser = useAuthStore((state) => state.refreshUser);
  const [state, setState] = useState<State>({ kind: 'idle' });

  async function resend() {
    setState({ kind: 'sending' });
    try {
      await api.resendVerification();
      setState({ kind: 'sent' });
    } catch (error) {
      if (isApiError(error) && error.code === 'ALREADY_VERIFIED') {
        await refreshUser();
        return;
      }
      setState({ kind: 'error', message: errorMessage(error) });
    }
  }

  return (
    <div className="banner" role="region" aria-label={t('auth.verify.title')}>
      <Icon name="mail" size={18} />
      <span>{t('banner.verify.text', { email })}</span>
      {state.kind === 'sent' ? (
        <strong role="status">{t('banner.verify.sent')}</strong>
      ) : (
        <Button
          size="sm"
          variant="ghost"
          loading={state.kind === 'sending'}
          onClick={() => void resend()}
        >
          {state.kind === 'sending' ? t('banner.verify.sending') : t('banner.verify.resend')}
        </Button>
      )}
      {state.kind === 'error' && (
        <span role="alert" style={{ color: 'var(--coral)' }}>
          {state.message}
        </span>
      )}
    </div>
  );
}
