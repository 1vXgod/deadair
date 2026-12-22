import {
  createRoomSchema,
  ROOM_CAPACITY_DEFAULT,
  ROOM_CAPACITY_MAX,
  ROOM_CAPACITY_MIN,
  roomCodeSchema,
  type RoomSummary,
} from '@deadair/shared';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '../components/Button';
import { Alert, Spinner } from '../components/Feedback';
import { Icon } from '../components/Icon';
import { TextField } from '../components/TextField';
import { useFormErrors } from '../features/auth/useFormErrors';
import { useErrorMessage, useT } from '../i18n';
import { api } from '../lib/api';
import { useAuthStore } from '../stores/auth';
import { roomConnection, useRoomStore } from '../world/net/room-store';
import { PageTitle } from './PageTitle';

type ListState =
  | { kind: 'loading' }
  | { kind: 'ready'; rooms: RoomSummary[] }
  | { kind: 'error'; message: string };

function goToRoom(navigate: ReturnType<typeof useNavigate>, code: string) {
  void navigate(`/play?room=${encodeURIComponent(code)}`);
}

function QuickPlay() {
  const t = useT();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    // Seat reserved and consumed here; the world page keeps this connection.
    const code = await roomConnection.quickPlay();
    if (code) goToRoom(navigate, code);
    else {
      setBusy(false);
      const { error: code, retryAfterSeconds } = useRoomStore.getState();
      setError(t(`error.${code ?? 'NETWORK_ERROR'}`, { seconds: retryAfterSeconds ?? 60 }));
    }
  }

  return (
    <section className="card lobby__card">
      <h2>{t('lobby.quickPlay')}</h2>
      <p className="muted">{t('lobby.quickPlayHint')}</p>
      <Button
        variant="primary"
        size="lg"
        loading={busy}
        onClick={() => void run()}
        data-testid="quick-play"
      >
        <Icon name="play" />
        {t('lobby.quickPlay')}
      </Button>
      {error && <Alert tone="error">{error}</Alert>}
    </section>
  );
}

function JoinByCode() {
  const t = useT();
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | undefined>();

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = roomCodeSchema.safeParse(code.trim().toUpperCase());
    if (!parsed.success) {
      setError(t('validation.room.codeInvalid'));
      return;
    }
    goToRoom(navigate, parsed.data);
  }

  return (
    <section className="card lobby__card">
      <h2>{t('lobby.joinByCode')}</h2>
      <form className="form" onSubmit={submit} noValidate>
        <TextField
          label={t('lobby.code')}
          value={code}
          maxLength={5}
          autoComplete="off"
          spellCheck={false}
          style={{ textTransform: 'uppercase', letterSpacing: '0.2em' }}
          onChange={(e) => {
            setCode(e.target.value);
            setError(undefined);
          }}
          error={error}
          data-testid="join-code"
        />
        <Button type="submit" data-testid="join-code-submit">
          {t('room.join')}
        </Button>
      </form>
    </section>
  );
}

function CreateRoom() {
  const t = useT();
  const navigate = useNavigate();
  const errors = useFormErrors<'name' | 'capacity' | 'password' | 'visibility'>();
  const [name, setName] = useState('');
  const [visibility, setVisibility] = useState<'public' | 'private'>('public');
  const [capacity, setCapacity] = useState<number>(ROOM_CAPACITY_DEFAULT);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    errors.reset();
    const input = { name: name.trim(), visibility, capacity, password };
    const parsed = createRoomSchema.safeParse(input);
    if (!parsed.success) {
      errors.fromZod(parsed.error);
      return;
    }
    setBusy(true);
    try {
      const room = await api.createRoom(input);
      goToRoom(navigate, room.code);
    } catch (e) {
      errors.fromApi(e);
      setBusy(false);
    }
  }

  return (
    <section className="card lobby__card">
      <h2>{t('lobby.create')}</h2>
      <form className="form" onSubmit={(e) => void submit(e)} noValidate>
        <TextField
          label={t('lobby.roomName')}
          value={name}
          maxLength={40}
          onChange={(e) => setName(e.target.value)}
          error={errors.fieldError('name')}
          data-testid="create-name"
        />
        <div className="segmented" role="radiogroup" aria-label={t('lobby.visibility')}>
          {(['public', 'private'] as const).map((v) => (
            <label key={v} className="segmented__option">
              <input
                type="radio"
                name="visibility"
                checked={visibility === v}
                onChange={() => setVisibility(v)}
              />
              <span>{t(`lobby.${v}`)}</span>
            </label>
          ))}
        </div>
        <div className="settings-row">
          <label className="settings-row__label" htmlFor="create-capacity">
            {t('lobby.capacity')}
          </label>
          <div className="range">
            <input
              id="create-capacity"
              type="range"
              min={ROOM_CAPACITY_MIN}
              max={ROOM_CAPACITY_MAX}
              value={capacity}
              onChange={(e) => setCapacity(Number(e.target.value))}
            />
            <output htmlFor="create-capacity">{capacity}</output>
          </div>
        </div>
        <TextField
          label={t('lobby.passwordOptional')}
          type="password"
          value={password}
          autoComplete="new-password"
          onChange={(e) => setPassword(e.target.value)}
          error={errors.fieldError('password')}
        />
        {errors.formError && <Alert tone="error">{errors.formError}</Alert>}
        <Button type="submit" variant="primary" loading={busy} data-testid="create-submit">
          {t('lobby.createSubmit')}
        </Button>
      </form>
    </section>
  );
}

