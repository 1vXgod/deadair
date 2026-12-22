import { KEYPAD, SHAFT_CODE_LENGTH } from '@deadair/shared';
import { useEffect, useState } from 'react';
import { useT } from '../../i18n';
import { gameSignals } from '../game-store';
import { roomConnection } from '../net/room-store';
import { digitOf, useKeys } from './use-keys';
import { WorkPanel } from './WorkPanel';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

/** The code lock on the hatch of the service shaft. */
export function KeypadPanel({ onClose }: { onClose: () => void }) {
  const t = useT();
  const [code, setCode] = useState('');
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = gameSignals.on((effect) => {
      if (effect.kind !== 'keypad' || effect.ok) return;
      setBlocked(true);
      clearTimeout(timer);
      timer = setTimeout(() => setBlocked(false), KEYPAD.lockSeconds * 1000);
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, []);

  const press = (digit: string) => {
    if (!blocked) setCode((c) => (c.length < SHAFT_CODE_LENGTH ? c + digit : c));
  };
  const enter = () => {
    if (blocked || code.length < SHAFT_CODE_LENGTH) return;
    roomConnection.enterCode(code);
    setCode('');
  };
  useKeys((event) => {
    const digit = digitOf(event);
    if (digit) press(digit);
    else if (event.code === 'Backspace') setCode((c) => c.slice(0, -1));
    else if (event.code === 'Enter' || event.code === 'NumpadEnter') enter();
    else return;
    // Not also a click on the button that has the focus.
    event.preventDefault();
  });

  return (
    <WorkPanel id="keypad" title={t('game.keypad.title')} closeKeys={['KeyE']} onClose={onClose}>
      <div className="keypad__display" data-blocked={blocked} data-testid="keypad-display">
        {code.padEnd(SHAFT_CODE_LENGTH, '·')}
      </div>
      <div className="keypad__keys">
        {[...KEYS, 'clear', '0', 'enter'].map((key) => (
          <button
            key={key}
            type="button"
            className={/\d/.test(key) ? undefined : 'keypad__word'}
            disabled={blocked || (key === 'enter' && code.length < SHAFT_CODE_LENGTH)}
            onClick={() => {
              if (key === 'clear') setCode('');
              else if (key === 'enter') enter();
              else press(key);
            }}
          >
            {key === 'clear'
              ? t('game.keypad.clear')
              : key === 'enter'
                ? t('game.keypad.enter')
                : key}
          </button>
        ))}
      </div>
    </WorkPanel>
  );
}
