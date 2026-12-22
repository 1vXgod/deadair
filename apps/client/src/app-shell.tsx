import { useEffect } from 'react';
import { Navigate, Outlet, useLocation, useSearchParams } from 'react-router';
import { Button } from './components/Button';
import { Alert, Spinner } from './components/Feedback';
import { useDocumentLanguage, useErrorMessage, useT } from './i18n';
import { safeNext } from './lib/navigation';
import { useAuthStore } from './stores/auth';
import { useEffectiveSettings } from './stores/settings';

/** Resolves the session once, and applies app-wide preferences (language, motion). */
export function Root() {
  const t = useT();
  const errorMessage = useErrorMessage();
  const status = useAuthStore((state) => state.status);
  const error = useAuthStore((state) => state.error);
  const bootstrap = useAuthStore((state) => state.bootstrap);
  const { motionReduced } = useEffectiveSettings();
  useDocumentLanguage();

  useEffect(() => {
    if (useAuthStore.getState().status === 'idle') void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    document.documentElement.dataset.motion = motionReduced ? 'reduced' : 'full';
  }, [motionReduced]);

  if (status === 'idle' || status === 'loading') {
    return (
      <div className="screen-center">
        <div className="screen-center__box">
          <Spinner large label={t('app.loadingSession')} />
          <p className="muted">{t('app.loadingSession')}</p>
        </div>
      </div>
    );
  }
  if (status === 'error') {
    return (
      <div className="screen-center">
        <div className="screen-center__box">
          <Alert tone="error">
            {t('app.bootError')} {errorMessage(error)}
          </Alert>
          <Button variant="primary" onClick={() => void bootstrap()}>
            {t('common.retry')}
          </Button>
        </div>
      </div>
    );
  }
  return <Outlet />;
}

/** Signed-in pages: anonymous visitors go to the login page and come back afterwards. */
export function RequireAuth() {
  const status = useAuthStore((state) => state.status);
  const location = useLocation();
  if (status !== 'authenticated') {
    const next = `${location.pathname}${location.search}`;
    const query = next === '/' ? '' : `?next=${encodeURIComponent(next)}`;
    return <Navigate to={`/login${query}`} replace />;
  }
  return <Outlet />;
}

/** Login/register/forgot: already signed-in users skip them. */
export function PublicOnly() {
  const status = useAuthStore((state) => state.status);
  const [params] = useSearchParams();
  if (status === 'authenticated') return <Navigate to={safeNext(params.get('next'))} replace />;
  return <Outlet />;
}
