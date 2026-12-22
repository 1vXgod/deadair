import {
  CHAT_MESSAGE_MAX_LENGTH,
  ROOM_CAPACITY_MAX,
  ROOM_CAPACITY_MIN,
  type ChatEntry,
} from '@deadair/shared';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Button } from '../../components/Button';
import { Alert } from '../../components/Feedback';
import { Icon } from '../../components/Icon';
import { useErrorMessage, useLanguage, useT } from '../../i18n';
import { api } from '../../lib/api';
import { useAuthStore } from '../../stores/auth';
import { roomConnection, useRoomStore, type PlayerView } from '../net/room-store';
import { useVoiceStore, voice } from '../net/voice';

function inviteLink(code: string): string {
  return `${location.origin}/play?room=${code}`;
}

/** Top-left: room name, code, copy-invite-link and player count. */
export function RoomBar() {
  const t = useT();
  const room = useRoomStore((s) => s.room);
  const count = useRoomStore((s) => s.players.length);
  const [copied, setCopied] = useState<'ok' | 'fail' | null>(null);
  if (!room) return null;

  async function copy() {
    if (!room) return;
    try {
      await navigator.clipboard.writeText(inviteLink(room.code));
      setCopied('ok');
    } catch {
      setCopied('fail');
    }
    setTimeout(() => setCopied(null), 2000);
  }

  return (
    <div className="room-bar" data-testid="room-bar">
      <div className="hud__title">{room.name}</div>
      <div className="hud__row">
        <span className="hud__code" data-testid="room-code">
          {room.code}
        </span>
        <button type="button" className="hud__btn" onClick={() => void copy()}>
          {copied === 'ok'
            ? t('room.copied')
            : copied === 'fail'
              ? t('room.copyFailed')
              : t('room.copyInvite')}
        </button>
        <span className="hud__muted" data-testid="player-count">
          {t('room.players', { count, capacity: room.capacity })}
        </span>
      </div>
      {copied === 'fail' && <div className="hud__muted">{inviteLink(room.code)}</div>}
    </div>
  );
}

/** Top-centre (thin, above the action): reconnection state. */
export function ConnectionBanner() {
  const t = useT();
  const status = useRoomStore((s) => s.status);
  if (status === 'reconnecting')
    return (
      <div className="hud-banner" role="status" data-testid="net-banner">
        <span className="spinner" aria-hidden="true" /> {t('room.reconnecting')}
      </div>
    );
  if (status === 'reconnected')
    return (
      <div className="hud-banner hud-banner--ok" role="status" data-testid="net-banner">
        {t('room.reconnected')}
      </div>
    );
  return null;
}

function formatTime(at: number, language: string) {
  return new Date(at).toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' });
}

function ChatLine({ entry }: { entry: ChatEntry }) {
  const t = useT();
  const language = useLanguage();
  const time = <span className="chat__time">{formatTime(entry.at, language)}</span>;
  if (entry.kind === 'system') {
    return (
      <li className="chat__line chat__line--system">
        {time} {t(`room.system.${entry.event}`, { name: entry.name })}
      </li>
    );
  }
  // Rendered as React text: never as HTML.
  return (
    <li className="chat__line">
      {time} <strong>{entry.name}</strong> {entry.text}
    </li>
  );
}

/**
 * Bottom-left chat. Enter opens it (the page releases the pointer), Enter sends,
 * Esc closes. Shows the last 50 lines.
 */
export function ChatBox({
  open,
  docked = false,
  onClose,
}: {
  open: boolean;
  /** In the lobby the input is always there. */
  docked?: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const chat = useRoomStore((s) => s.chat);
  const chatError = useRoomStore((s) => s.chatError);
  const me = useRoomStore((s) => s.players.find((p) => p.sessionId === s.sessionId));
  const [text, setText] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLOListElement>(null);

  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [chat.length, open]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = text.trim();
    if (trimmed) roomConnection.sendChat(trimmed);
    setText('');
    if (!docked) onClose();
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape' && !docked) {
      event.preventDefault();
      setText('');
      onClose();
    }
  }

  const errorKey =
    chatError === 'chat_rate_limited'
      ? 'room.chat.rateLimited'
      : chatError === 'chat_muted'
        ? 'room.chat.muted'
        : chatError === 'not_host'
          ? 'room.notHost'
          : chatError
            ? 'room.chat.invalid'
            : null;

  return (
    <div
      className={`hud chat${docked ? ' chat--docked' : ''}${open ? ' chat--open' : ''}`}
      data-testid="chat"
    >
      <ol className="chat__list" ref={list} aria-live="polite" aria-label={t('room.chat.title')}>
        {chat.slice(-50).map((entry) => (
          <ChatLine key={entry.id} entry={entry} />
        ))}
      </ol>
      {errorKey && <div className="chat__error">{t(errorKey)}</div>}
      {open || docked ? (
        <form onSubmit={submit} className="chat__form">
          <input
            ref={input}
            className="chat__input"
            value={text}
            maxLength={CHAT_MESSAGE_MAX_LENGTH}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
            onBlur={docked ? undefined : onClose}
            disabled={me?.muted}
            placeholder={me?.muted ? t('room.chat.muted') : t('room.chat.placeholder')}
            aria-label={t('room.chat.placeholder')}
            data-testid="chat-input"
          />
        </form>
      ) : (
        <div className="hud__muted chat__hint">{t('room.chat.hint')}</div>
      )}
    </div>
  );
}

