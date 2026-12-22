import signFont from '@fontsource/barlow-condensed/files/barlow-condensed-latin-700-normal.woff?url';
import {
  FALL,
  MOVEMENT_STATES,
  NETWORK_TICK_HZ,
  PLAYER_CENTER_Y,
  PLAYER_HALF_HEIGHT,
  PLAYER_RADIUS,
} from '@deadair/shared';
import { Billboard, Text } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { MathUtils, Vector3, type Group } from 'three';
import { Breathing, breathVoice } from './audio/breath';
import { audio } from './audio/engine';
import { STEP_VOLUME, stepSurface, STRIDE } from './audio/steps';
import { glow } from './facility/beam';
import { useGameStore } from './game-store';
import { lerpAngle } from './net/interpolation';
import { livePoses, liveBodies, type TorchPose } from './net/live-poses';
import { useRadioStore } from './net/radio-store';
import { roomConnection, useRoomStore, type PlayerView } from './net/room-store';
import { atStation, setStation } from './net/station-store';
import { useTorchStore } from './net/torch-store';
import { requestTeleport, type PlayerSnapshot } from './player-state';
import { helmetColor } from './helmet';
import { myStamina } from './stamina';
import { RUNG } from './walker';
import { Worker, type WorkerPose } from './Worker';

const SEND_INTERVAL = 1 / NETWORK_TICK_HZ;

/**
 * When this frame began, on the clock of performance.now(). The scripts of a frame start sooner
 * or later, depending on what else the computer does; drawn by their time, others would stutter.
 */
const frameTime = () => Number(document.timeline.currentTime ?? performance.now());

/**
 * Sends the local player's pose at 20 Hz (only when it changed), applies teleports
 * from the server, and notices when we stand at a charging station.
 */
export function NetworkSync({ snapshot }: { snapshot: RefObject<PlayerSnapshot> }) {
  const elapsed = useRef(0);
  useFrame((_, delta) => {
    const s = snapshot.current;
    const teleport = roomConnection.pendingTeleport;
    if (teleport) {
      roomConnection.pendingTeleport = null;
      requestTeleport(s, teleport);
    }
    elapsed.current += delta;
    if (elapsed.current < SEND_INTERVAL) return;
    elapsed.current %= SEND_INTERVAL;
    // Skip until the controller has produced a real position.
    if (s.center.lengthSq() === 0) return;
    setStation(
      atStation(useGameStore.getState().view, roomConnection.sessionId, s.center, {
        radio: useRadioStore.getState().battery,
        flashlight: useTorchStore.getState().battery,
      }),
    );
    roomConnection.sendMove({
      x: s.center.x,
      y: s.center.y,
      z: s.center.z,
      yaw: s.facing,
      state: s.movement,
      exhausted: myStamina.exhausted,
    });
  });
  return null;
}

const TAG_DISTANCE = 16;

