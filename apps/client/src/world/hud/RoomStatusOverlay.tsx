import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { Button } from '../../components/Button';
import { buttonClass } from '../../components/button-class';
import { Alert, Spinner } from '../../components/Feedback';
import { TextField } from '../../components/TextField';
import { useT } from '../../i18n';
import { roomConnection, useRoomStore } from '../net/room-store';

/** Full-screen states of the room connection: joining, password, errors, removal. */
export function RoomStatusOverlay({ code }: { code: string }) {
  const t = useT();
  const status = useRoomStore((s) => s.status);
  const error = useRoomStore((s) => s.error);
  const retryAfterSeconds = useRoomStore((s) => s.retryAfterSeconds);
  const needsPassword = useRoomStore((s) => s.needsPassword);
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (
    status === 'connected' ||
    status === 'reconnecting' ||
    status === 'reconnected' ||
    status === 'idle'
  ) {
    return null;
  }

  async function submitPassword(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    await roomConnection.join(code, password);
    setSubmitting(false);
  }

  const lobby = (
    <Link to="/online" className={buttonClass({ variant: 'ghost', size: 'sm' })}>
      {t('lobby.backToLobby')}
    </Link>
  );

  let body;
  if (status === 'joining') {
    body = (
      <>
        <Spinner large label={t('room.joining')} />
        <p>{t('room.joining')}</p>
      </>
    );
  } else if (status === 'error' && needsPassword) {
    body = (
      <form className="form" onSubmit={(e) => void submitPassword(e)} data-testid="room-password">
        <h2>{t('room.passwordTitle')}</h2>
        <TextField
          label={t('lobby.password')}
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={error === 'ROOM_PASSWORD_WRONG' ? t('error.ROOM_PASSWORD_WRONG') : undefined}
          autoFocus
          autoComplete="off"
        />
        <Button type="submit" variant="primary" loading={submitting} disabled={!password}>
          {t('room.join')}
        </Button>
        {lobby}
      </form>
    );
  } else {
    const message =
      status === 'error'
        ? t(`error.${error ?? 'NETWORK_ERROR'}`, { seconds: retryAfterSeconds ?? 60 })
        : t(`room.status.${status}`);
    body = (
      <>
        <Alert tone="error">
          <span data-testid="room-status-message">{message}</span>
        </Alert>
        {(status === 'failed' || status === 'error' || status === 'closed') && (
          <Button variant="primary" onClick={() => void roomConnection.join(code)}>
            {status === 'failed' ? t('room.rejoin') : t('common.retry')}
          </Button>
        )}
        {lobby}
      </>
    );
  }

  return (
    <div className="world__overlay" data-testid="room-overlay" data-status={status}>
      <div className="world__card">{body}</div>
    </div>
  );
}
