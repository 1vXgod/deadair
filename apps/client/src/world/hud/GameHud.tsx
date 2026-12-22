import { objectivesDone, OBJECTIVES, type GameView, type Objective } from '@deadair/shared';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../components/Icon';
import { useT, type MessageKey } from '../../i18n';
import { useGameStore } from '../game-store';
import { useTargetStore } from '../hand-stores';
import { useRoomStore } from '../net/room-store';
import { useVoiceStore, voice } from '../net/voice';
import { formatClock } from './clock';

type Condition = 'critical' | 'unstable' | 'evacuate';

function condition(view: GameView): Condition {
  if (view.exit === 'open') return 'evacuate';
  return view.generator === 'running' && view.pump === 'running' ? 'unstable' : 'critical';
}

/** Top-left: how bad things are, and how long is left. */
function FacilityStatus() {
  const t = useT();
  const status = useGameStore((s) => condition(s.view));
  const timeLeft = useGameStore((s) => s.view.timeLeft);
  const water = useGameStore((s) => Math.round(s.view.water * 100));
  const urgent = timeLeft <= 60;
  return (
    <section className={`gh-status gh-status--${status}`} data-testid="facility-status">
      <span className="gh-status__icon">
        <Icon name="alert" size={34} />
      </span>
      <div>
        <div className="gh-status__line">
          {t('game.status')} <strong>{t(`game.status.${status}`)}</strong>
        </div>
        <div
          className={`gh-status__time${urgent ? ' gh-status__time--urgent' : ''}`}
          data-testid="time-left"
        >
          {formatClock(timeLeft)}
        </div>
        <div className="gh-status__label">{t('game.timeRemaining')}</div>
        <div
          className={`gh-flood${water >= 60 ? ' gh-flood--high' : ''}`}
          role="meter"
          aria-valuenow={water}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={t('game.flooding')}
        >
          <span>{t('game.flooding')}</span>
          <span className="gh-flood__bar">
            <span style={{ transform: `scaleX(${Math.min(1, water / 100)})` }} />
          </span>
          <span className="gh-flood__value" data-testid="flood">
            {water}%
          </span>
        </div>
      </div>
    </section>
  );
}

/** The next useful step of the objective the team is on. */
function hint(view: GameView, objective: Objective, sessionId: string | null): MessageKey | null {
  if (objective === 'power') {
    if (view.fuse === 'world') return 'game.hint.findFuse';
    if (view.fuse === 'carried') {
      return view.fuseHolder === sessionId ? 'game.hint.fitFuse' : 'game.hint.escortFuse';
    }
    if (view.generator === 'tripped') return 'game.hint.tripped';
    if (view.generator === 'starting') return 'game.hint.starting';
    return 'game.hint.sequence';
  }
  if (objective === 'pumps') return 'game.hint.pumps';
  if (objective === 'exit') return 'game.hint.exit';
  return 'game.hint.evacuate';
}

