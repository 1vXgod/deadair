import type { AuthUser } from '@deadair/shared';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ApiModule from '../../lib/api';
import { ApiError, api } from '../../lib/api';
import { useAuthStore } from '../../stores/auth';
import { useSettingsStore } from '../../stores/settings';
import { ForgotPasswordForm } from './ForgotPasswordForm';
import { LoginForm } from './LoginForm';
import { RegisterForm } from './RegisterForm';
import { ResetPasswordForm } from './ResetPasswordForm';

vi.mock('../../lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiModule>();
  return {
    ...actual,
    api: {
      login: vi.fn(),
      register: vi.fn(),
      forgotPassword: vi.fn(),
      resetPassword: vi.fn(),
      getSettings: vi.fn(() => new Promise(() => undefined)),
    },
  };
});

const mocked = vi.mocked(api);

const user: AuthUser = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'ada@example.com',
  username: 'ada',
  emailVerified: false,
  emailVerifiedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
};

const VALID_TOKEN = 'A'.repeat(43);

function renderWithRouter(ui: ReactElement) {
  return render(<MemoryRouter>{ui}</MemoryRouter>);
}

beforeEach(() => {
  vi.clearAllMocks();
  useAuthStore.setState({ status: 'anonymous', user: null, error: null, invite: false });
  useSettingsStore.setState({ settings: null, status: 'idle', language: 'en' });
});

describe('LoginForm', () => {
  it('validates required fields without calling the API', async () => {
    renderWithRouter(<LoginForm onSuccess={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByText('Enter your email or username.')).toBeInTheDocument();
    expect(screen.getByText('Enter a password.')).toBeInTheDocument();
    expect(mocked.login).not.toHaveBeenCalled();
  });

  it('logs in and reports the user', async () => {
    mocked.login.mockResolvedValue(user);
    const onSuccess = vi.fn();
    renderWithRouter(<LoginForm onSuccess={onSuccess} />);
    await userEvent.type(screen.getByLabelText('Email or username'), 'ada');
    await userEvent.type(screen.getByLabelText('Password'), 'correct horse');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(user));
    expect(mocked.login).toHaveBeenCalledWith({ identifier: 'ada', password: 'correct horse' });
    expect(useAuthStore.getState().status).toBe('authenticated');
  });

  it('shows the server error for wrong credentials', async () => {
    mocked.login.mockRejectedValue(new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid credentials'));
    const onSuccess = vi.fn();
    renderWithRouter(<LoginForm onSuccess={onSuccess} />);
    await userEvent.type(screen.getByLabelText('Email or username'), 'ada');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong password');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong email/username or password.');
    expect(onSuccess).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Log in' })).toBeEnabled();
  });

  it('shows the retry delay when rate limited', async () => {
    mocked.login.mockRejectedValue(
      new ApiError(429, 'RATE_LIMITED', 'Too many requests', { retryAfterSeconds: 42 }),
    );
    renderWithRouter(<LoginForm onSuccess={vi.fn()} />);
    await userEvent.type(screen.getByLabelText('Email or username'), 'ada');
    await userEvent.type(screen.getByLabelText('Password'), 'whatever1');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Try again in 42s.');
  });
});