function RemotePlayer({ player, motionReduced }: { player: PlayerView; motionReduced: boolean }) {
  const group = useRef<Group>(null);
  const body = useRef<Group>(null);
  const tag = useRef<Group>(null);
  const facing = useRef<number | null>(null);
  const last = useRef(new Vector3());
  const stride = useRef(0);
  const climbed = useRef(0);
  /** The highest they have been since their feet left the ground; null while on the ground. */
  const peak = useRef<number | null>(null);
  const breathing = useRef(new Breathing(breathVoice(player.userId)));
  const pose = useRef<WorkerPose>({ speed: 0, state: 'idle' });
  const carrying = useGameStore(
    (s) => s.view.fuse === 'carried' && s.view.fuseHolder === player.sessionId,
  );
  const onRadio = useGameStore((s) => s.view.radioSpeaker === player.sessionId);
  const torch = player.flashlight && player.connected;
  const beam = useRef<TorchPose>({ glow: 0, position: new Vector3(), direction: new Vector3() });
  const [seed] = useState(() => Math.random());
  const wasLit = useRef(torch);
  useEffect(() => {
    if (wasLit.current === torch) return;
    wasLit.current = torch;
    // The button can be heard; a battery that runs out can't.
    const at = livePoses.remote.get(player.userId);
    const empty = !torch && liveBodies.get(player.userId)?.lightBattery === 0;
    if (at && !empty && useGameStore.getState().view.phase === 'playing') audio.torchClick(at);
  }, [torch, player.userId]);
  useEffect(() => {
    livePoses.torches.set(player.userId, beam.current);
    const breath = breathing.current;
    return () => {
      livePoses.remote.delete(player.userId);
      livePoses.torches.delete(player.userId);
      liveBodies.delete(player.userId);
      breath.stop();
    };
  }, [player.userId]);

  useFrame(({ camera, clock }, delta) => {
    const buffer = roomConnection.buffers.get(player.sessionId);
    const sample = buffer?.draw(frameTime());
    if (!sample || !group.current || !body.current) return;
    group.current.position.set(sample.x, sample.y, sample.z);
    const state = MOVEMENT_STATES[sample.state] ?? 'idle';
    const climbing = state === 'climb';
    // Smooth the facing on top of the interpolated yaw. The ladder hangs on a north wall.
    const wanted = climbing ? Math.PI : sample.yaw;
    facing.current =
      facing.current === null ? wanted : lerpAngle(facing.current, wanted, Math.min(1, delta * 12));
    body.current.rotation.y = facing.current;

    const moved = Math.hypot(sample.x - last.current.x, sample.z - last.current.z);
    const rise = Math.abs(sample.y - last.current.y);
    last.current.set(sample.x, sample.y, sample.z);
    // A teleport (new round) is not a sprint.
    const covered = climbing ? rise : moved;
    const speed = covered > 2 ? 0 : covered / Math.max(delta, 1e-3);
    pose.current.speed = MathUtils.damp(pose.current.speed, Math.min(speed, 7), 12, delta);
    pose.current.state = state;
    if (climbing && rise < 2) {
      climbed.current += rise;
      if (climbed.current > RUNG) {
        climbed.current -= RUNG;
        audio.rung(sample);
      }
    }
    if (state === 'jump' || state === 'fall') {
      peak.current = Math.max(peak.current ?? sample.y, sample.y);
    } else if (peak.current !== null) {
      const fell = peak.current - sample.y;
      peak.current = null;
      if (fell > FALL.hurtMetres) audio.hardLanding(sample);
      if (fell > 0.3 && !climbing) audio.footstep(sample, stepSurface(sample), 1);
    }
    // Their steps sound like ours: one per stride actually covered.
    if ((state === 'walk' || state === 'run') && speed > 0.6) {
      const before = Math.floor(stride.current);
      stride.current += moved / STRIDE[state];
      if (Math.floor(stride.current) !== before) {
        audio.footstep(sample, stepSurface(sample), STEP_VOLUME[state]);
      }
    }

    const vitals = liveBodies.get(player.userId);
    const inRound = player.connected && useGameStore.getState().view.phase === 'playing';
    breathing.current.update(
      delta,
      vitals && inRound
        ? { level: vitals.stamina, exhausted: vitals.exhausted, running: state === 'run' }
        : null,
      sample,
    );

    let tracked = livePoses.remote.get(player.userId);
    if (!tracked) {
      tracked = new Vector3();
      livePoses.remote.set(player.userId, tracked);
    }
    tracked.copy(group.current.position);

    beam.current.glow = torch
      ? glow((vitals?.lightBattery ?? 100) / 100, clock.elapsedTime, seed, motionReduced)
      : 0;

    if (tag.current) {
      const distance = camera.position.distanceTo(tracked);
      const { phase } = useGameStore.getState().view;
      // Smaller up close, so that a name never fills the view; gone behind the results.
      tag.current.visible = distance < TAG_DISTANCE && phase !== 'won' && phase !== 'lost';
      tag.current.scale.setScalar(MathUtils.clamp(distance / 3.5, 0.4, 1));
    }
  });

  return (
    <group ref={group} name={`remote-${player.sessionId}`}>
      <group ref={body}>
        <group position={[0, -PLAYER_CENTER_Y, 0]}>
          <Worker
            color={helmetColor(player.userId)}
            pose={pose}
            carrying={carrying}
            torch={torch}
            beam={beam}
            radio={onRadio}
          />
        </group>
      </group>
      <group ref={tag} position={[0, PLAYER_HALF_HEIGHT + PLAYER_RADIUS + 0.34, 0]}>
        <Billboard>
          <Text
            font={signFont}
            fontSize={0.17}
            letterSpacing={0.04}
            color={player.connected ? '#e7e9ee' : '#8b9099'}
            outlineWidth={0.012}
            outlineColor="#0b0d10"
            anchorY="middle"
          >
            {player.displayName}
          </Text>
          {(player.speaking || onRadio) && <SpeakingBars radio={onRadio} />}
        </Billboard>
      </group>
    </group>
  );
}

/** Three moving bars under the name of whoever is talking; amber on the radio. */
function SpeakingBars({ radio }: { radio: boolean }) {
  const bars = useRef<Group>(null);
  useFrame(({ clock }) => {
    for (const [i, bar] of (bars.current?.children ?? []).entries()) {
      bar.scale.y = 0.35 + 0.65 * Math.abs(Math.sin(clock.elapsedTime * 9 + i * 1.3));
    }
  });
  return (
    <group ref={bars} position={[0, -0.17, 0]}>
      {[-1, 0, 1].map((i) => (
        <mesh key={i} position={[i * 0.045, 0, 0]}>
          <planeGeometry args={[0.026, 0.1]} />
          <meshBasicMaterial color={radio ? '#ffb020' : '#6dffa4'} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}

/** Our own worker, shown while the lobby camera is looking at the crew. */
export function OwnWorker({ snapshot }: { snapshot: RefObject<PlayerSnapshot> }) {
  const me = useRoomStore((s) => s.players.find((p) => p.sessionId === s.sessionId));
  const group = useRef<Group>(null);
  const pose = useRef<WorkerPose>({ speed: 0, state: 'idle' });
  useFrame(() => {
    const { position, facing } = snapshot.current;
    group.current?.position.copy(position);
    if (group.current) group.current.rotation.y = facing;
  });
  if (!me) return null;
  return (
    <group ref={group}>
      <Worker color={helmetColor(me.userId)} pose={pose} />
    </group>
  );
}

/** Every other player in the room, drawn from the interpolation buffers. */
export function RemotePlayers({ motionReduced }: { motionReduced: boolean }) {
  const players = useRoomStore((s) => s.players);
  const me = useRoomStore((s) => s.sessionId);
  return (
    <>
      {players
        .filter((p) => p.sessionId !== me)
        .map((p) => (
          <RemotePlayer key={p.sessionId} player={p} motionReduced={motionReduced} />
        ))}
    </>
  );
}
