import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Button } from '../../components/Button';
import { Alert } from '../../components/Feedback';
import { Icon } from '../../components/Icon';
import { useT } from '../../i18n';
import { useVoicePrefs, voicePrefs } from '../../stores/voice-prefs';
import { microphone } from '../../world/audio/microphone';

interface Device {
  id: string;
  label: string;
}
/** Chrome lists these besides the real ones. */
const ALIASES = new Set(['', 'default', 'communications']);

/** The microphones of this computer; read again when one is plugged in or access is given. */
function useMicrophones(access: boolean): Device[] {
  const [devices, setDevices] = useState<Device[]>([]);
  useEffect(() => {
    const media = navigator.mediaDevices as MediaDevices | undefined;
    if (!media?.enumerateDevices) return;
    let current = true;
    const read = async () => {
      const all = await media.enumerateDevices().catch(() => []);
      if (!current) return;
      setDevices(
        all
          .filter((d) => d.kind === 'audioinput' && !ALIASES.has(d.deviceId))
          .map((d) => ({ id: d.deviceId, label: d.label })),
      );
    };
    const changed = () => void read();
    changed();
    media.addEventListener('devicechange', changed);
    return () => {
      current = false;
      media.removeEventListener('devicechange', changed);
    };
  }, [access]);
  return devices;
}

/** Moves with the voice. */
function LevelMeter() {
  const bar = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let frame = 0;
    let shown = 0;
    const loop = () => {
      shown += (microphone.level - shown) * 0.25;
      if (bar.current) bar.current.style.transform = `scaleX(${shown})`;
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div className="voice-meter" data-testid="mic-meter" aria-hidden="true">
      <span ref={bar} />
    </div>
  );
}

/**
 * Voice choices of this computer: microphone, a test that it works, and (inside a room, as
 * children) the volume of the other players. They apply at once, without saving.
 */
export function VoiceSettings({ children }: { children?: ReactNode }) {
  const t = useT();
  const id = useId();
  const chosen = useVoicePrefs((s) => s.microphone);
  const [testing, setTesting] = useState(false);
  const [refused, setRefused] = useState(false);
  /** Already open for the voice chat. */
  const [live] = useState(() => microphone.active);
  const devices = useMicrophones(testing || live);
  const listening = testing || live;
  const named = devices.some((d) => d.label !== '');

  useEffect(() => () => microphone.close('test'), []);

  async function toggle() {
    if (testing) {
      microphone.close('test');
      setTesting(false);
      return;
    }
    setRefused(false);
    try {
      await microphone.open('test');
      setTesting(true);
    } catch {
      setRefused(true);
    }
  }

  return (
    <fieldset className="settings-row voice-settings" style={{ border: 0, margin: 0 }}>
      <legend className="settings-row__label" style={{ padding: 0, marginBottom: 8 }}>
        {t('settings.voice.title')}
      </legend>
      <p className="voice-settings__tip" data-testid="headphones-tip">
        <Icon name="headphones" size={22} />
        {t('settings.voice.headphones')}
      </p>
      <div className="voice-settings__mic">
        <label htmlFor={`${id}-mic`}>{t('settings.voice.microphone')}</label>
        <select
          id={`${id}-mic`}
          className="field__input"
          value={chosen ?? ''}
          onChange={(event) => voicePrefs.setMicrophone(event.target.value || null)}
          data-testid="microphone"
        >
          <option value="">{t('settings.voice.defaultMic')}</option>
          {devices.map((device, i) => (
            <option key={device.id} value={device.id}>
              {device.label || t('settings.voice.unnamedMic', { number: i + 1 })}
            </option>
          ))}
        </select>
      </div>
      {!named && <p className="field__hint">{t('settings.voice.namesHint')}</p>}
      {listening && <LevelMeter />}
      {!live && (
        <Button size="sm" onClick={() => void toggle()} data-testid="mic-test">
          <Icon name={testing ? 'x' : 'mic'} size={16} />
          {t(testing ? 'settings.voice.testStop' : 'settings.voice.test')}
        </Button>
      )}
      {refused && <Alert tone="error">{t('room.voice.denied')}</Alert>}
      {listening && <p className="field__hint">{t('settings.voice.testHint')}</p>}
      {children}
      <p className="field__hint">{t('settings.voice.savedHere')}</p>
    </fieldset>
  );
}