function RoomBrowser() {
  const t = useT();
  const errorMessage = useErrorMessage();
  const navigate = useNavigate();
  const [state, setState] = useState<ListState>({ kind: 'loading' });

  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    api.listRooms().then(
      (rooms) => active && setState({ kind: 'ready', rooms }),
      (e: unknown) => active && setState({ kind: 'error', message: errorMessage(e) }),
    );
    return () => {
      active = false;
    };
  }, [attempt, errorMessage]);

  const load = useCallback(() => {
    setState({ kind: 'loading' });
    setAttempt((n) => n + 1);
  }, []);

  return (
    <section className="card lobby__card lobby__browser">
      <div className="lobby__browser-head">
        <h2>{t('lobby.browser')}</h2>
        <Button size="sm" onClick={load} disabled={state.kind === 'loading'}>
          {t('lobby.refresh')}
        </Button>
      </div>
      {state.kind === 'loading' && <Spinner large label={t('common.loading')} />}
      {state.kind === 'error' && (
        <>
          <Alert tone="error">{state.message}</Alert>
          <Button size="sm" onClick={load}>
            {t('common.retry')}
          </Button>
        </>
      )}
      {state.kind === 'ready' && state.rooms.length === 0 && (
        <p className="muted">{t('lobby.noRooms')}</p>
      )}
      {state.kind === 'ready' && state.rooms.length > 0 && (
        <ul className="lobby__rooms" data-testid="room-list">
          {state.rooms.map((room) => {
            const full = room.playerCount >= room.capacity;
            return (
              <li key={room.id} className="lobby__room">
                <span>
                  <strong>{room.name}</strong>
                  <span className="muted">
                    {' '}
                    {t('lobby.hostedBy', { name: room.hostUsername })}
                    {room.hasPassword ? ` · ${t('lobby.locked')}` : ''}
                  </span>
                </span>
                <span className="muted">
                  {t('room.players', { count: room.playerCount, capacity: room.capacity })}
                </span>
                <Button size="sm" disabled={full} onClick={() => goToRoom(navigate, room.code)}>
                  {full ? t('lobby.full') : t('room.join')}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Play: create a room, quick play, join by code, room browser. Online play needs a verified email. */
export function LobbyPage() {
  const t = useT();
  const verified = useAuthStore((s) => s.user?.emailVerified ?? false);

  // Start downloading the 3D world (three.js, Rapier) while the player picks a room,
  // so entering it doesn't wait for the chunk.
  useEffect(() => {
    void import('../world/WorldPage').catch(() => undefined);
  }, []);

  return (
    <div className="page-enter lobby">
      <PageTitle title={t('lobby.title')} />
      {!verified ? (
        <Alert tone="info">
          <span data-testid="verify-to-play">{t('lobby.verifyToPlay')}</span>
        </Alert>
      ) : (
        <div className="lobby__grid">
          <CreateRoom />
          <div className="lobby__side">
            <QuickPlay />
            <JoinByCode />
          </div>
          <RoomBrowser />
        </div>
      )}
    </div>
  );
}
