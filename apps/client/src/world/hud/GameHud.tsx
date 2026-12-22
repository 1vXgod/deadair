import {
  FLASHLIGHT,
  KEYPAD,
  objectivesDone,
  OBJECTIVES,
  PRESSURE,
  RADIO,
  stationsPowered,
  type GameView,
  type Objective,
  type PuzzleColor,
} from '@deadair/shared';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../components/Icon';
import { useT, type MessageKey } from '../../i18n';
import { gameSignals, useGameStore } from '../game-store';
import { ColorShape } from '../ColorShape';
import { useHoldStore, useTargetStore } from '../hand-stores';
import type { InteractionLabel } from '../interaction';
import { liveBodies } from '../net/live-poses';
import { useRadioStore } from '../net/radio-store';
import { useRoomStore } from '../net/room-store';
import { useStationStore } from '../net/station-store';
import { useTorchStore } from '../net/torch-store';
import { useVoiceStore, voice } from '../net/voice';
import { BotOrders } from './BotOrders';
import { formatClock } from './clock';
import { StaminaBar } from './StaminaBar';
import { lightsOut, useTorchHint } from './torch-hint';
import { WorkerCard } from './WorkerCard';

type Condition = 'critical' | 'unstable' | 'evacuate';

function condition(view: GameView): Condition {
  if (view.exit === 'open') return 'evacuate';
  const { power, relays, pumps } = objectivesDone(view);
  return power && relays && pumps ? 'unstable' : 'critical';
}

/** "+15 s, worker saved": everybody sees when and why the clock was moved. */
function ClockNews() {
  const t = useT();
  const change = useTimed(
    useGameStore((s) => s.clock),
    CLOCK_MS,
  );
  if (!change) return null;
  const { id, seconds, why } = change;
  return (
    <div
      key={id}
      className={`gh-clock${seconds < 0 ? ' gh-clock--less' : ''}`}
      role="status"
      data-testid="clock-change"
      data-seconds={seconds}
    >
      <strong>
        {seconds > 0 ? '+' : '−'}
        {Math.abs(seconds)} s
      </strong>{' '}
      {t(`game.clock.${why}`)}
    </div>
  );
}

