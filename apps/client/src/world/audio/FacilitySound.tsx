import {
  DOOR_IDS,
  DOORS,
  EXIT_DOOR,
  INTERACT_POINTS,
  RADIO,
  shutOpenings,
  STATION_SPOTS,
  stationPowered,
  WORKER_SPOTS,
  type Announcement,
  type AnnouncePayload,
  type GameView,
  type InteractableId,
  type Language,
  type Notice,
  type OpeningId,
  type Point3,
  type WorldEffect,
} from '@deadair/shared';
import { useFrame } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { Vector3 } from 'three';
import { translate, useLanguage } from '../../i18n';
import { waterSurface } from '../facility/water-surface';
import { fallSeconds } from '../falling';
import { activeIncident, BURST_PIPE, gameSignals, useGameStore, worldFx } from '../game-store';
import { chargeOf } from '../net/charge';
import { useRadioStore } from '../net/radio-store';
import { useRoomStore } from '../net/room-store';
import { audio, CHARGERS } from './engine';
import { graph } from './graph';

const forward = new Vector3();
const GENERATOR: Point3 = { x: 26, y: 1.6, z: -4 };
const LOW_BATTERY = (100 * RADIO.lowSeconds) / RADIO.batterySeconds;
/** Seconds between two low-battery beeps while talking. */
const LOW_BEEP = 6;

const URGENT = new Set<Announcement>([
  'generator.tripped',
  'pumps.burst',
  'relays.wrong',
  'worker.dead',
  'time.60',
  'time.30',
  'flood.75',
  'flood.90',
  'round.lost.time',
  'round.lost.flood',
]);

/** Notices without a "denied" sound: good news, or things that make their own. */
const QUIET = new Set<Notice>([
  ...(['fuse.pickedUp', 'medkit.pickedUp', 'flashlight.empty', 'fall.hurt'] as const),
  ...(['pump.needPartner', 'pump.standIn', 'pump.lever', 'keypad.wrong', 'computer.cut'] as const),
]);

/** Where the injured worker of this round is. */
function workerSpot(): Point3 | null {
  const { setup } = useGameStore.getState().view;
  return setup && WORKER_SPOTS[setup.worker.spot]!;
}

/** Something was pressed, turned or taken. */
function playControl(id: InteractableId) {
  const at = INTERACT_POINTS;
  switch (id) {
    case 'generator.fuel':
      return audio.ratchet(at[id]);
    case 'generator.cooling':
      return audio.switchClunk(at[id]);
    case 'pump.left':
    case 'pump.right':
      return audio.valve(at['pump.valve']);
    case 'pump.panel':
      return audio.panel(at[id]);
    case 'pump.lever':
      return audio.wheelLock(at[id]);
    case 'medkit':
      return audio.medkitCase(useGameStore.getState().view.medkitPosition);
    case 'fuse':
    case 'document':
    case 'worker':
      return;
    default:
      return audio.press(at[id]);
  }
}

function playEffect(effect: WorldEffect) {
  const { fusePosition } = useGameStore.getState().view;
  switch (effect.kind) {
    case 'switch':
      return audio.switchClunk(INTERACT_POINTS[`generator.${effect.color}`]);
    case 'control':
      return playControl(effect.at);
    case 'bang':
      return audio.bang(INTERACT_POINTS['start.white']);
    case 'burst':
      return audio.pipeBurst(BURST_PIPE);
    case 'breaker':
      return audio.breaker(INTERACT_POINTS.relays);
    case 'keypad':
      return audio.codeLock(INTERACT_POINTS.keypad, effect.ok);
    case 'computer':
      return audio.computer(INTERACT_POINTS.computer, effect.what);
    case 'worker': {
      const at = workerSpot();
      if (at) audio.worker(at, effect.what === 'call' ? 'call' : 'groan');
      return;
    }
    case 'clock':
      if (effect.seconds !== 0) audio.clockMoved(effect.seconds > 0);
      return;
    case 'fuse.pickup':
      return audio.fusePickup(fusePosition);
    case 'fuse.install':
      return audio.fuseInstall(INTERACT_POINTS['generator.fuse']);
    case 'incident':
      if (effect.incident === 'tremor') audio.tremor();
      else if (effect.incident === 'blackout') audio.powerDown();
  }
}

/** What the loudspeakers say. Hints name a room. */
function announcementText(language: Language, { line, room }: AnnouncePayload): string {
  return translate(
    language,
    `game.announce.${line}`,
    room && { room: translate(language, `sign.room.${room}`) },
  );
}

