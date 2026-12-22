import {
  FLASHLIGHT,
  objectivesDone,
  OBJECTIVES,
  RADIO,
  stationsPowered,
  SWITCH_COLORS,
  type GameView,
  type Objective,
} from '@deadair/shared';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../components/Icon';
import { useT, type MessageKey } from '../../i18n';
import { gameSignals, useGameStore } from '../game-store';
import { useTargetStore } from '../hand-stores';
import { SwitchShape } from '../SwitchShape';
import { liveBodies } from '../net/live-poses';
import { useRadioStore } from '../net/radio-store';
import { useRoomStore } from '../net/room-store';
import { useStationStore } from '../net/station-store';
import { useTorchStore } from '../net/torch-store';
import { useVoiceStore, voice } from '../net/voice';
import { formatClock } from './clock';
import { StaminaBar } from './StaminaBar';
import { lightsOut, useTorchHint } from './torch-hint';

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
  const offer = useStationStore((s) => s.offer);
  return (
    <>
      <div className={`gh-cross${target ? ' gh-cross--on' : ''}`} aria-hidden="true" />
      {target && (
        <div className="gh-prompt" data-testid="prompt" data-target={target.id}>
          <kbd>E</kbd>{' '}
          {SWITCH_COLORS.map(
            (color) =>
              target.label === `switch.${color}` && <SwitchShape key={color} color={color} />,
          )}
          {t(`game.use.${target.label}`)}
        </div>
      )}
      {!target && offer && (
        <div className="gh-prompt" data-testid="prompt" data-target={`charge.${offer}`}>
          <kbd>E</kbd> {t(`game.use.charge.${offer}`)}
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

/** Tells the player about F when the lights fail for the first time. */
function TorchHint() {
  const t = useT();
  const { shown } = useTorchHint();
  useEffect(() => {
    if (!stationsPowered(useGameStore.getState().view)) lightsOut('mains');
    return gameSignals.on((effect) => {
      if (effect.kind === 'incident' && effect.incident === 'blackout') lightsOut('blackout');
    });
  }, []);
  if (!shown) return null;
  return (
    <div className="gh-hint" role="status" data-testid="torch-hint">
      <kbd>F</kbd> {t('world.controls.torch')}
    </div>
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

const NEWS_MS = 6000;

/** Who joined, left or became host. The chat, which says so in the lobby, is not here. */
function CrewNews() {
  const t = useT();
  const last = useRoomStore((s) => s.chat.findLast((entry) => entry.kind === 'system') ?? null);
  /** Nothing from before the round. */
  const [old] = useState(last?.id ?? -1);
  const entry = useTimed(last, NEWS_MS);
  if (!entry || entry.id <= old) return null;
  return (
    <div className="gh-news" role="status" data-testid="crew-news">
      {t(`room.system.${entry.event}`, { name: entry.name })}
    </div>
  );
}

const BARS = 5;

/** Moves with a voice; `level` is read every frame, 0…1. */
function VoiceBars({ level }: { level: () => number }) {
  const bars = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let frame = 0;
    let shown = 0;
    const loop = () => {
      shown += (level() * 1.35 - shown) * 0.3;
      for (const [i, bar] of [...(bars.current?.children ?? [])].entries()) {
        (bar as HTMLElement).dataset.lit = shown * BARS > i + 0.15 ? 'true' : 'false';
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [level]);
  return (
    <span className="gh-radio__bars" ref={bars} aria-hidden="true">
      {Array.from({ length: BARS }, (_, i) => (
        <span key={i} style={{ height: 7 + i * 4 }} />
      ))}
    </span>
  );
}

const LOW_BATTERY = (100 * RADIO.lowSeconds) / RADIO.batterySeconds;
const LOW_LIGHT = (100 * FLASHLIGHT.lowSeconds) / FLASHLIGHT.batterySeconds;

function Battery({
  percent,
  charging,
  label,
}: {
  percent: number;
  charging: boolean;
  label: string;
}) {
  return (
    <span
      className="gh-battery"
      role="meter"
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label}
    >
      <span style={{ transform: `scaleX(${percent / 100})` }} />
      {charging && <Icon name="bolt" size={13} />}
    </span>
  );
}

/** Loudness of whoever is on the radio, ours or theirs. */
function radioLevel(): number {
  const speaker = useGameStore.getState().view.radioSpeaker;
  const { players, sessionId } = useRoomStore.getState();
  if (speaker === '') return 0;
  if (speaker === sessionId) return voice.level;
  const player = players.find((p) => p.sessionId === speaker);
  return (player && liveBodies.get(player.userId)?.loudness) ?? 0;
}

/** Bottom-left, above the radio: what is left in the flashlight. */
function Flashlight() {
  const t = useT();
  const { on, battery } = useTorchStore();
  const charging = useStationStore((s) => s.charging === 'flashlight');
  const low = battery <= LOW_LIGHT;
  return (
    <div
      className={`gh-torch${on || charging ? ' gh-torch--on' : ''}${low ? ' gh-torch--low' : ''}`}
      data-testid="flashlight"
      data-on={on}
      data-battery={battery}
      data-charging={charging}
    >
      <Icon name="torch" size={24} />
      <Battery percent={battery} charging={charging} label={t('game.torch.battery')} />
      {charging && <small>{t('game.station.charging')}</small>}
    </div>
  );
}

/** Bottom-left: the walkie-talkie. Battery, who is talking, and the station we stand at. */
function Radio() {
  const t = useT();
  const { battery, on } = useRadioStore();
  const station = useStationStore();
  const speaker = useGameStore((s) => s.view.radioSpeaker);
  const sessionId = useRoomStore((s) => s.sessionId);
  const name = useRoomStore((s) => s.players.find((p) => p.sessionId === speaker)?.displayName);
  const muted = useRoomStore((s) => s.players.some((p) => p.sessionId === sessionId && p.muted));
  const inVoice = useVoiceStore((s) => s.status === 'on');

  const state = !on
    ? 'off'
    : speaker !== '' && speaker === sessionId
      ? 'talking'
      : name
        ? 'listening'
        : 'ready';
  const label = {
    off: t('game.radio.off'),
    talking: t('game.radio.onAir'),
    listening: t('game.radio.from', { name: name ?? '' }),
    ready: !inVoice
      ? t('game.radio.noVoice')
      : muted
        ? t('room.voice.hostMuted')
        : t('game.radio.hold'),
  }[state];
  const charging = station.charging === 'radio';
  const more: MessageKey | null = charging
    ? 'game.station.charging'
    : station.state === 'busy'
      ? 'game.station.busy'
      : station.state === 'noPower'
        ? 'game.station.noPower'
        : !on
          ? 'game.radio.findStation'
          : !inVoice
            ? 'game.radio.joinVoice'
            : null;
  const low = battery <= LOW_BATTERY;
  return (
    <div
      className={`gh-radio gh-radio--${state}${low ? ' gh-radio--low' : ''}`}
      data-testid="radio"
      data-state={state}
      data-battery={battery}
      data-station={station.state}
      data-charging={charging}
    >
      <Icon name="radio" size={24} />
      <Battery percent={battery} charging={charging} label={t('game.radio.battery')} />
      {on && <VoiceBars level={radioLevel} />}
      <span className="gh-radio__label">
        {label}
        {more && <small>{t(more)}</small>}
      </span>
    </div>
  );
}

/** How many are in the lift already. */
function Evacuated() {
  const t = useT();
  const players = useRoomStore((s) => s.players);
  const evacuating = useGameStore((s) => s.view.exit === 'open');
  if (!evacuating) return null;
  return (
    <div className="gh-out" data-testid="evacuated">
      {t('game.evacuated', {
        count: players.filter((p) => p.escaped).length,
        total: players.filter((p) => p.connected).length,
      })}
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
      {playing && <TorchHint />}
      <StaminaBar />
      <Notices />
      <div className="gh-bottom">
        <CrewNews />
        <Evacuated />
        <Flashlight />
        <Radio />
      </div>
    </div>
  );
}
