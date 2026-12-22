import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Button } from '../components/Button';
import { buttonClass } from '../components/button-class';
import { Alert, Spinner, StatePanel } from '../components/Feedback';
import { Icon } from '../components/Icon';
import { AuthLayout } from '../components/layouts';
import { ResetPasswordForm } from '../features/auth/ResetPasswordForm';
import { useErrorMessage, useT } from '../i18n';
import { api, isApiError } from '../lib/api';
import { useAuthStore } from '../stores/auth';

/**
 * Reads the one-time token from `?token=` once and removes it from the address bar,
 * so it doesn't linger in history or get shared by accident.
 */
function useLinkToken(): string | null {
  const [params, setParams] = useSearchParams();
  const [token] = useState(() => params.get('token'));
  useEffect(() => {
    if (params.has('token')) setParams({}, { replace: true });
  }, [params, setParams]);
  return token;
}

// Verification requests are de-duplicated per token, so React StrictMode's double
// effects (or a quick re-render) never consume the single-use token twice.
const verifications = new Map<string, Promise<void>>();
function verifyOnce(token: string): Promise<void> {
  let pending = verifications.get(token);
  if (!pending) {
    pending = api.verifyEmail(token).then(() => undefined);
    // Allow a retry after a failure (e.g. a network error).
    pending.catch(() => verifications.delete(token));
    verifications.set(token, pending);
  }
  return pending;
}

type VerifyState =
  | { kind: 'verifying' }
  | { kind: 'success' }
  | { kind: 'error'; message: string; canResend: boolean };

export function VerifyEmailPage() {
  const t = useT();
  const errorMessage = useErrorMessage();
  const token = useLinkToken();
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const refreshUser = useAuthStore((state) => state.refreshUser);
  const [state, setState] = useState<VerifyState>(() =>
    token
      ? { kind: 'verifying' }
      : { kind: 'error', message: t('auth.verify.missingToken'), canResend: true },
  );
  const [resend, setResend] = useState<'idle' | 'sending' | 'sent' | { error: string }>('idle');

  useEffect(() => {
    if (!token) return;
    let active = true;
    verifyOnce(token).then(
      () => {
        if (!active) return;
        setState({ kind: 'success' });
        void refreshUser();
      },
      (error: unknown) => {
        if (!active) return;
        setState({
          kind: 'error',
          message: errorMessage(error),
          canResend: !(isApiError(error) && error.code === 'NETWORK_ERROR'),
        });
      },
    );
    return () => {
      active = false;
    };
  }, [token, errorMessage, refreshUser]);

  async function sendNewLink() {
    setResend('sending');
    try {
      await api.resendVerification();
      setResend('sent');
    } catch (error) {
      setResend({ error: errorMessage(error) });
    }
  }

  const signedIn = status === 'authenticated';

  return (
    <AuthLayout>
      {state.kind === 'verifying' && (
        <StatePanel icon={<Spinner large />} title={t('auth.verify.verifying')} />
      )}
      {state.kind === 'success' && (
        <StatePanel
          tone="success"
          icon={<Icon name="check" size={32} />}
          title={t('auth.verify.successTitle')}
        >
          <p className="muted">{t('auth.verify.success')}</p>
          <Link
            to={signedIn ? '/' : '/login'}
            className={buttonClass({ variant: 'primary', size: 'lg' })}
          >
            {signedIn ? t('auth.verify.continue') : t('auth.verify.toLogin')}
          </Link>
        </StatePanel>
      )}
      {state.kind === 'error' && (
        <StatePanel
          tone="error"
          icon={<Icon name="alert" size={30} />}
          title={t('auth.verify.failedTitle')}
        >
          <p className="muted">{state.message}</p>
          {state.canResend && signedIn && user && !user.emailVerified && (
            <>
              {resend === 'sent' ? (
                <Alert tone="success">{t('banner.verify.sent')}</Alert>
              ) : (
                <Button
                  variant="primary"
                  loading={resend === 'sending'}
                  onClick={() => void sendNewLink()}
                >
                  {t('auth.verify.sendNew')}
                </Button>
              )}
              {typeof resend === 'object' && <Alert tone="error">{resend.error}</Alert>}
            </>
          )}
          {signedIn && user?.emailVerified && (
            <Link to="/" className={buttonClass({ variant: 'primary' })}>
              {t('auth.verify.continue')}
            </Link>
          )}
          {!signedIn && status !== 'loading' && status !== 'idle' && (
            <>
              {state.canResend && <p className="muted">{t('auth.verify.loginToResend')}</p>}
              <Link to="/login" className={buttonClass({ variant: 'ghost' })}>
                {t('auth.verify.toLogin')}
              </Link>
            </>
          )}
        </StatePanel>
      )}
    </AuthLayout>
  );
}

export function ResetPasswordPage() {
  const t = useT();
  const token = useLinkToken();
  const navigate = useNavigate();
  const status = useAuthStore((state) => state.status);
  const [done, setDone] = useState(false);

  if (!token) {
    return (
      <AuthLayout>
        <StatePanel
          tone="error"
          icon={<Icon name="alert" size={30} />}
          title={t('auth.reset.title')}
        >
          <p className="muted">{t('auth.reset.missingToken')}</p>
          <Link to="/forgot-password" className={buttonClass({ variant: 'primary' })}>
            {t('auth.reset.requestNew')}
          </Link>
        </StatePanel>
      </AuthLayout>
    );
  }

  if (done) {
    const signedIn = status === 'authenticated';
    return (
      <AuthLayout>
        <StatePanel
          tone="success"
          icon={<Icon name="check" size={32} />}
          title={t('auth.reset.doneTitle')}
        >
          <p className="muted">{t('auth.reset.done')}</p>
          <Button
            variant="primary"
            size="lg"
            onClick={() => void navigate(signedIn ? '/' : '/login?reset=1', { replace: true })}
          >
            {signedIn ? t('auth.reset.continue') : t('auth.reset.toLogin')}
          </Button>
        </StatePanel>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <header className="auth-card__header">
        <h1>{t('auth.reset.title')}</h1>
        <p className="muted">{t('auth.reset.subtitle')}</p>
      </header>
      <ResetPasswordForm token={token} onDone={() => setDone(true)} />
    </AuthLayout>
  );
}
