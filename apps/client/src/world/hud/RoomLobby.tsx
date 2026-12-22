import { ROUND_SECONDS_CHOICES } from '@deadair/shared';
import { useState } from 'react';
import { Button } from '../../components/Button';
import { Icon } from '../../components/Icon';
import { Logo } from '../../components/Brand';
import { SettingsForm } from '../../features/settings/SettingsForm';
import { useT } from '../../i18n';
import { useGameStore } from '../game-store';
import { roomConnection, useRoomStore } from '../net/room-store';
import { helmetColor } from '../helmet';
import { PlayerVolumes } from './PlayerVolume';
import { RoomBar, RoomSettings, VoiceControls } from './RoomHud';

/** Before a round: who is here, who is ready, how long the round lasts. */
export function RoomLobby({
  code,
  openMic,
  onStart,
  onLeave,
}: {
  code: string;
  openMic: boolean;
  /** Called inside the click, so the page may capture the mouse at once. */
  onStart: () => void;
  onLeave: () => void;
}) {
  const t = useT();
  const players = useRoomStore((s) => s.players);
  const sessionId = useRoomStore((s) => s.sessionId);
  const roundSeconds = useGameStore((s) => s.view.roundSeconds);
  const [tab, setTab] = useState<'lobby' | 'settings'>('lobby');
  const [editing, setEditing] = useState(false);
  const me = players.find((p) => p.sessionId === sessionId);
  const amHost = me?.isHost ?? false;
  const ready = players.filter((p) => p.ready || p.isHost).length;

  return (
    <div className="rl" data-testid="room-lobby">
      <div className="rl__panel">
        <div className="rl__brand">
          <Logo />
        </div>
        <div className="rl__tabs" role="tablist">
          {(['lobby', 'settings'] as const).map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
            >
              {t(id === 'lobby' ? 'game.lobby.tab' : 'menu.settings')}
            </button>
          ))}
        </div>

        {tab === 'settings' ? (
          <div className="rl__scroll">
            <SettingsForm compact players={<PlayerVolumes />} />
          </div>
        ) : (
          <div className="rl__scroll">
            <RoomBar />
            {editing && <RoomSettings onDone={() => setEditing(false)} />}
            <ul className="rl__players" data-testid="lobby-players">
              {players.map((p) => (
                <li key={p.sessionId} data-name={p.displayName} data-ready={p.ready}>
                  <span
                    className={`rl__dot${p.connected ? '' : ' rl__dot--off'}`}
                    title={p.connected ? t('game.lobby.online') : t('room.reconnectingTag')}
                  />
                  <span
                    className="rl__helmet"
                    style={{ background: helmetColor(p.userId) }}
                    aria-hidden="true"
                  />
                  <span className="rl__name">
                    {p.displayName}
                    {p.sessionId === sessionId && <small>{t('room.you')}</small>}
                  </span>
                  {p.speaking && <Icon name="mic" size={15} />}
                  {p.isHost ? (
                    <span className="rl__host" title={t('room.host')}>
                      <Icon name="crown" size={17} />
                    </span>
                  ) : (
                    <span className={`rl__ready${p.ready ? ' rl__ready--on' : ''}`}>
                      {p.ready ? t('room.ready') : t('game.lobby.waiting')}
                    </span>
                  )}
                </li>
              ))}
            </ul>

            <div className="rl__row">
              <span className="rl__label">{t('game.lobby.duration')}</span>
              {amHost ? (
                <div className="segmented" role="radiogroup" aria-label={t('game.lobby.duration')}>
                  {ROUND_SECONDS_CHOICES.map((seconds) => (
                    <label key={seconds} className="segmented__option">
                      <input
                        type="radio"
                        name="round-length"
                        checked={roundSeconds === seconds}
                        onChange={() => roomConnection.setRoundSeconds(seconds)}
                      />
                      <span>{t('game.lobby.minutes', { count: seconds / 60 })}</span>
                    </label>
                  ))}
                </div>
              ) : (
                <strong>{t('game.lobby.minutes', { count: Math.round(roundSeconds / 60) })}</strong>
              )}
            </div>
            <VoiceControls code={code} openMic={openMic} />
          </div>
        )}

        <div className="rl__actions">
          {amHost ? (
            <>
              <Button variant="primary" size="lg" block onClick={onStart} data-testid="start-game">
                {t('game.lobby.start')}
              </Button>
              <p className="muted">
                {players.length === 1
                  ? t('game.lobby.alone')
                  : t('game.lobby.readyCount', { count: ready, total: players.length })}
              </p>
            </>
          ) : (
            <>
              <Button
                variant={me?.ready ? 'secondary' : 'primary'}
                size="lg"
                block
                onClick={() => roomConnection.setReady(!(me?.ready ?? false))}
                data-testid="ready"
              >
                {me?.ready ? t('room.notReady') : t('room.setReady')}
              </Button>
              <p className="muted">{t('game.lobby.hostStarts')}</p>
            </>
          )}
          <div className="rl__minor">
            {amHost && tab === 'lobby' && (
              <Button size="sm" variant="ghost" onClick={() => setEditing((v) => !v)}>
                {t('room.editSettings')}
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={onLeave} data-testid="leave-room">
              <Icon name="logout" size={16} />
              {t('game.lobby.leave')}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
