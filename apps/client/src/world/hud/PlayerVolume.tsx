import { isBot } from '@deadair/shared';
import { useT } from '../../i18n';
import { PLAYER_VOLUME_MAX, useVoicePrefs, voicePrefs } from '../../stores/voice-prefs';
import { useRoomStore, type PlayerView } from '../net/room-store';

/** How loud this player is for us. Remembered on this computer. */
export function PlayerVolume({ player }: { player: PlayerView }) {
  const t = useT();
  const volume = useVoicePrefs((s) => s.volumes[player.userId] ?? 100);
  return (
    <label className="players__volume">
      <span className="sr-only">{t('room.volume', { name: player.displayName })}</span>
      <input
        type="range"
        min={0}
        max={PLAYER_VOLUME_MAX}
        step={5}
        value={volume}
        onChange={(e) => voicePrefs.setVolume(player.userId, Number(e.target.value))}
      />
      <output>{volume}%</output>
    </label>
  );
}

/** Everyone else in the room with their volume, for the settings. */
export function PlayerVolumes() {
  const t = useT();
  const players = useRoomStore((s) => s.players);
  const me = useRoomStore((s) => s.sessionId);
  const others = players.filter((p) => p.sessionId !== me && !isBot(p.userId));
  if (others.length === 0) return null;
  return (
    <div className="voice-settings__players" data-testid="player-volumes">
      <span className="settings-row__label">{t('settings.voice.players')}</span>
      {others.map((p) => (
        <div key={p.sessionId}>
          <span>{p.displayName}</span>
          <PlayerVolume player={p} />
        </div>
      ))}
    </div>
  );
}
