import {
  DOOR_IDS,
  OPENINGS,
  RADIO,
  ROOM_IDS,
  ROOM_PLACES,
  ROOMS,
  SOUND,
  STAMINA,
  UPPER_FLOOR,
  type OpeningId,
} from '@deadair/shared';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Button } from '../../components/Button';
import { Alert } from '../../components/Feedback';
import { Icon } from '../../components/Icon';
import { graph } from '../audio/graph';
import './dev-sound.css';
import { recordingIds } from '../audio/recordings';
import type { StepKind } from '../audio/steps';
import {
  reachOf,
  SoundLab,
  type Gait,
  type LabReading,
  type Runner,
  type Source,
} from './sound-lab';
import { DRY, FLOODED, head, SOUND_SCENES, type SoundMoment } from './sound-scenes';

const RECORD_SECONDS = 6;
const SOURCES: readonly [Source, string][] = [
  ['person', 'Injured worker'],
  ['steps', 'Boots and ladder'],
  ['breath', 'Breathing'],
  ['machine', 'Charging station'],
  ['radio', 'Radio'],
];
const RUNNERS: readonly [Runner, string][] = [
  ['me', 'You'],
  ['man', 'A team mate (man)'],
  ['woman', 'A team mate (woman)'],
];
const GAITS: readonly [Gait, string][] = [
  ['walk', 'Walking'],
  ['run', 'Sprinting'],
  ['climb', 'Climbing the ladder'],
  ['land', 'Jumping down: hop, crate, whole floor'],
];
/** Where each of them is best heard. */
const GAIT_SCENE: Partial<Record<Gait, string>> = { climb: 'ladder' };
/** The recordings of steps and of the injured worker, to be played one by one. */
const KINDS: readonly [StepKind | 'help' | 'groan', string][] = [
  ['help', 'Injured worker: calls'],
  ['groan', 'Injured worker: groans'],
  ['stairs', 'Metal stairs: boots'],
  ['rung', 'Ladder: boots'],
  ['grab', 'Ladder: hands'],
  ['creak', 'Ladder: creaks'],
  ['grate', 'Metal grate: boots'],
  ['concrete', 'Concrete: boots'],
  ['water', 'Water: boots'],
  ['land-metal', 'Landing on metal'],
  ['land-floor', 'Landing on the floor'],
];
const ROOM_SOUND = { hall: 'large hall', room: 'room', tight: 'small room', flooded: 'flooded' };

const lab = new SoundLab();

/** What the user set by hand. */
interface Manual {
  ear: [number, number];
  sound: [number, number];
  /** On the upper floor, where there are two. */
  earUp: boolean;
  soundUp: boolean;
  turn: number;
  shut: ReadonlySet<OpeningId>;
  flooded: boolean;
}
const MANUAL: Manual = {
  ear: [6, 4],
  sound: [6, 1],
  earUp: false,
  soundUp: false,
  turn: 0,
  shut: new Set(['exit']),
  flooded: false,
};

/**
 * Development only (/dev/sound): one sound moves through the real facility, or one voice comes
 * over the radio, all through the game's own sound chain, so that sound can be checked alone.
 */
