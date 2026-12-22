import { objectivesDone, OBJECTIVES } from '@deadair/shared';
import { Button } from '../../components/Button';
import { Icon } from '../../components/Icon';
import { useT } from '../../i18n';
import { useGameStore } from '../game-store';
import { roomConnection, useRoomStore } from '../net/room-store';
import { formatClock } from './clock';
import { useMissingPlayers } from './missing-players';
import { VoiceControls } from './RoomHud';

/** After a round: what was done, how long it took, and who made it out. Voice is free again. */
export function ResultsScreen({
  code,
  openMic,
  onAgain,
  onLeave,
}: {
  code: string;
  openMic: boolean;
  onAgain: () => void;
  onLeave: () => void;
}) {
  const t = useT();
  const view = useGameStore((s) => s.view);
  const players = useRoomStore((s) => s.players);
  const sessionId = useRoomStore((s) => s.sessionId);
  const won = view.phase === 'won';
  const done = objectivesDone(view);
  const amHost = players.some((p) => p.sessionId === sessionId && p.isHost);
  const needed = useMissingPlayers();
  /** Practice goes on alone; a round doesn't. */
  const enough = view.practice || needed.missing === 0;
  return (
    <div
      className={`res res--${won ? 'won' : 'lost'}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="result-title"
      data-testid="results"
      data-outcome={view.phase}
    >
      <div className="res__panel">
        <p className="res__kicker">
          {t(
            view.practice
              ? 'game.result.practice'
              : won
                ? 'game.result.won'
                : view.lossReason === 'flood'
                  ? 'game.result.flood'
                  : 'game.result.time',
          )}
        </p>
        <h1 id="result-title">{t(won ? 'game.result.success' : 'game.result.lost')}</h1>
        <div className="res__grid">
          <section>
            <h2>{t('game.objectives')}</h2>
            <ul className="res__list">
              {OBJECTIVES.map((id) => (
                <li key={id} data-done={done[id]}>
                  <Icon name={done[id] ? 'check' : 'x'} size={16} />
                  {t(`game.objective.${id}`)}
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h2>{t('game.result.crew')}</h2>
            <ul className="res__list">
              {players.map((p) => (
                <li key={p.sessionId} data-done={p.escaped}>
                  <Icon name={p.escaped ? 'check' : 'x'} size={16} />
                  {p.displayName}
                  <small>{t(p.escaped ? 'game.result.escaped' : 'game.result.leftBehind')}</small>
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h2>{t('game.result.duration')}</h2>
            <p className="res__time" data-testid="round-duration">
              {formatClock(view.duration)}
            </p>
          </section>
        </div>
        <VoiceControls code={code} openMic={openMic} />
        <div className="res__actions">
          {amHost && !enough && <p className="muted">{t('game.lobby.need', needed)}</p>}
          {amHost ? (
            <>
              <Button
                variant="primary"
                size="lg"
                disabled={!enough}
                onClick={onAgain}
                data-testid="play-again"
              >
                {t('game.result.again')}
              </Button>
              <Button
                size="lg"
                onClick={() => roomConnection.returnToLobby()}
                data-testid="return-to-lobby"
              >
                {t('game.result.lobby')}
              </Button>
            </>
          ) : (
            <p className="muted">{t('game.result.waitHost')}</p>
          )}
          <Button variant="ghost" size="lg" onClick={onLeave}>
            {t('game.lobby.leave')}
          </Button>
        </div>
      </div>
    </div>
  );
}
