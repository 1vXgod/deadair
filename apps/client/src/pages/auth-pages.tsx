import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { Alert } from '../components/Feedback';
import { AuthLayout } from '../components/layouts';
import { ForgotPasswordForm } from '../features/auth/ForgotPasswordForm';
import { LoginForm } from '../features/auth/LoginForm';
import { RegisterForm } from '../features/auth/RegisterForm';
import { useT } from '../i18n';
import { safeNext } from '../lib/navigation';
import { useAuthStore } from '../stores/auth';

export function LoginPage() {
  const t = useT();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  return (
    <AuthLayout>
      <header className="auth-card__header">
        <h1>{t('auth.login.title')}</h1>
        <p className="muted">{t('auth.login.subtitle')}</p>
      </header>
      {params.get('reset') === '1' && <Alert tone="success">{t('auth.login.passwordReset')}</Alert>}
      <LoginForm onSuccess={() => void navigate(safeNext(params.get('next')), { replace: true })} />
      <p className="auth-card__footer">
        {t('auth.login.noAccount')} <Link to="/register">{t('auth.login.createAccount')}</Link>
      </p>
    </AuthLayout>
  );
}

export function RegisterPage() {
  const t = useT();
  const navigate = useNavigate();
  return (
    <AuthLayout>
      <header className="auth-card__header">
        <h1>{t('auth.register.title')}</h1>
        <p className="muted">{t('auth.register.subtitle')}</p>
      </header>
      <RegisterForm onSuccess={() => void navigate('/', { replace: true })} />
      <p className="auth-card__footer">
        {t('auth.register.haveAccount')} <Link to="/login">{t('auth.register.login')}</Link>
      </p>
    </AuthLayout>
  );
}

export function ForgotPasswordPage() {
  const t = useT();
  const invite = useAuthStore((state) => state.invite);
  if (invite) return <Navigate to="/login" replace />;
  return (
    <AuthLayout>
      <header className="auth-card__header">
        <h1>{t('auth.forgot.title')}</h1>
        <p className="muted">{t('auth.forgot.subtitle')}</p>
      </header>
      <ForgotPasswordForm />
      <p className="auth-card__footer">
        <Link to="/login">{t('auth.forgot.backToLogin')}</Link>
      </p>
    </AuthLayout>
  );
}