/** Turns the state of the facility into sound. Lives inside the canvas (needs the camera). */
export function FacilitySound() {
  const language = useLanguage();
  const beepAt = useRef(0);
  const seen = useRef<GameView | null>(null);
  const shut = useRef<ReadonlySet<OpeningId>>(new Set());

  // Things that happened, from the server's effect messages.
  useEffect(() => gameSignals.on(playEffect), []);

  // Things that changed in the synced state (also right for people who just joined).
  useEffect(
    () =>
      useGameStore.subscribe((state, previous) => {
        if (state.notice && state.notice !== previous.notice) {
          const { notice } = state.notice;
          if (notice === 'radio.recharged' || notice === 'flashlight.recharged')
            audio.radioCharged();
          else if (notice === 'radio.busy') audio.radioRefused();
          else if (notice === 'radio.empty') {
            // If it has only just run out, its own dying sound (below) is enough.
            if (!useRadioStore.getState().on) audio.radioRefused();
          } else if (!QUIET.has(notice)) audio.denied();
        }
        if (state.announcement && state.announcement !== previous.announcement) {
          const { announcement } = state;
          const text = announcementText(language, announcement);
          audio.announce(text, language, URGENT.has(announcement.line));
        }
        if (state.speech && state.speech !== previous.speech) {
          // The words are subtitles; the voice is a groan.
          const at = workerSpot();
          if (at) audio.worker(at, 'groan');
        }
        const now = state.view;
        const before = previous.view;
        if (now === before) return;
        const fresh = now.round !== before.round;
        if (!fresh) {
          for (const id of DOOR_IDS) {
            const open = now.doors[id] === 'open';
            if (open !== (before.doors[id] === 'open')) {
              const d = DOORS[id];
              audio.doorSlide({ x: d.x, y: d.y + 1.3, z: d.z }, open);
            }
          }
        }
        if (before.fuse === 'carried' && now.fuse === 'world' && !fresh) {
          // Only now it is known where. It is heard when it lands.
          const { metres, startedAt } = worldFx.fuseFall;
          const wait = fallSeconds(metres) * 1000 - (performance.now() - startedAt);
          setTimeout(() => audio.fuseDrop(now.fusePosition, metres), Math.max(0, wait));
        }
        const me = useRoomStore.getState().sessionId;
        if (now.radioSpeaker !== before.radioSpeaker) {
          if (now.radioSpeaker === me) audio.radioKey(true);
          else if (before.radioSpeaker === me) audio.radioKey(false);
        }
        if (now.generator !== before.generator) {
          if (now.generator === 'tripped') audio.tripped(GENERATOR);
          if (now.generator === 'starting') audio.powerUp();
        }
        if (before.powerCut && !now.powerCut && !fresh && now.phase === 'playing') {
          audio.breakerOn(INTERACT_POINTS.relays);
        }
        if (now.exit === 'open' && before.exit !== 'open')
          audio.blastDoor({ x: EXIT_DOOR.x, y: 1.7, z: EXIT_DOOR.z });
        if (now.phase !== before.phase) {
          if (now.phase === 'won') audio.success();
          if (now.phase === 'lost') audio.failure();
        }
      }),
    [language],
  );

  useEffect(
    () =>
      useRadioStore.subscribe((now, before) => {
        if (now.on === before.on || useGameStore.getState().view.phase !== 'playing') return;
        if (now.on) audio.radioBack();
        else audio.radioOff();
      }),
    [],
  );

  useEffect(() => () => audio.silence(), []);

  useFrame(({ camera, clock }) => {
    camera.getWorldDirection(forward);
    const view = useGameStore.getState().view;
    if (seen.current !== view) {
      seen.current = view;
      shut.current = shutOpenings(view);
      for (const [i, { spot }] of view.stations.entries()) {
        audio.placeLoop(CHARGERS[i]!, STATION_SPOTS[spot]!);
      }
    }
    graph.setWorld(shut.current, waterSurface.y);
    graph.listen(camera.position, forward);
    if (!audio.running) return;
    const playing = view.phase === 'playing';
    const time = clock.elapsedTime;
    const { battery, on } = useRadioStore.getState();
    if (playing && on && battery <= LOW_BATTERY && time > beepAt.current) {
      const talking = view.radioSpeaker === useRoomStore.getState().sessionId;
      beepAt.current = time + (talking ? LOW_BEEP : LOW_BEEP * 5);
      audio.radioLow();
    }
    const blackout = activeIncident('blackout');
    const power = view.generator === 'running';
    audio.setLoop('air', blackout ? 0.05 : 0.16);
    audio.setLoop('hum', blackout ? 0 : power ? 0.75 : 0.4, power ? 1 : 0.92);
    audio.setLoop(
      'generator',
      power ? 0.75 : view.generator === 'starting' ? 0.5 : 0,
      power ? 1 : view.generator === 'starting' ? 0.6 : 0.3,
      0.9,
    );
    audio.setLoop(
      'pump',
      view.pump === 'running' ? 0.7 : 0,
      view.pump === 'running' ? 1 : 0.4,
      0.8,
    );
    for (const [i, name] of CHARGERS.entries()) {
      const station = view.stations[i];
      // A quiet hum on standby; loud, and climbing with the battery, while someone charges.
      if (!station || !stationPowered(view, station)) audio.setLoop(name, 0);
      else if (!station.user) audio.setLoop(name, 0.09, 0.8);
      else audio.setLoop(name, 0.85, 1 + 0.7 * chargeOf(station.user, station.device), 0.25);
    }
    audio.setLoop('water', 0.25 + view.water * 0.8);
    audio.setLoop('steam', activeIncident('steam') ? 0.5 : 0.015, 1, 0.12);
    const left = view.timeLeft;
    audio.setTension(
      !playing ? 0.05 : Math.max(0.15, 1 - left / Math.max(1, view.roundSeconds), view.water),
    );
    audio.ambience(time, {
      active: true,
      alarm: !playing
        ? 'off'
        : left <= 60 || view.water > 0.75
          ? 'fast'
          : view.exit === 'open'
            ? 'slow'
            : 'off',
    });
  });
  return null;
}