/** Bottom-right voice controls. The microphone is requested only by "Join voice". */
export function VoiceControls({ code, openMic }: { code: string; openMic: boolean }) {
  const t = useT();
  const status = useVoiceStore((s) => s.status);
  const transmitting = useVoiceStore((s) => s.transmitting);
  const canPublish = useVoiceStore((s) => s.canPublish);
  const remoteTracks = useVoiceStore((s) => s.remoteTracks);

  return (
    <div
      className="voice"
      data-testid="voice"
      data-voice-status={status}
      data-remote-tracks={remoteTracks}
    >
      {status === 'off' || status === 'error' || status === 'denied' || status === 'unavailable' ? (
        <>
          {status !== 'off' && <div className="hud__muted">{t(`room.voice.${status}`)}</div>}
          <button
            type="button"
            className="hud__btn"
            onClick={() => void voice.join(code)}
            data-testid="join-voice"
          >
            {status === 'off' ? t('room.voice.join') : t('common.retry')}
          </button>
        </>
      ) : status === 'connecting' ? (
        <div className="hud__muted">
          <span className="spinner" aria-hidden="true" /> {t('room.voice.connecting')}
        </div>
      ) : (
        <>
          <div className={`voice__mic${transmitting ? ' voice__mic--live' : ''}`}>
            {!canPublish
              ? t('room.voice.hostMuted')
              : transmitting
                ? t('room.voice.live')
                : openMic
                  ? t('room.voice.openMic')
                  : t('room.voice.pushToTalk')}
          </div>
          <button type="button" className="hud__btn" onClick={() => voice.leave()}>
            {t('room.voice.leave')}
          </button>
        </>
      )}
    </div>
  );
}

function PlayerRow({
  player,
  amHost,
  isMe,
}: {
  player: PlayerView;
  amHost: boolean;
  isMe: boolean;
}) {
  const t = useT();
  const localMuted = useVoiceStore((s) => s.localMuted[player.userId] ?? false);
  const volume = useVoiceStore((s) => s.volumes[player.userId] ?? 100);
  const blocked = useVoiceStore((s) => s.blocked[player.userId] ?? false);
  const [blockError, setBlockError] = useState(false);

  async function toggleBlock() {
    setBlockError(false);
    try {
      if (blocked) await api.unblock(player.userId);
      else await api.block(player.userId);
      voice.setBlocked(player.userId, !blocked);
    } catch {
      setBlockError(true);
    }
  }

  return (
    <li className="players__row" data-testid="player-row" data-name={player.displayName}>
      <div className="players__name">
        {player.isHost && (
          <span className="players__host" title={t('room.host')}>
            <Icon name="crown" size={15} />
          </span>
        )}
        <strong>{player.displayName}</strong>
        {isMe && <span className="hud__muted">{t('room.you')}</span>}
        {player.ready && <span className="players__tag">{t('room.ready')}</span>}
        {player.muted && <span className="players__tag">{t('room.muted')}</span>}
        {!player.connected && <span className="players__tag">{t('room.reconnectingTag')}</span>}
        {player.speaking && (
          <span className="players__tag players__tag--live">
            <Icon name="mic" size={12} />
          </span>
        )}
      </div>
      {!isMe && (
        <div className="players__actions">
          <label className="players__volume">
            <span className="sr-only">{t('room.volume', { name: player.displayName })}</span>
            <input
              type="range"
              min={0}
              max={100}
              value={volume}
              onChange={(e) => voice.setVolume(player.userId, Number(e.target.value))}
            />
          </label>
          <button
            type="button"
            className="hud__btn"
            onClick={() => voice.setLocalMute(player.userId, !localMuted)}
          >
            {localMuted ? t('room.unmuteLocal') : t('room.muteLocal')}
          </button>
          <button type="button" className="hud__btn" onClick={() => void toggleBlock()}>
            {blocked ? t('room.unblock') : t('room.block')}
          </button>
          {amHost && (
            <>
              <button
                type="button"
                className="hud__btn"
                onClick={() => roomConnection.mute(player.sessionId, !player.muted)}
              >
                {player.muted ? t('room.hostUnmute') : t('room.hostMute')}
              </button>
              <button
                type="button"
                className="hud__btn"
                onClick={() => roomConnection.transferHost(player.sessionId)}
              >
                {t('room.makeHost')}
              </button>
              <button
                type="button"
                className="hud__btn hud__btn--danger"
                onClick={() => roomConnection.kick(player.sessionId)}
                data-testid="kick"
              >
                {t('room.kick')}
              </button>
            </>
          )}
          {blockError && <span className="chat__error">{t('room.blockFailed')}</span>}
        </div>
      )}
    </li>
  );
}