export function DevSoundPage() {
  const [started, setStarted] = useState(false);
  const [source, setSource] = useState<Source>('person');
  const [scene, setScene] = useState<string>('tour');
  const [runner, setRunner] = useState<Runner>('me');
  const [gait, setGait] = useState<Gait>('walk');
  /** The single recordings are open, and nothing else plays. */
  const [single, setSingle] = useState(false);
  const [manual, setManual] = useState(MANUAL);
  const [recording, setRecording] = useState<{ left: number; level: number } | null>(null);
  const [own, setOwn] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [now, setNow] = useState<{ moment: SoundMoment; index: number; left: number } | null>(null);
  const [reading, setReading] = useState<LabReading | null>(null);
  const bars = useRef<(HTMLSpanElement | null)[]>([]);
  /** When the scene began; 0 starts it over at the next frame. */
  const began = useRef(0);
  const live = useRef({ scene, manual, source, silent: false });
  useEffect(() => {
    live.current = { scene, manual, source, silent: single || recording !== null };
  });

  useEffect(() => {
    if (!started) return;
    const ears = lab.output();
    let running = true;
    let frame = 0;
    let shownAt = 0;
    const loop = () => {
      const { scene, manual, source, silent } = live.current;
      if (began.current === 0) began.current = performance.now();
      const found = locate(scene, (performance.now() - began.current) / 1000, manual);
      const result = lab.update(found.moment, silent ? null : source);
      if (performance.now() - shownAt > 60) {
        shownAt = performance.now();
        setNow(found);
        setReading(result);
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    void (async () => {
      while (running) {
        const { left, right } = await ears.read(60);
        for (const [i, level] of [left, right].entries()) {
          const share = Math.max(0, Math.min(1, 1 + (20 * Math.log10(level + 1e-6)) / 54));
          if (bars.current[i]) bars.current[i].style.transform = `scaleX(${share})`;
        }
      }
    })();
    return () => {
      running = false;
      cancelAnimationFrame(frame);
      ears.stop();
      lab.stop();
    };
  }, [started]);

  // The browser checks steer the lab themselves.
  useEffect(() => {
    (window as unknown as Record<string, unknown>).__deadairLab = lab;
  }, []);

  function start() {
    graph.setVolumes({ master: 80, music: 0, sfx: 100, voice: 100 });
    lab.start();
    setStarted(true);
  }

  function choose(next: { source?: Source; scene?: string; runner?: Runner; gait?: Gait }) {
    if (!started) start();
    began.current = 0;
    setSingle(false);
    if (next.gait) {
      setGait(next.gait);
      lab.gait = next.gait;
      setScene(GAIT_SCENE[next.gait] ?? (scene === 'ladder' ? 'surfaces' : scene));
    }
    if (next.source) setSource(next.source);
    if (next.source === 'radio') lab.battery = RADIO.batterySeconds;
    if (next.source === 'breath' || next.runner) lab.sprint(next.runner ?? runner);
    if (next.runner) setRunner(next.runner);
    if (next.scene) setScene(next.scene);
  }

  async function record() {
    if (!started) start();
    setFailed(null);
    setRecording({ left: RECORD_SECONDS, level: 0 });
    try {
      await lab.record(RECORD_SECONDS, (left, level) => setRecording({ left, level }));
      setOwn(true);
      began.current = 0;
      if (source === 'radio') lab.battery = RADIO.batterySeconds;
    } catch (error) {
      setFailed(error instanceof Error ? error.message : String(error));
      lab.useMadeUpVoice();
    } finally {
      setRecording(null);
    }
  }

  const change = (next: Partial<Manual>) => {
    setManual((current) => ({ ...current, ...next }));
    setScene('manual');
  };
  /** Taking over by hand starts from where the scene is right now. */
  const held = (): Partial<Manual> => {
    const from = now?.moment;
    return scene === 'manual' || !from
      ? {}
      : {
          ear: [from.ear.x, from.ear.z],
          sound: [from.sound.x, from.sound.z],
          earUp: from.ear.y > UPPER_FLOOR,
          soundUp: from.sound.y > UPPER_FLOOR,
          shut: from.shut,
        };
  };
  const current = now ? SOUND_SCENES[now.index] : undefined;
  const radio = source === 'radio';
  const spoken = !single && (radio || source === 'person');
  const steps = !single && source === 'steps';
  const breath = source === 'breath';
  /** Heard in the player's own head, not somewhere in the building. */
  const placeless = radio || (breath && runner === 'me');
  const bar = radio
    ? (reading?.battery ?? RADIO.batterySeconds) / RADIO.batterySeconds
    : (reading?.stamina.level ?? 1);

  return (
    <div className="sl">
      <div className="sl__side">
        <h1>Sound test</h1>
        <p className="sl__tip">
          <Icon name="headphones" size={22} /> Put on headphones and pick a sound.
        </p>
        <div className="sl__list" role="radiogroup" aria-label="Sound">
          {SOURCES.map(([id, label]) => (
            <label key={id}>
              <input
                type="radio"
                name="source"
                checked={started && !single && source === id}
                onChange={() => choose({ source: id })}
                onClick={() => !started && choose({ source: id })}
                data-testid={`lab-${id}`}
              />
              {label}
            </label>
          ))}
          <label>
            <input
              type="radio"
              name="source"
              checked={single}
              onChange={() => {
                if (!started) start();
                setSingle(true);
              }}
              data-testid="lab-single"
            />
            Every recording, one by one
          </label>
        </div>

        {steps && (
          <>
            <h2>What the boots do</h2>
            <div className="sl__list" role="radiogroup" aria-label="What the boots do">
              {GAITS.map(([id, label]) => (
                <label key={id}>
                  <input
                    type="radio"
                    name="gait"
                    checked={gait === id}
                    onChange={() => choose({ gait: id })}
                    data-testid={`lab-gait-${id}`}
                  />
                  {label}
                </label>
              ))}
            </div>
            <p className="sl__small">
              Real recordings, at the pace of the game. The floor under the boots decides which.
            </p>
          </>
        )}

        {spoken && (
          <>
            <h2>Voice</h2>
            <div className="sl__row">
              <Button
                size="sm"
                onClick={() => void record()}
                disabled={recording !== null}
                data-testid="lab-record"
              >
                <Icon name="mic" size={16} />
                {recording
                  ? `Talk now: ${recording.left.toFixed(0)} s`
                  : own
                    ? 'Record again'
                    : 'Use my own voice'}
              </Button>
              {own && !recording && (
                <Button
                  size="sm"
                  onClick={() => {
                    lab.useMadeUpVoice();
                    setOwn(false);
                  }}
                >
                  Use the built-in voice
                </Button>
              )}
            </div>
            {recording && (
              <span className="sl__bar">
                <span style={{ transform: `scaleX(${recording.level})` }} />
              </span>
            )}
            {failed && <Alert tone="error">No recording: {failed}</Alert>}
            <p className="sl__small">
              {RECORD_SECONDS} seconds. They stay on this page and are never sent.
            </p>
          </>
        )}

        {breath && !single && (
          <>
            <h2>Who is out of breath</h2>
            <div className="sl__list" role="radiogroup" aria-label="Who is out of breath">
              {RUNNERS.map(([id, label]) => (
                <label key={id}>
                  <input
                    type="radio"
                    name="runner"
                    checked={runner === id}
                    onChange={() => choose({ runner: id })}
                    data-testid={`lab-runner-${id}`}
                  />
                  {label}
                </label>
              ))}
            </div>
            <p className="sl__small">
              Real recordings. Sprints for {STAMINA.sprintSeconds} s until empty, then stands still,
              over and over.
            </p>
          </>
        )}

        {radio && !single && (
          <>
            <h2>Battery</h2>
            <label className="sl__range">
              <span>Talk time left</span>
              <input
                type="range"
                min={0}
                max={RADIO.batterySeconds}
                step={0.5}
                value={reading?.battery ?? RADIO.batterySeconds}
                onChange={(e) => (lab.battery = Number(e.target.value))}
                data-testid="lab-battery"
              />
              <output>{(reading?.battery ?? RADIO.batterySeconds).toFixed(0)} s</output>
            </label>
            <p className="sl__small">
              It runs down while the voice talks. Drag it to jump, for example to the last{' '}
              {RADIO.breakUpSeconds} seconds.
            </p>
          </>
        )}

        {!placeless && !single && (
          <>
            <h2>What happens</h2>
            <div className="sl__list" role="radiogroup" aria-label="What happens">
              {[
                { id: 'tour', title: 'Tour: all of them' },
                ...SOUND_SCENES,
                { id: 'manual', title: 'By hand' },
              ].map((s) => (
                <label key={s.id} data-now={started && scene === 'tour' && current?.id === s.id}>
                  <input
                    type="radio"
                    name="scene"
                    checked={scene === s.id}
                    onChange={() => choose({ scene: s.id })}
                  />
                  {s.title}
                </label>
              ))}
            </div>

            <h2>By hand</h2>
            <p className="sl__small">
              Drag either dot on the map. Click a door to open or shut it.
            </p>
            <label className="sl__range">
              <span>Turn your head</span>
              <input
                type="range"
                min={-180}
                max={180}
                value={manual.turn}
                onChange={(e) => change({ ...held(), turn: Number(e.target.value) })}
              />
              <output>{manual.turn}°</output>
            </label>
            {(
              [
                ['earUp', 'You are upstairs'],
                ['soundUp', 'The sound is upstairs'],
              ] as const
            ).map(([key, label]) => (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={manual[key]}
                  onChange={(e) => change({ ...held(), [key]: e.target.checked })}
                />{' '}
                {label}
              </label>
            ))}
            <label>
              <input
                type="checkbox"
                checked={manual.flooded}
                onChange={(e) => change({ ...held(), flooded: e.target.checked })}
              />{' '}
              Flooded
            </label>
          </>
        )}
      </div>

      <div className="sl__main">
        <div className="sl__now" data-testid="lab-now">
          {!started ? (
            <strong>Pick a sound on the left to start.</strong>
          ) : single ? (
            <>
              <strong>One by one</strong>{' '}
              <span>
                Exactly as recorded. In the game each one is a little higher or lower, louder or
                softer.
              </span>
            </>
          ) : radio ? (
            <>
              <strong>On the radio</strong>{' '}
              <span>
                Thin and crackling, right at your ear, without direction. It beeps under{' '}
                {RADIO.lowSeconds} s, breaks up under {RADIO.breakUpSeconds} s and is dead at 0.
              </span>
            </>
          ) : placeless ? (
            <>
              <strong>
                {!reading?.resting
                  ? 'Sprinting'
                  : reading.stamina.exhausted
                    ? 'Out of breath'
                    : 'Recovering'}
              </strong>{' '}
              <span>
                Hardly there at first, heaviest right after running empty, then slower and softer.
              </span>
            </>
          ) : scene === 'manual' ? (
            <strong>By hand</strong>
          ) : (
            <>
              <strong>{current?.title}</strong> <span>{current?.expect}</span>{' '}
              <em>{now?.left.toFixed(0)} s</em>
            </>
          )}
        </div>
        {single ? (
          <Recordings />
        ) : placeless ? (
          <div className="sl__battery" aria-hidden="true">
            <Icon name={radio ? 'radio' : 'user'} size={90} />
            <span>
              <span
                style={{ transform: `scaleX(${bar})` }}
                data-low={
                  radio
                    ? (reading?.battery ?? RADIO.batterySeconds) <= RADIO.lowSeconds
                    : reading?.stamina.exhausted
                }
              />
            </span>
          </div>
        ) : (
          <Plan
            moment={now?.moment ?? null}
            reach={reachOf(source, now?.moment ?? null).silent}
            onMove={(who, at) => change({ ...held(), [who]: at })}
            onDoor={(id) => {
              const shut = new Set(now?.moment.shut ?? manual.shut);
              if (!shut.delete(id)) shut.add(id);
              change({ ...held(), shut });
            }}
          />
        )}
        <div className="sl__levels">
          {['Left ear', 'Right ear'].map((label, i) => (
            <div key={label}>
              <span>{label}</span>
              <span className="sl__bar">
                <span
                  ref={(node) => {
                    bars.current[i] = node;
                  }}
                />
              </span>
            </div>
          ))}
        </div>
        {!placeless && !single && (
          <dl className="sl__facts" data-testid="lab-facts">
            <Fact
              label="Distance"
              value={reading?.heard && `${reading.heard.distance.toFixed(1)} m`}
            />
            <Fact
              label="Volume"
              value={reading?.heard && `${Math.round(reading.heard.gain * 100)} %`}
            />
            <Fact
              label="Tone up to"
              value={reading?.heard && `${(reading.heard.cutoff / 1000).toFixed(1)} kHz`}
            />
            <Fact
              label="In between"
              value={reading?.heard && (reading.heard.clear ? 'nothing' : 'wall or door')}
            />
            <Fact
              label="Floor"
              value={
                reading?.heard &&
                (reading.heard.above > 0.5
                  ? 'above you'
                  : reading.heard.above < -0.5
                    ? 'below you'
                    : 'yours')
              }
            />
            <Fact label="You are in a" value={reading && ROOM_SOUND[reading.room]} />
          </dl>
        )}
      </div>
    </div>
  );
}

/** Every step recording with a button. */
function Recordings() {
  const [playing, setPlaying] = useState<string | null>(null);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  /** One after another, with a pause between them. */
  function play(ids: readonly string[]) {
    window.clearTimeout(timer.current);
    const [id, ...rest] = ids;
    setPlaying(id ?? null);
    if (!id) return;
    lab.playOne(id);
    timer.current = window.setTimeout(() => play(rest), 750);
  }

  return (
    <div className="sl__clips">
      {KINDS.map(([kind, label]) => (
        <section key={kind}>
          <h2>{label}</h2>
          <div className="sl__row">
            <Button size="sm" onClick={() => play(recordingIds(kind))}>
              Play all
            </Button>
            {recordingIds(kind).map((id) => (
              <button
                key={id}
                type="button"
                className="sl__clip"
                data-now={playing === id}
                onClick={() => play([id])}
                data-testid={`clip-${id}`}
              >
                {id}
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value ?? '–'}</dd>
    </div>
  );
}

/** The moment to play: a scene of the tour, or what was set by hand. */
function locate(id: string, elapsed: number, manual: Manual) {
  if (id === 'manual') {
    return {
      moment: {
        ear: head(...manual.ear, manual.earUp ? UPPER_FLOOR : undefined),
        yaw: (-manual.turn * Math.PI) / 180,
        sound: head(...manual.sound, manual.soundUp ? UPPER_FLOOR : undefined),
        shut: manual.shut,
        waterY: manual.flooded ? FLOODED : DRY,
      },
      index: -1,
      left: 0,
    };
  }
  let t = elapsed;
  let index = SOUND_SCENES.findIndex((s) => s.id === id);
  if (index >= 0) t %= SOUND_SCENES[index]!.seconds;
  else {
    t %= SOUND_SCENES.reduce((sum, s) => sum + s.seconds, 0);
    index = 0;
    while (t >= SOUND_SCENES[index]!.seconds) t -= SOUND_SCENES[index++]!.seconds;
  }
  const scene = SOUND_SCENES[index]!;
  return { moment: scene.at(t), index, left: scene.seconds - t };
}

const VIEW = { x: -33, y: -18, w: 82, h: 58 };
/** Downstairs first, so that what lies over it is drawn on top. */
const PLAN_ROOMS = [...ROOM_IDS].sort((a, b) => ROOM_PLACES[a].floor - ROOM_PLACES[b].floor);

/** The real floor plan, from above, north up. The upper floor is dashed. */
function Plan({
  moment,
  reach,
  onMove,
  onDoor,
}: {
  moment: SoundMoment | null;
  reach: number;
  onMove: (who: 'ear' | 'sound', at: [number, number]) => void;
  onDoor: (id: OpeningId) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const dragging = useRef<'ear' | 'sound' | null>(null);

  function point(event: PointerEvent): [number, number] {
    const matrix = svg.current!.getScreenCTM()!.inverse();
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix);
    return [p.x, p.y];
  }
  function grab(who: 'ear' | 'sound', event: PointerEvent) {
    dragging.current = who;
    svg.current?.setPointerCapture(event.pointerId);
  }

  return (
    <svg
      ref={svg}
      className="sl__plan"
      viewBox={`${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}`}
      onPointerMove={(event) => dragging.current && onMove(dragging.current, point(event))}
      onPointerUp={() => (dragging.current = null)}
      role="img"
      aria-label="Floor plan with you and the sound"
    >
      {PLAN_ROOMS.map((id) => {
        const r = ROOMS[id];
        const wet = moment !== null && moment.waterY > r.floor + SOUND.floodedDepth && r.floor < 0;
        const up = ROOM_PLACES[id].floor === 2;
        return (
          <g key={id}>
            <rect
              className={`sl__room${wet ? ' sl__room--wet' : ''}${up ? ' sl__room--up' : ''}`}
              x={r.minX}
              y={r.minZ}
              width={r.maxX - r.minX}
              height={r.maxZ - r.minZ}
            />
            <text x={r.minX + 0.6} y={up ? r.maxZ - 0.6 : r.minZ + 1.6}>
              {id}
            </text>
          </g>
        );
      })}
      {(Object.keys(OPENINGS) as OpeningId[]).map((id) => {
        const o = OPENINGS[id];
        const door = id === 'exit' || (DOOR_IDS as readonly string[]).includes(id);
        const shut = moment?.shut.has(id) ?? id === 'exit';
        const half = o.width / 2;
        const [dx, dz] = o.axis === 'x' ? [0, half] : [half, 0];
        return (
          <line
            key={id}
            className={`sl__gap${shut ? ' sl__gap--shut' : ''}${door ? ' sl__gap--door' : ''}`}
            x1={o.x - dx}
            y1={o.z - dz}
            x2={o.x + dx}
            y2={o.z + dz}
            onClick={door ? () => onDoor(id) : undefined}
          />
        );
      })}
      {moment && (
        <>
          <circle className="sl__reach" cx={moment.sound.x} cy={moment.sound.z} r={reach} />
          <line
            className="sl__line"
            x1={moment.ear.x}
            y1={moment.ear.z}
            x2={moment.sound.x}
            y2={moment.sound.z}
          />
          <g
            transform={`translate(${moment.ear.x} ${moment.ear.z}) rotate(${(-moment.yaw * 180) / Math.PI})`}
            className="sl__ear"
            onPointerDown={(event) => grab('ear', event)}
          >
            <path d="M0 -2.1 L0.75 -0.8 L-0.75 -0.8 Z" />
            <circle r={0.95} />
            <text y={3}>you</text>
          </g>
          <g
            transform={`translate(${moment.sound.x} ${moment.sound.z})`}
            className="sl__sound"
            onPointerDown={(event) => grab('sound', event)}
          >
            <circle r={0.8} />
          </g>
        </>
      )}
    </svg>
  );
}