describe('RegisterForm', () => {
  it('validates fields live once they are left', async () => {
    renderWithRouter(<RegisterForm onSuccess={vi.fn()} />);
    const email = screen.getByLabelText('Email');
    await userEvent.type(email, 'not-an-email');
    expect(screen.queryByText('That doesn’t look like an email address.')).not.toBeInTheDocument();
    await userEvent.tab();
    expect(screen.getByText('That doesn’t look like an email address.')).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Username'), '1ab');
    await userEvent.tab();
    expect(screen.getByText('Must start with a letter.')).toBeInTheDocument();

    // Fixing a value clears its message immediately.
    await userEvent.clear(email);
    await userEvent.type(email, 'ada@example.com');
    expect(screen.queryByText('That doesn’t look like an email address.')).not.toBeInTheDocument();
  });

  it('marks the username rules as they are met', async () => {
    renderWithRouter(<RegisterForm onSuccess={vi.fn()} />);
    await userEvent.type(screen.getByLabelText('Username'), 'ada_9');
    const rules = screen.getAllByRole('listitem');
    expect(rules.map((rule) => rule.getAttribute('data-ok'))).toEqual(['true', 'true', 'true']);
  });

  it('rejects a password that matches the username', async () => {
    renderWithRouter(<RegisterForm onSuccess={vi.fn()} />);
    await userEvent.type(screen.getByLabelText('Email'), 'ada@example.com');
    await userEvent.type(screen.getByLabelText('Username'), 'adalovelace');
    await userEvent.type(screen.getByLabelText('Password'), 'adalovelace');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(
      await screen.findByText('Don’t use your username or email as your password.'),
    ).toBeInTheDocument();
    expect(mocked.register).not.toHaveBeenCalled();
  });

  it('submits normalized values', async () => {
    mocked.register.mockResolvedValue(user);
    const onSuccess = vi.fn();
    renderWithRouter(<RegisterForm onSuccess={onSuccess} />);
    await userEvent.type(screen.getByLabelText('Email'), '  Ada@Example.COM ');
    await userEvent.type(screen.getByLabelText('Username'), 'ada');
    await userEvent.type(screen.getByLabelText('Password'), 'a long passphrase');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(user));
    expect(mocked.register).toHaveBeenCalledWith({
      email: 'ada@example.com',
      username: 'ada',
      password: 'a long passphrase',
    });
  });

  it('shows "taken" errors from the server on the right fields', async () => {
    mocked.register.mockRejectedValue(
      new ApiError(409, 'DUPLICATE_ACCOUNT', 'Duplicate', {
        fields: { username: 'username.taken' },
      }),
    );
    renderWithRouter(<RegisterForm onSuccess={vi.fn()} />);
    await userEvent.type(screen.getByLabelText('Email'), 'ada@example.com');
    await userEvent.type(screen.getByLabelText('Username'), 'ada');
    await userEvent.type(screen.getByLabelText('Password'), 'a long passphrase');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('That username is taken.')).toBeInTheDocument();
  });
});

describe('on a server for invited players', () => {
  beforeEach(() => useAuthStore.setState({ invite: true }));

  it('signs up with a code, a name and a password, without an email address', async () => {
    mocked.register.mockResolvedValue({ ...user, emailVerified: true });
    const onSuccess = vi.fn();
    renderWithRouter(<RegisterForm onSuccess={onSuccess} />);
    expect(screen.queryByLabelText('Email')).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Username'), 'ada');
    await userEvent.type(screen.getByLabelText('Password'), 'a long passphrase');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('Enter your invite code.')).toBeInTheDocument();
    expect(mocked.register).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText('Invite code'), ' k7qm-4xwd ');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(mocked.register).toHaveBeenCalledWith({
      inviteCode: 'k7qm-4xwd',
      username: 'ada',
      password: 'a long passphrase',
    });
  });

  it('says so when the code is wrong', async () => {
    mocked.register.mockRejectedValue(
      new ApiError(400, 'VALIDATION_ERROR', 'Wrong code', {
        fields: { inviteCode: 'invite.wrong' },
      }),
    );
    renderWithRouter(<RegisterForm onSuccess={vi.fn()} />);
    await userEvent.type(screen.getByLabelText('Invite code'), 'K7QM-4XWE');
    await userEvent.type(screen.getByLabelText('Username'), 'ada');
    await userEvent.type(screen.getByLabelText('Password'), 'a long passphrase');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('That invite code isn’t right.')).toBeInTheDocument();
  });

  it('logs in with the name, and never mentions an email address', async () => {
    mocked.login.mockRejectedValue(new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid credentials'));
    const { container } = renderWithRouter(<LoginForm onSuccess={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByText('Enter your username.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Username'), 'ada');
    await userEvent.type(screen.getByLabelText('Password'), 'nope');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong username or password.');
    expect(screen.queryByText('Forgot password?')).not.toBeInTheDocument();
    expect(container).not.toHaveTextContent(/email/i);
  });
});