export function RoomSettings({ onDone }: { onDone: () => void }) {
  const t = useT();
  const errorMessage = useErrorMessage();
  const room = useRoomStore((s) => s.room);
  const [name, setName] = useState(room?.name ?? '');
  const [capacity, setCapacity] = useState(room?.capacity ?? ROOM_CAPACITY_MAX);
  const [visibility, setVisibility] = useState(room?.visibility ?? 'public');
  const [password, setPassword] = useState('');
  const [removePassword, setRemovePassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!room) return null;

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!room) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await api.updateRoom(room.code, {
        name,
        capacity,
        visibility,
        ...(removePassword ? { password: null } : password ? { password } : {}),
      });
      roomConnection.updateRoomSummary(updated);
      onDone();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="players__settings" onSubmit={(e) => void save(e)}>
      <label>
        {t('lobby.roomName')}
        <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} required />
      </label>
      <label>
        {t('lobby.capacity')}
        <input
          type="number"
          min={Math.max(ROOM_CAPACITY_MIN, useRoomStore.getState().players.length)}
          max={ROOM_CAPACITY_MAX}
          value={capacity}
          onChange={(e) => setCapacity(Number(e.target.value))}
        />
      </label>
      <label>
        {t('lobby.visibility')}
        <select
          value={visibility}
          onChange={(e) => setVisibility(e.target.value === 'private' ? 'private' : 'public')}
        >
          <option value="public">{t('lobby.public')}</option>
          <option value="private">{t('lobby.private')}</option>
        </select>
      </label>
      <label>
        {room.hasPassword ? t('room.newPassword') : t('lobby.password')}
        <input
          type="password"
          value={password}
          disabled={removePassword}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
        />
      </label>
      {room.hasPassword && (
        <label className="players__check">
          <input
            type="checkbox"
            checked={removePassword}
            onChange={(e) => setRemovePassword(e.target.checked)}
          />
          {t('room.removePassword')}
        </label>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      <div className="hud__row">
        <Button type="submit" size="sm" variant="primary" loading={saving}>
          {t('common.save')}
        </Button>
        <Button size="sm" variant="ghost" onClick={onDone}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  );
}

/** Tab: the player list, with ready toggle, voice mixing, blocking and host controls. */
export function PlayerList({ onClose }: { onClose: () => void }) {
  const t = useT();
  const players = useRoomStore((s) => s.players);
  const sessionId = useRoomStore((s) => s.sessionId);
  const userId = useAuthStore((s) => s.user?.id);
  const me = players.find((p) => p.sessionId === sessionId);
  const amHost = me?.isHost ?? false;
  const [editing, setEditing] = useState(false);

  return (
    <div
      className="hud hud--panel players"
      role="dialog"
      aria-label={t('room.playerList')}
      data-testid="player-list"
    >
      <div className="hud__row players__head">
        <strong>{t('room.playerList')}</strong>
        <button type="button" className="hud__btn" onClick={onClose} aria-label={t('common.close')}>
          <Icon name="x" size={16} />
        </button>
      </div>
      <div className="hud__row">
        <button
          type="button"
          className="hud__btn"
          onClick={() => roomConnection.setReady(!(me?.ready ?? false))}
          data-testid="ready"
        >
          {me?.ready ? t('room.notReady') : t('room.setReady')}
        </button>
        {amHost && !editing && (
          <button type="button" className="hud__btn" onClick={() => setEditing(true)}>
            {t('room.editSettings')}
          </button>
        )}
      </div>
      {editing && <RoomSettings onDone={() => setEditing(false)} />}
      <ul className="players__list">
        {players.map((p) => (
          <PlayerRow
            key={p.sessionId}
            player={p}
            amHost={amHost}
            isMe={p.sessionId === sessionId || p.userId === userId}
          />
        ))}
      </ul>
      <div className="hud__muted">{t('room.playerListHint')}</div>
    </div>
  );
}
