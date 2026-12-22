import type { AuthUser, InviteRegisterInput, LoginInput, RegisterInput } from '@deadair/shared';
import { create } from 'zustand';
import { api, ApiError, onUnauthorized } from '../lib/api';
import { useSettingsStore } from './settings';

export type AuthStatus = 'idle' | 'loading' | 'authenticated' | 'anonymous' | 'error';

interface AuthState {
  status: AuthStatus;
  user: AuthUser | null;
  error: ApiError | null;
  /** This server is for invited players: accounts need its code, and no email address. */
  invite: boolean;
  /** Resolves the current session on app start. */
  bootstrap: () => Promise<void>;
  login: (input: LoginInput) => Promise<AuthUser>;
  register: (input: RegisterInput | InviteRegisterInput) => Promise<AuthUser>;
  logout: () => Promise<void>;
  /** Re-reads /auth/me (e.g. after verifying the email). */
  refreshUser: () => Promise<void>;
}

function signedIn(user: AuthUser) {
  useAuthStore.setState({ status: 'authenticated', user, error: null });
  void useSettingsStore.getState().load();
}

/** Not signed in is a normal answer. */
function nobody(error: unknown): null {
  if (error instanceof ApiError && error.status === 401) return null;
  throw error;
}

export const useAuthStore = create<AuthState>()((set, get) => ({
  status: 'idle',
  user: null,
  error: null,
  invite: false,

  bootstrap: async () => {
    if (get().status === 'loading') return;
    set({ status: 'loading', error: null });
    try {
      const [user, { invite }] = await Promise.all([api.me().catch(nobody), api.signup()]);
      set({ invite });
      if (user) signedIn(user);
      else set({ status: 'anonymous', user: null });
    } catch (error) {
      set({
        status: 'error',
        error: error instanceof ApiError ? error : new ApiError(0, 'NETWORK_ERROR', String(error)),
      });
    }
  },

  login: async (input) => {
    const user = await api.login(input);
    signedIn(user);
    return user;
  },

  register: async (input) => {
    const user = await api.register(input);
    signedIn(user);
    return user;
  },

  logout: async () => {
    await api.logout();
    set({ status: 'anonymous', user: null, error: null });
    useSettingsStore.getState().reset();
  },

  refreshUser: async () => {
    try {
      const user = await api.me();
      set({ user, status: 'authenticated' });
    } catch {
      // A 401 is handled globally; other failures keep the current state.
    }
  },
}));

// Any request that finds the session gone (expired, revoked by a password reset)
// signs the client out; protected routes then redirect to the login page.
onUnauthorized(() => {
  if (useAuthStore.getState().status === 'authenticated') {
    useAuthStore.setState({ status: 'anonymous', user: null });
    useSettingsStore.getState().reset();
  }
});
