import { roomCodeSchema } from '@deadair/shared';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { Logo } from '../components/Brand';
import { Button } from '../components/Button';
import { Alert } from '../components/Feedback';
import { Icon, type IconName } from '../components/Icon';
import { TextField } from '../components/TextField';
import { useErrorMessage, useT, type MessageKey } from '../i18n';
import { useAuthStore } from '../stores/auth';

const LINKS: { to: string; icon: IconName; label: MessageKey }[] = [
  { to: '/settings', icon: 'cog', label: 'menu.settings' },
  { to: '/profile', icon: 'user', label: 'menu.profile' },
  { to: '/credits', icon: 'info', label: 'menu.credits' },
];

/** Title screen over the live facility. */
export function MainMenuPage() {
  const t = useT();
  const errorMessage = useErrorMessage();
  const navigate = useNavigate();
  const logout = useAuthStore((state) => state.logout);
  const verified = useAuthStore((state) => state.user?.emailVerified ?? false);
  const [joining, setJoining] = useState(false);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string>();
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);

  function join(event: FormEvent) {
    event.preventDefault();
    const parsed = roomCodeSchema.safeParse(code.trim().toUpperCase());
    if (!parsed.success) setCodeError(t('validation.room.codeInvalid'));
    else if (!verified) setCodeError(t('lobby.verifyToPlay'));
    else void navigate(`/play?room=${encodeURIComponent(parsed.data)}`);
  }

  async function handleLogout() {
    setLoggingOut(true);
    setLogoutError(null);
    try {
      await logout();
      void navigate('/login', { replace: true });
    } catch (error) {
      setLogoutError(errorMessage(error));
      setLoggingOut(false);
    }
  }

  return (
    <div className="title page-enter">
      <h1 className="title__logo">
        <Logo large />
      </h1>
      <p className="title__tagline">{t('app.tagline')}</p>
      <nav className="title__menu" aria-label={t('common.backToMenu')}>
        <Link to="/online" className="title__item title__item--play" data-testid="play-button">
          <Icon name="play" size={20} />
          {t('menu.play')}
        </Link>
        {joining ? (
          <form className="title__join" onSubmit={join} noValidate>
            <TextField
              label={t('lobby.code')}
              placeholder={t('lobby.code')}
              value={code}
              maxLength={5}
              autoComplete="off"
              spellCheck={false}
              autoFocus
              style={{ textTransform: 'uppercase', letterSpacing: code ? '0.2em' : undefined }}
              onChange={(event) => {
                setCode(event.target.value);
                setCodeError(undefined);
              }}
              error={codeError}
              data-testid="menu-join-code"
            />
            <Button type="submit" variant="primary" data-testid="menu-join-submit">
              {t('room.join')}
            </Button>
          </form>
        ) : (
          <button
            type="button"
            className="title__item"
            onClick={() => setJoining(true)}
            data-testid="menu-join"
          >
            <Icon name="key" size={20} />
            {t('menu.join')}
          </button>
        )}
        {LINKS.map(({ to, icon, label }) => (
          <Link key={to} to={to} className="title__item">
            <Icon name={icon} size={20} />
            {t(label)}
          </Link>
        ))}
        <button
          type="button"
          className="title__item"
          onClick={() => void handleLogout()}
          disabled={loggingOut}
        >
          <Icon name="logout" size={20} />
          {loggingOut ? t('menu.loggingOut') : t('menu.logout')}
        </button>
      </nav>
      {logoutError && <Alert tone="error">{logoutError}</Alert>}
    </div>
  );
}
