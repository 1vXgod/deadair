import signFont from '@fontsource/barlow-condensed/files/barlow-condensed-latin-700-normal.woff?url';
import {
  MOVEMENT_STATES,
  NETWORK_TICK_HZ,
  PLAYER_CENTER_Y,
  PLAYER_HALF_HEIGHT,
  PLAYER_RADIUS,
} from '@deadair/shared';
import { Billboard, Text } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useRef, type RefObject } from 'react';
import {
  AdditiveBlending,
  BufferAttribute,
  ConeGeometry,
  DoubleSide,
  MathUtils,
  Vector3,
  type Group,
} from 'three';
import { Breathing } from './audio/breath';
import { audio } from './audio/engine';
import { STEP_VOLUME, stepSurface, STRIDE } from './audio/steps';
import { useGameStore } from './game-store';
import { lerpAngle } from './net/interpolation';
import { livePoses, liveBodies } from './net/live-poses';
import { atStation, setRadio } from './net/radio-store';
import { roomConnection, useRoomStore, type PlayerView } from './net/room-store';
import { requestTeleport, type PlayerSnapshot } from './player-state';
import { helmetColor } from './helmet';
import { myStamina } from './stamina';
import { Worker, type WorkerPose } from './Worker';

const SEND_INTERVAL = 1 / NETWORK_TICK_HZ;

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
    const { view } = useGameStore.getState();
    const { sessionId } = roomConnection;
    setRadio({
      station: view.phase === 'playing' ? atStation(view, sessionId, s.center) : 'none',
    });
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
const beamGeometry = new ConeGeometry(0.62, 3.4, 20, 1, true)
  .translate(0, -1.7, 0)
  .rotateX(-Math.PI / 2);
{
  // Fades to black (nothing, when added) along the beam.
  const at = beamGeometry.getAttribute('position');
  const fade = new Float32Array(at.count * 3);
  for (let i = 0; i < at.count; i++) fade.fill(at.getZ(i) < 0.1 ? 1 : 0, i * 3, i * 3 + 3);
  beamGeometry.setAttribute('color', new BufferAttribute(fade, 3));
}

function RemotePlayer({ player }: { player: PlayerView }) {
  const group = useRef<Group>(null);
  const body = useRef<Group>(null);
  const tag = useRef<Group>(null);
  const facing = useRef<number | null>(null);
  const last = useRef(new Vector3());
  const stride = useRef(0);
  const breathing = useRef(new Breathing());
  const pose = useRef<WorkerPose>({ speed: 0, state: 'idle' });
  const carrying = useGameStore(
    (s) => s.view.fuse === 'carried' && s.view.fuseHolder === player.sessionId,
  );
  const onRadio = useGameStore((s) => s.view.radioSpeaker === player.sessionId);
  const torch = player.flashlight && player.connected;
  useEffect(
    () => () => {
      livePoses.remote.delete(player.userId);
      livePoses.torches.delete(player.userId);
      liveBodies.delete(player.userId);
    },
    [player.userId],
  );

  useFrame(({ camera }, delta) => {
    const buffer = roomConnection.buffers.get(player.sessionId);
    const sample = buffer?.sample(performance.now());
    if (!sample || !group.current || !body.current) return;
    group.current.position.set(sample.x, sample.y, sample.z);
    // Smooth the facing on top of the interpolated yaw.
    facing.current =
      facing.current === null
        ? sample.yaw
        : lerpAngle(facing.current, sample.yaw, Math.min(1, delta * 12));
    body.current.rotation.y = facing.current;

    const moved = Math.hypot(sample.x - last.current.x, sample.z - last.current.z);
    last.current.set(sample.x, sample.y, sample.z);
    // A teleport (new round) is not a sprint.
    const speed = moved > 2 ? 0 : moved / Math.max(delta, 1e-3);
    pose.current.speed = MathUtils.damp(pose.current.speed, Math.min(speed, 7), 12, delta);
    pose.current.state = MOVEMENT_STATES[sample.state] ?? 'idle';
    // Their steps sound like ours: one per stride actually covered.
    const { state } = pose.current;
    if ((state === 'walk' || state === 'run') && speed > 0.6) {
      const before = Math.floor(stride.current);
      stride.current += moved / STRIDE[state];
      if (Math.floor(stride.current) !== before) {
        audio.footstep(sample, stepSurface(sample), STEP_VOLUME[state]);
      }
    }

    const vitals = liveBodies.get(player.userId);
    if (vitals && player.connected && useGameStore.getState().view.phase === 'playing') {
      breathing.current.update(delta, vitals.stamina, vitals.exhausted, sample);
    }

    let tracked = livePoses.remote.get(player.userId);
    if (!tracked) {
      tracked = new Vector3();
      livePoses.remote.set(player.userId, tracked);
    }
    tracked.copy(group.current.position);

    let light = livePoses.torches.get(player.userId);
    if (!light) {
      light = { on: false, position: new Vector3(), direction: new Vector3() };
      livePoses.torches.set(player.userId, light);
    }
    light.on = torch;
    light.direction.set(Math.sin(facing.current), -0.12, Math.cos(facing.current)).normalize();
    light.position.copy(tracked).addScaledVector(light.direction, 0.4);
    light.position.y += 0.3;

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
            radio={onRadio}
          />
        </group>
        {torch && (
          <mesh geometry={beamGeometry} position={[-0.29, 0.24, 0.45]} dispose={null}>
            <meshBasicMaterial
              color={[0.09, 0.085, 0.07]}
              vertexColors
              transparent
              depthWrite={false}
              blending={AdditiveBlending}
              side={DoubleSide}
            />
          </mesh>
        )}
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
export function RemotePlayers() {
  const players = useRoomStore((s) => s.players);
  const me = useRoomStore((s) => s.sessionId);
  return (
    <>
      {players
        .filter((p) => p.sessionId !== me)
        .map((p) => (
          <RemotePlayer key={p.sessionId} player={p} />
        ))}
    </>
  );
}
