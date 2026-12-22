import {
  INTERACT_POINTS,
  LOCKER_SPOTS,
  roomPowered,
  STAFF_BOARD,
  SYMBOL_WALL_SPOTS,
  type RoundSetup,
  type WallSpot,
} from '@deadair/shared';
import { useMemo, type ReactNode } from 'react';
import { useT } from '../../i18n';
import { useGameStore, worldFx } from '../game-store';
import { blink } from './blink';
import { Drawing } from './Drawing';
import type { Kit } from './kit';
import { Lamp } from './Lamp';
import { Model } from './Model';
import {
  codeLockFace,
  lockerTag,
  monitorPicture,
  RELAY_FACE,
  relayFace,
  relayX,
  relayY,
  STAFF_FACE,
  staffFace,
  SYMBOL_BOARD,
  symbolBoard,
} from './wall-art';

const view = () => useGameStore.getState().view;

/** Something on a wall: +z comes out of it. */
function OnWall({ spot, children }: { spot: WallSpot; children: ReactNode }) {
  return (
    <group position={[spot.x, spot.y, spot.z]} rotation={[0, spot.rotationY, 0]}>
      {children}
    </group>
  );
}

// ---------------------------------------------------------------------------
// Task 3
// ---------------------------------------------------------------------------

function buildSymbolFrame(kit: Kit) {
  const [w, h] = SYMBOL_BOARD;
  kit.box('paint', '#3a414d', [w + 0.12, h + 0.12, 0.05], [0, 0, 0.025], { bevel: 0.014 });
}

function SymbolWall({ setup }: { setup: RoundSetup }) {
  const t = useT();
  const title = t('sign.symbolWall').toUpperCase();
  const map = useMemo(() => symbolBoard(title, setup.wall), [title, setup.wall]);
  return (
    <OnWall spot={SYMBOL_WALL_SPOTS[setup.wallSpot]!}>
      <Model build={buildSymbolFrame} />
      <Drawing map={map} size={SYMBOL_BOARD} position={[0, 0, 0.053]} glow={0.12} />
    </OnWall>
  );
}

/** Two brass contacts under every relay. */
function buildContacts(kit: Kit) {
  for (let row = 0; row < 3; row++)
    for (let column = 0; column < 4; column++)
      for (const s of [-1, 1])
        kit.cylinder(
          'steel',
          '#c8963f',
          0.012,
          0.05,
          [relayX(column) + s * 0.05, relayY(row) - 0.138, 0.02],
          { axis: 'z', sides: 8 },
        );
}

function RelayBoard({ setup }: { setup: RoundSetup }) {
  const t = useT();
  const title = t('sign.relays').toUpperCase();
  const map = useMemo(() => relayFace(title, setup.rows), [title, setup.rows]);
  const p = INTERACT_POINTS.relays;
  return (
    <group position={[p.x, p.y, p.z - 0.038]}>
      <Drawing map={map} size={RELAY_FACE} glow={0.16} />
      <Model build={buildContacts} />
      {setup.rows.map((_, row) => (
        <Lamp
          key={row}
          position={[0.63, relayY(row), 0.01]}
          scale={1.5}
          color={() => (view().relays ? '#46ff8a' : view().relaysLocked ? '#ff2a1c' : '#ffb020')}
          level={(time) =>
            view().relays ? 1 : view().relaysLocked ? blink(time + row * 0.12, 3) : 0.55
          }
        />
      ))}
    </group>
  );
}

// ---------------------------------------------------------------------------
// The password: staff board and lockers
// ---------------------------------------------------------------------------

function buildStaffFrame(kit: Kit) {
  const [w, h] = STAFF_FACE;
  kit.box('paint', '#5a4632', [w + 0.12, h + 0.12, 0.05], [0, 0, 0.025], { bevel: 0.014 });
}

function StaffBoard({ setup }: { setup: RoundSetup }) {
  const t = useT();
  const map = useMemo(
    () =>
      staffFace(
        t('sign.staff').toUpperCase(),
        setup.staff.map(({ name, department, since }) => ({
          name,
          about: t(`game.worker.${department}`),
          since: t('sign.staff.since', { year: since }),
        })),
      ),
    [t, setup.staff],
  );
  return (
    <OnWall spot={STAFF_BOARD}>
      <Model build={buildStaffFrame} />
      <Drawing map={map} size={STAFF_FACE} position={[0, 0, 0.053]} glow={0.12} />
    </OnWall>
  );
}

function LockerTag({
  spot,
  number,
  name,
}: {
  spot: WallSpot;
  number: number;
  name: string | null;
}) {
  const map = useMemo(() => lockerTag(number, name), [number, name]);
  return (
    <OnWall spot={spot}>
      <Drawing map={map} size={[0.46, 0.21]} glow={0.12} />
    </OnWall>
  );
}

// ---------------------------------------------------------------------------

/** The screen on the desk of the shift office, as seen by those who are not sitting there. */
function DeskComputer() {
  const t = useT();
  const status = useGameStore((s) => (roomPowered(s.view, 'office') ? s.view.computer : 'off'));
  const words = t('screen.password');
  const map = useMemo(
    () => (status === 'off' ? null : monitorPicture(status, words)),
    [status, words],
  );
  const p = INTERACT_POINTS.computer;
  return (
    <group position={[p.x, p.y, 14.2265]}>
      {map ? (
        <Drawing map={map} size={[0.54, 0.32]} lit />
      ) : (
        <mesh>
          <planeGeometry args={[0.54, 0.32]} />
          <meshStandardMaterial color="#07090c" roughness={0.16} metalness={0.3} />
        </mesh>
      )}
      <group position={[0.25, -0.173, 0.001]}>
        <Lamp
          position={[0, 0, 0]}
          scale={0.18}
          color={() => (status === 'off' ? '#ff2a1c' : '#46ff8a')}
          level={(time) => (status === 'off' ? blink(time, 0.5) * 0.6 : 1)}
        />
      </group>
    </group>
  );
}

const CODE_LAMP_MS = 1_400;

function CodeLock() {
  const map = useMemo(() => codeLockFace(), []);
  const p = INTERACT_POINTS.keypad;
  const recent = () => performance.now() - worldFx.keypad.at < CODE_LAMP_MS;
  const open = () => view().doors.hatch !== 'locked' || (recent() && worldFx.keypad.ok);
  return (
    <group position={[p.x, p.y, p.z + 0.021]}>
      <Drawing map={map} size={[0.18, 0.28]} position={[0, -0.02, 0.001]} glow={0.25} />
      <Lamp
        position={[0, 0.145, 0]}
        scale={0.6}
        color={() => (open() ? '#46ff8a' : '#ff2a1c')}
        level={(time) => (recent() && !worldFx.keypad.ok ? blink(time, 6) * 1.4 : 0.7)}
      />
    </group>
  );
}

/** Everything of the puzzles that hangs or stands somewhere, apart from the generator and pumps. */
export function Puzzles() {
  const setup = useGameStore((s) => s.view.setup);
  return (
    <>
      <DeskComputer />
      <CodeLock />
      {setup && (
        <>
          <SymbolWall setup={setup} />
          <RelayBoard setup={setup} />
          <StaffBoard setup={setup} />
          {setup.lockers.map((locker, i) => (
            <LockerTag key={i} spot={LOCKER_SPOTS[i]!} {...locker} />
          ))}
        </>
      )}
    </>
  );
}