/** Top-right: the four objectives, with a hint on the current one. */
function Objectives() {
  const t = useT();
  const view = useGameStore((s) => s.view);
  const sessionId = useRoomStore((s) => s.sessionId);
  const done = objectivesDone(view);
  const current = OBJECTIVES.find((id) => !done[id]);
  return (
    <section className="gh-objectives" data-testid="objectives">
      <h2>{t('game.objectives')}</h2>
      <ul>
        {OBJECTIVES.map((id) => {
          const key = id === current ? hint(view, id, sessionId) : null;
          return (
            <li
              key={id}
              data-objective={id}
              data-done={done[id]}
              className={id === current ? 'gh-objectives__current' : undefined}
            >
              <span className="gh-objectives__box">
                {done[id] && <Icon name="check" size={13} />}
              </span>
              <span>
                {t(`game.objective.${id}`)}
                {key && <small>{t(key)}</small>}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Centre: crosshair, and what E does to the thing under it. */
function Prompt() {
  const t = useT();
  const target = useTargetStore((s) => s.target);
  const carrying = useGameStore((s) => s.view.fuse === 'carried' && s.view.fuseHolder);
  const sessionId = useRoomStore((s) => s.sessionId);
  const mine = Boolean(carrying) && carrying === sessionId;
  return (
    <>
      <div className={`gh-cross${target ? ' gh-cross--on' : ''}`} aria-hidden="true" />
      {target && (
        <div className="gh-prompt" data-testid="prompt" data-target={target.id}>
          <kbd>E</kbd> {t(`game.use.${target.label}`)}
        </div>
      )}
      {mine && (
        <div className="gh-carry" data-testid="carrying">
          {t('game.carrying')} <kbd>G</kbd> {t('game.putDown')}
        </div>
      )}
    </>
  );
}

const NOTICE_MS = 2600;
const CAPTION_MS = 6500;

/** Shows `item` for a while after its id changes. */
function useTimed<T extends { id: number }>(item: T | null, ms: number): T | null {
  const [hidden, setHidden] = useState(-1);
  const id = item?.id ?? -1;
  useEffect(() => {
    if (id < 0) return;
    const timer = setTimeout(() => setHidden(id), ms);
    return () => clearTimeout(timer);
  }, [id, ms]);
  return item && item.id !== hidden ? item : null;
}

function Notices() {
  const t = useT();
  const notice = useTimed(
    useGameStore((s) => s.notice),
    NOTICE_MS,
  );
  if (!notice) return null;
  return (
    <div key={notice.id} className="gh-notice" role="status" data-testid="notice">
      {t(`game.notice.${notice.notice}`)}
    </div>
  );
}

/** Captions of the public-address system: every spoken line is also readable. */
export function Captions() {
  const t = useT();
  const item = useTimed(
    useGameStore((s) => s.announcement),
    CAPTION_MS,
  );
  if (!item) return null;
  return (
    <div key={item.id} className="gh-caption" role="status" data-testid="announcement">
      <span className="gh-caption__tag">{t('game.publicAddress')}</span>
      {t(`game.announce.${item.line}`)}
    </div>
  );
}

const BARS = 5;

/** Bottom-left: microphone state with live level bars. */
function Microphone() {
  const t = useT();
  const status = useVoiceStore((s) => s.status);
  const transmitting = useVoiceStore((s) => s.transmitting);
  const canPublish = useVoiceStore((s) => s.canPublish);
  const bars = useRef<HTMLSpanElement>(null);
  const on = status === 'on';
  useEffect(() => {
    if (!on) return;
    let frame = 0;
    let shown = 0;
    const loop = () => {
      shown += (voice.level * 1.6 - shown) * 0.3;
      for (const [i, bar] of [...(bars.current?.children ?? [])].entries()) {
        (bar as HTMLElement).dataset.lit = shown * BARS > i + 0.15 ? 'true' : 'false';
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [on]);
  const label = !on
    ? t('game.mic.off')
    : !canPublish
      ? t('room.voice.hostMuted')
      : transmitting
        ? t('room.voice.live')
        : t('room.voice.pushToTalk');
  return (
    <div
      className={`gh-mic${on && transmitting ? ' gh-mic--live' : ''}`}
      data-testid="mic"
      data-live={on && transmitting}
    >
      <Icon name={on && canPublish ? 'mic' : 'micOff'} size={24} />
      {on && (
        <span className="gh-mic__bars" ref={bars} aria-hidden="true">
          {Array.from({ length: BARS }, (_, i) => (
            <span key={i} style={{ height: 7 + i * 4 }} />
          ))}
        </span>
      )}
      <span className="gh-mic__label">{label}</span>
    </div>
  );
}

/** Names of team mates who are talking or already out. */
function Team() {
  const t = useT();
  const players = useRoomStore((s) => s.players);
  const evacuating = useGameStore((s) => s.view.exit === 'open');
  const out = players.filter((p) => p.escaped).length;
  const talking = players.filter((p) => p.speaking);
  return (
    <div className="gh-team">
      {talking.map((p) => (
        <span key={p.sessionId} className="gh-team__talking">
          <Icon name="mic" size={13} /> {p.displayName}
        </span>
      ))}
      {evacuating && (
        <span className="gh-team__out" data-testid="evacuated">
          {t('game.evacuated', { count: out, total: players.filter((p) => p.connected).length })}
        </span>
      )}
    </div>
  );
}

/** Everything on screen during a round. The middle stays clear apart from the crosshair. */
export function GameHud({ playing }: { playing: boolean }) {
  return (
    <div className="gh" data-testid="game-hud">
      <FacilityStatus />
      <Objectives />
      {playing && <Prompt />}
      <Notices />
      <div className="gh-bottom">
        <Team />
        <Microphone />
      </div>
    </div>
  );
}