describe('ForgotPasswordForm', () => {
  it('requires a valid email', async () => {
    renderWithRouter(<ForgotPasswordForm />);
    await userEvent.type(screen.getByLabelText('Email'), 'nope');
    await userEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(await screen.findByText('That doesn’t look like an email address.')).toBeInTheDocument();
    expect(mocked.forgotPassword).not.toHaveBeenCalled();
  });

  it('shows the same confirmation after sending', async () => {
    mocked.forgotPassword.mockResolvedValue({ ok: true });
    renderWithRouter(<ForgotPasswordForm />);
    await userEvent.type(screen.getByLabelText('Email'), 'Someone@Example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(await screen.findByRole('heading', { name: 'Check your inbox' })).toBeInTheDocument();
    expect(mocked.forgotPassword).toHaveBeenCalledWith('someone@example.com');
  });

  it('shows request errors', async () => {
    mocked.forgotPassword.mockRejectedValue(
      new ApiError(429, 'RATE_LIMITED', 'Too many requests', { retryAfterSeconds: 60 }),
    );
    renderWithRouter(<ForgotPasswordForm />);
    await userEvent.type(screen.getByLabelText('Email'), 'someone@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts.');
  });
});

describe('ResetPasswordForm', () => {
  it('requires matching passwords', async () => {
    const onDone = vi.fn();
    renderWithRouter(<ResetPasswordForm token={VALID_TOKEN} onDone={onDone} />);
    await userEvent.type(screen.getByLabelText('New password'), 'a long passphrase');
    await userEvent.type(screen.getByLabelText('Repeat new password'), 'a different one');
    await userEvent.click(screen.getByRole('button', { name: 'Set new password' }));
    expect(await screen.findByText('Passwords don’t match.')).toBeInTheDocument();
    expect(mocked.resetPassword).not.toHaveBeenCalled();
  });

  it('enforces the password rules', async () => {
    renderWithRouter(<ResetPasswordForm token={VALID_TOKEN} onDone={vi.fn()} />);
    await userEvent.type(screen.getByLabelText('New password'), 'short');
    await userEvent.type(screen.getByLabelText('Repeat new password'), 'short');
    await userEvent.click(screen.getByRole('button', { name: 'Set new password' }));
    expect(await screen.findByText('At least 8 characters.')).toBeInTheDocument();
    expect(mocked.resetPassword).not.toHaveBeenCalled();
  });

  it('resets the password', async () => {
    mocked.resetPassword.mockResolvedValue({ ok: true });
    const onDone = vi.fn();
    renderWithRouter(<ResetPasswordForm token={VALID_TOKEN} onDone={onDone} />);
    await userEvent.type(screen.getByLabelText('New password'), 'a long passphrase');
    await userEvent.type(screen.getByLabelText('Repeat new password'), 'a long passphrase');
    await userEvent.click(screen.getByRole('button', { name: 'Set new password' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(mocked.resetPassword).toHaveBeenCalledWith(VALID_TOKEN, 'a long passphrase');
  });

  it('explains a used link and offers a new one', async () => {
    mocked.resetPassword.mockRejectedValue(new ApiError(400, 'TOKEN_USED', 'Token used'));
    renderWithRouter(<ResetPasswordForm token={VALID_TOKEN} onDone={vi.fn()} />);
    await userEvent.type(screen.getByLabelText('New password'), 'a long passphrase');
    await userEvent.type(screen.getByLabelText('Repeat new password'), 'a long passphrase');
    await userEvent.click(screen.getByRole('button', { name: 'Set new password' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This link has already been used.');
    expect(screen.getByRole('link', { name: 'Request a new link' })).toHaveAttribute(
      'href',
      '/forgot-password',
    );
  });

  it('rejects a malformed token without calling the API', async () => {
    renderWithRouter(<ResetPasswordForm token="bad" onDone={vi.fn()} />);
    await userEvent.type(screen.getByLabelText('New password'), 'a long passphrase');
    await userEvent.type(screen.getByLabelText('Repeat new password'), 'a long passphrase');
    await userEvent.click(screen.getByRole('button', { name: 'Set new password' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This link is invalid');
    expect(mocked.resetPassword).not.toHaveBeenCalled();
  });
});
