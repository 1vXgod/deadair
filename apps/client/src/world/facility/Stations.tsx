import { STATION_SPOTS, stationPowered } from '@deadair/shared';
import { useT } from '../../i18n';
import { useGameStore } from '../game-store';
import { chargeOf } from '../net/charge';
import { blink } from './blink';
import { Plate } from './Drawing';
import { Lamp } from './Lamp';
import { Model } from './Model';
import { buildHandset, buildStation, buildStationLight } from './radio-models';
import { buildTorch } from './torch-model';

const LAMPS = 5;

/** Red without power, green when free; while something charges the lamps count its battery. */
function Station({ index }: { index: number }) {
  const user = useGameStore((s) => s.view.stations[index]?.user ?? '');
  const device = useGameStore((s) => s.view.stations[index]?.device ?? 'radio');
  const talking = useGameStore((s) => user !== '' && s.view.radioSpeaker === user);
  const powered = useGameStore((s) => {
    const station = s.view.stations[index];
    return station !== undefined && stationPowered(s.view, station);
  });
  return (
    <>
      <Model build={buildStation} />
      {powered && <Model build={buildStationLight} shadow={false} />}
      {user !== '' && device === 'radio' && !talking && (
        <group position={[0, -0.06, 0.125]} scale={1.15}>
          <Model build={buildHandset} />
        </group>
      )}
      {user !== '' && device === 'flashlight' && (
        // Standing in the dock, glass up.
        <group position={[0, -0.045, 0.125]} rotation={[-Math.PI / 2, 0, 0]} scale={1.15}>
          <Model build={buildTorch} />
        </group>
      )}
      {Array.from({ length: LAMPS }, (_, i) => (
        <Lamp
          key={i}
          position={[(i - (LAMPS - 1) / 2) * 0.095, 0.31, 0.207]}
          scale={0.85}
          color={!powered ? '#ff2a1c' : user ? '#ffb020' : '#46ff8a'}
          level={(time) => {
            if (!powered) return i === 2 ? blink(time, 0.5) * 0.8 : 0;
            if (!user) return 0.8;
            const filled = chargeOf(user, device) * LAMPS;
            return filled >= i + 1 ? 1.2 : filled >= i ? blink(time, 2.5) : 0.04;
          }}
        />
      ))}
    </>
  );
}

/** The charging stations of this round, wherever the server put them. */
export function Stations() {
  const spots = useGameStore((s) => s.view.stations.map((station) => station.spot).join());
  const t = useT();
  if (spots === '') return null;
  return spots.split(',').map((spot, index) => {
    const at = STATION_SPOTS[Number(spot)]!;
    return (
      <group key={spot} position={[at.x, at.y, at.z]} rotation={[0, at.rotationY, 0]}>
        <Station index={index} />
        <Plate
          text={t('sign.station').toUpperCase()}
          size={[1.1, 0.2]}
          position={[0, 0.58, 0.03]}
          color="#dff5e6"
          plate="#1f5a3a"
        />
      </group>
    );
  });
}
