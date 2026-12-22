import type { ReactNode } from 'react';
import { Outlet } from 'react-router';
import { useT } from '../i18n';
import { useAuthStore } from '../stores/auth';
import { Backdrop } from './Backdrop';
import { Logo } from './Brand';
import { LanguageSwitch } from './LanguageSwitch';
import { VerifyBanner } from './VerifyBanner';

/** Two-column layout for the signed-out screens (login, register, recovery). */
export function AuthLayout({ children }: { children: ReactNode }) {
  const t = useT();
  return (
    <div className="auth-layout">
      <aside className="auth-layout__art">
        <Logo large />
        <h2 className="auth-layout__headline">
          {t('app.tagline')
            .split(' ')
            .map((word, index, words) =>
              index === words.length - 1 ? <em key={index}>{word}</em> : `${word} `,
            )}
        </h2>
        <p className="auth-layout__sub">{t('app.subline')}</p>
      </aside>
      <main className="auth-layout__main">
        <div className="auth-layout__top">
          <span className="auth-layout__mobile-logo">
            <Logo />
          </span>
          <LanguageSwitch />
        </div>
        <div className="auth-layout__content">
          <div className="auth-card page-enter">{children}</div>
        </div>
      </main>
    </div>
  );
}

/** Layout for signed-in pages: header, verify-email banner, content. */
export function AppLayout() {
  const user = useAuthStore((state) => state.user);
  return (
    <div className="app-layout">
      <Backdrop />
      {user && !user.emailVerified && <VerifyBanner email={user.email} />}
      <header className="app-header">
        <Logo />
        {user && (
          <span className="user-chip">
            <span className="avatar" aria-hidden="true">
              {user.username.slice(0, 1)}
            </span>
            {user.username}
          </span>
        )}
      </header>
      <main className="app-main">
        <Outlet />
      </main>
    </div>
  );
}
