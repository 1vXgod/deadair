import { DOOR_IDS, DOORS, EXIT_DOOR, INTERACT_POINTS, type Point3 } from '@deadair/shared';
import { useFrame } from '@react-three/fiber';
import { useEffect } from 'react';
import { Vector3 } from 'three';
import { translate, useLanguage } from '../../i18n';
import { activeIncident, gameSignals, useGameStore } from '../game-store';
import { audio } from './engine';

const forward = new Vector3();
const GENERATOR: Point3 = { x: 26, y: 1.6, z: -4 };
const URGENT = new Set([
  'generator.tripped',
  'time.60',
  'time.30',
  'flood.75',
  'flood.90',
  'round.lost.time',
  'round.lost.flood',
]);

/** Turns the state of the facility into sound. Lives inside the canvas (needs the camera). */
export function FacilitySound() {
  const language = useLanguage();

  // Things that happened, from the server's effect messages.
  useEffect(
    () =>
      gameSignals.on((effect) => {
        const fuse = useGameStore.getState().view.fusePosition;
        switch (effect.kind) {
          case 'switch':
            return audio.switchClunk(INTERACT_POINTS[`generator.${effect.color}`]);
          case 'valve':
            return audio.valve(INTERACT_POINTS['pump.valve']);
          case 'panel':
            return audio.panel(INTERACT_POINTS['pump.panel']);
          case 'fuse.pickup':
            return audio.fusePickup(fuse);
          case 'fuse.drop':
            return audio.fuseDrop(fuse);
          case 'fuse.install':
            return audio.fuseInstall(INTERACT_POINTS['generator.fuse']);
          case 'incident':
            if (effect.incident === 'tremor') audio.tremor();
            else if (effect.incident === 'blackout') audio.powerDown();
        }
      }),
    [],
  );

  // Things that changed in the synced state (also right for people who just joined).
  useEffect(
    () =>
      useGameStore.subscribe((state, previous) => {
        if (state.notice && state.notice !== previous.notice) {
          if (!['fuse.pickedUp'].includes(state.notice.notice)) audio.denied();
        }
        if (state.announcement && state.announcement !== previous.announcement) {
          const { line } = state.announcement;
          audio.announce(translate(language, `game.announce.${line}`), language, URGENT.has(line));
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
        if (now.generator !== before.generator) {
          if (now.generator === 'tripped') audio.tripped(GENERATOR);
          if (now.generator === 'starting') audio.powerUp();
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

  useEffect(() => () => audio.silence(), []);

  useFrame(({ camera, clock }) => {
    camera.getWorldDirection(forward);
    audio.setListener(camera.position, forward);
    if (!audio.running) return;
    const view = useGameStore.getState().view;
    const playing = view.phase === 'playing';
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
    audio.setLoop('water', 0.25 + view.water * 0.8);
    audio.setLoop('steam', activeIncident('steam') ? 0.5 : 0.015, 1, 0.12);
    const left = view.timeLeft;
    audio.setTension(
      !playing ? 0.05 : Math.max(0.15, 1 - left / Math.max(1, view.roundSeconds), view.water),
    );
    audio.ambience(clock.elapsedTime, {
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
