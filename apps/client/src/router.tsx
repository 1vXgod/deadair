import { createBrowserRouter, type RouteObject } from 'react-router';
import { PublicOnly, RequireAuth, Root } from './app-shell';
import { Crash } from './components/Crash';
import { AppLayout } from './components/layouts';
import { ForgotPasswordPage, LoginPage, RegisterPage } from './pages/auth-pages';
import { LobbyPage } from './pages/LobbyPage';
import { MainMenuPage } from './pages/MainMenuPage';
import { CreditsPage, NotFoundPage, SettingsPage } from './pages/misc-pages';
import { ProfilePage } from './pages/ProfilePage';
import { ResetPasswordPage, VerifyEmailPage } from './pages/token-pages';

const routes: RouteObject[] = [
  // Development only, outside the shell: no server or account needed. First the art preview.
  ...(import.meta.env.DEV
    ? [
        {
          path: '/dev/scene',
          lazy: async () => ({
            Component: (await import('./world/DevScenePage')).DevScenePage,
          }),
          hydrateFallbackElement: null,
        },
        // Sound test for one person: footsteps, machines and voices in the facility, and the radio.
        {
          path: '/dev/sound',
          lazy: async () => ({
            Component: (await import('./world/dev/DevSoundPage')).DevSoundPage,
          }),
          hydrateFallbackElement: null,
        },
      ]
    : []),
  {
    element: <Root />,
    children: [
      {
        element: <PublicOnly />,
        children: [
          { path: '/login', element: <LoginPage /> },
          { path: '/register', element: <RegisterPage /> },
          { path: '/forgot-password', element: <ForgotPasswordPage /> },
        ],
      },
      // Token links work whether or not the user is signed in.
      { path: '/verify-email', element: <VerifyEmailPage /> },
      { path: '/reset-password', element: <ResetPasswordPage /> },
      {
        element: <RequireAuth />,
        children: [
          {
            element: <AppLayout />,
            children: [
              { path: '/', element: <MainMenuPage /> },
              { path: '/profile', element: <ProfilePage /> },
              { path: '/settings', element: <SettingsPage /> },
              { path: '/online', element: <LobbyPage /> },
              { path: '/credits', element: <CreditsPage /> },
            ],
          },
          {
            // The 3D engine is loaded only when the player enters the world.
            path: '/play',
            lazy: async () => {
              const { WorldPage } = await import('./world/WorldPage');
              return { Component: WorldPage };
            },
            hydrateFallbackElement: null,
          },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];

export function createRouter() {
  return createBrowserRouter([{ errorElement: <Crash />, children: routes }]);
}