/** Top-left: how bad things are, and how long is left. */
function FacilityStatus() {
  const t = useT();
  const status = useGameStore((s) => condition(s.view));
  const timeLeft = useGameStore((s) => s.view.timeLeft);
  const water = useGameStore((s) => Math.round(s.view.water * 100));
  const practice = useGameStore((s) => s.view.practice);
  const urgent = timeLeft <= 60 && !practice;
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
          <ClockNews />
        </div>
        <div className="gh-status__label">
          {t(practice ? 'game.practice.time' : 'game.timeRemaining')}
        </div>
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

/** The next useful step of an objective, or nothing while it can't be worked on. */
function hint(view: GameView, objective: Objective, sessionId: string | null): MessageKey | null {
  if (objective === 'power') {
    if (view.fuse === 'world') return 'game.hint.findFuse';
    if (view.fuse === 'carried') {
      return view.fuseHolder === sessionId ? 'game.hint.fitFuse' : 'game.hint.escortFuse';
    }
    if (view.generator === 'tripped') return 'game.hint.tripped';
    if (view.generator === 'starting') return 'game.hint.starting';
    return view.setup?.start === 'manual' ? 'game.hint.manual' : 'game.hint.sequence';
  }
  if (objective === 'relays') {
    return view.relaysLocked ? 'game.hint.relaysLocked' : 'game.hint.relays';
  }
  if (objective === 'pumps') {
    if (view.pump === 'noPower') return 'game.hint.pumpsPower';
    return view.solo ? 'game.hint.pumpsSolo' : 'game.hint.pumps';
  }
  if (objective === 'exit') return view.exit === 'ready' ? 'game.hint.exit' : null;
  return view.exit === 'open' ? 'game.hint.evacuate' : null;
}

/** Top-right: the objectives. Several can be worked on at once, and each of those has a hint. */
function Objectives() {
  const t = useT();
  const view = useGameStore((s) => s.view);
  const sessionId = useRoomStore((s) => s.sessionId);
  const done = objectivesDone(view);
  return (
    <section className="gh-objectives" data-testid="objectives">
      <h2>{t('game.objectives')}</h2>
      <ul>
        {OBJECTIVES.map((id) => {
          const key = done[id] ? null : hint(view, id, sessionId);
          return (
            <li
              key={id}
              data-objective={id}
              data-done={done[id]}
              className={key ? 'gh-objectives__current' : undefined}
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

/** The colour in a label like "switch.red": shown with its shape. */
function colorOf(label: InteractionLabel): PuzzleColor | null {
  const [what, color] = label.split('.');
  return what === 'switch' || what === 'start' ? (color as PuzzleColor) : null;
}

/** While wheel and pump switch are held: is the other one held too, and for how long already? */
function HoldProgress() {
  const t = useT();
  const holding = useHoldStore((s) => s.holding);
  const progress = useGameStore((s) => s.view.pumpProgress);
  const both = useGameStore((s) => s.view.valveEngaged && s.view.panelEngaged);
  const any = useGameStore((s) => s.view.valveEngaged || s.view.panelEngaged);
  if (!any || (holding !== 'pump.valve' && holding !== 'pump.panel')) return null;
  return (
    <div className="gh-hold" data-testid="hold-progress" data-both={both}>
      <span className="gh-hold__bar">
        <span style={{ transform: `scaleX(${progress})` }} />
      </span>
      {t(both ? 'game.hold.both' : 'game.hold.waiting')}
    </div>
  );
}

/** Centre: crosshair, and what E does to the thing under it. */
function Prompt() {
  const t = useT();
  const target = useTargetStore((s) => s.target);
  const sessionId = useRoomStore((s) => s.sessionId);
  const fuel = useGameStore((s) => s.view.fuel);
  const carrying = useGameStore(({ view }): MessageKey | null => {
    if (view.fuse === 'carried' && view.fuseHolder === sessionId) return 'game.carrying';
    const medkit = view.medkit === 'carried' && view.medkitHolder === sessionId;
    return medkit ? 'game.carryingMedkit' : null;
  });
  const offer = useStationStore((s) => s.offer);
  const color = target && colorOf(target.label);
  return (
    <>
      <div className={`gh-cross${target ? ' gh-cross--on' : ''}`} aria-hidden="true" />
      {target && target.id !== 'worker' && (
        <div className="gh-prompt" data-testid="prompt" data-target={target.id}>
          <kbd>E</kbd> {color && <ColorShape color={color} />}
          {t(`game.use.${target.label}`, { fuel })}
        </div>
      )}
      <HoldProgress />
      <WorkerCard />
      {!target && offer && (
        <div className="gh-prompt" data-testid="prompt" data-target={`charge.${offer}`}>
          <kbd>E</kbd> {t(`game.use.charge.${offer}`)}
        </div>
      )}
      {carrying && (
        <div className="gh-carry" data-testid="carrying">
          {t(carrying)} <kbd>G</kbd> {t('game.putDown')}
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
      const dark = effect.kind === 'incident' && effect.incident === 'blackout';
      if (dark || effect.kind === 'breaker') lightsOut('blackout');
    });
  }, []);
  if (!shown) return null;
  return (
    <div className="gh-hint" role="status" data-testid="torch-hint">
      <kbd>F</kbd> {t('world.controls.torch')}
    </div>
  );
}

const NOTICE_MS = 3200;
const CAPTION_MS = 6500;
/** Hints from the intercom are longer, and worth reading twice. */
const HINT_CAPTION_MS = 14_000;
const SPEECH_MS = 9000;
const CLOCK_MS = 6000;
/** For the numbers in notices. */
const NUMBERS = { lever: PRESSURE.leverSeconds, keypad: KEYPAD.lockSeconds };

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
      {t(`game.notice.${notice.notice}`, NUMBERS)}
    </div>
  );
}

/** Captions of the public-address system: every spoken line is also readable. */
export function Captions() {
  const t = useT();
  const last = useGameStore((s) => s.announcement);
  const item = useTimed(last, last?.line.startsWith('hint.') ? HINT_CAPTION_MS : CAPTION_MS);
  if (!item) return null;
  return (
    <div key={item.id} className="gh-caption" role="status" data-testid="announcement">
      <span className="gh-caption__tag">{t('game.publicAddress')}</span>
      {t(`game.announce.${item.line}`, { room: item.room ? t(`sign.room.${item.room}`) : '' })}
    </div>
  );
}

/** What the injured worker says. Only players close by ever get it. */
export function Subtitles() {
  const t = useT();
  const said = useTimed(
    useGameStore((s) => s.speech),
    SPEECH_MS,
  );
  const name = useGameStore((s) => s.view.setup?.worker.name);
  if (!said) return null;
  return (
    <div
      key={said.id}
      className="gh-speech"
      role="status"
      data-testid="speech"
      data-line={said.line}
    >
      <strong>{name}</strong> {t(`game.speech.${said.line}`, said.vars)}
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
export function GameHud({ playing, atComputer }: { playing: boolean; atComputer: boolean }) {
  return (
    <div className={`gh${atComputer ? ' gh--computer' : ''}`} data-testid="game-hud">
      <FacilityStatus />
      <Objectives />
      {playing && <Prompt />}
      {playing && <TorchHint />}
      <StaminaBar />
      <Notices />
      <BotOrders active={playing} />
      <div className="gh-bottom">
        <CrewNews />
        <Evacuated />
        <Flashlight />
        <Radio />
      </div>
    </div>
  );
}
