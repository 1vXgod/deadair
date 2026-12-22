import { PASSWORD_LENGTH, type ScreenPayload } from '@deadair/shared';
import { useState } from 'react';
import { useLanguage, useT } from '../../i18n';
import { useGameStore } from '../game-store';
import { roomConnection } from '../net/room-store';
import { formatClock } from './clock';
import { digitOf, useKeys } from './use-keys';

type Login = Extract<ScreenPayload, { mode: 'login' }>;
type Desktop = Extract<ScreenPayload, { mode: 'desktop' }>;
type File = Extract<ScreenPayload, { mode: 'file' }>;

function LoginScreen({ screen }: { screen: Login }) {
  const t = useT();
  const { mine, locked } = screen;
  /** Ahead of the server while typing. The others see what the server has. */
  const [typed, setTyped] = useState(screen.typed);
  const shown = mine ? typed : screen.typed;

  const type = (text: string) => {
    if (!mine || locked > 0 || text === typed || text.length > PASSWORD_LENGTH) return;
    setTyped(text);
    roomConnection.useComputer({ action: 'type', text });
  };
  const enter = () => {
    if (!mine || locked > 0 || typed.length < PASSWORD_LENGTH) return;
    roomConnection.useComputer({ action: 'enter' });
    setTyped('');
  };
  useKeys((event) => {
    const digit = digitOf(event);
    if (digit) type(typed + digit);
    else if (event.code === 'Backspace') type(typed.slice(0, -1));
    else if (event.code === 'Enter' || event.code === 'NumpadEnter') enter();
    else return;
    event.preventDefault();
  });

  return (
    <div className="pc__login">
      <dl>
        <dt>{t('game.pc.user')}</dt>
        <dd data-testid="pc-user">{screen.user}</dd>
        <dt>{t('game.pc.password')}</dt>
        <dd className="pc__password" data-testid="pc-password" data-value={shown}>
          {Array.from({ length: PASSWORD_LENGTH }, (_, i) => (
            <span key={i} data-next={mine && locked === 0 && i === shown.length}>
              {shown[i] ?? ''}
            </span>
          ))}
        </dd>
        <dt>{t('game.pc.hint')}</dt>
        <dd data-testid="pc-hint" data-hint={screen.hint.kind}>
          {t(`game.pc.hint.${screen.hint.kind}`, { colleague: screen.hint.colleague })}
        </dd>
      </dl>
      <p className="pc__error" role="status">
        {locked > 0
          ? t('game.pc.locked', { seconds: locked })
          : screen.wrong
            ? t('game.pc.wrong')
            : ''}
      </p>
      {mine && (
        <button
          type="button"
          className="pc__button"
          disabled={locked > 0 || typed.length < PASSWORD_LENGTH}
          onClick={enter}
          data-testid="pc-enter"
        >
          {t('game.pc.enter')}
        </button>
      )}
    </div>
  );
}

function DesktopScreen({ screen }: { screen: Desktop }) {
  const t = useT();
  const language = useLanguage();
  const { bin, mine } = screen;
  return (
    <div className="pc__desktop">
      <div className="pc__tabs">
        {[false, true].map((deleted) => (
          <button
            key={String(deleted)}
            type="button"
            aria-pressed={bin === deleted}
            disabled={!mine}
            onClick={() => roomConnection.useComputer({ action: 'bin', open: deleted })}
            data-testid={deleted ? 'pc-bin' : 'pc-files'}
          >
            {t(deleted ? 'game.pc.bin' : 'game.pc.files')}
          </button>
        ))}
      </div>
      <ul>
        {screen.files
          .filter((file) => file.deleted === bin)
          .map((file) => (
            <li key={file.id}>
              <button
                type="button"
                disabled={!mine}
                onClick={() => roomConnection.useComputer({ action: 'open', file: file.id })}
                data-testid={`pc-file-${file.id}`}
              >
                {file.title[language]}
              </button>
            </li>
          ))}
      </ul>
    </div>
  );
}

function FileScreen({ screen }: { screen: File }) {
  const t = useT();
  const language = useLanguage();
  return (
    <div className="pc__file" data-testid="pc-file">
      <h3>{screen.title[language]}</h3>
      <p>{screen.body[language]}</p>
      <button
        type="button"
        className="pc__button"
        disabled={!screen.mine}
        onClick={() => roomConnection.useComputer({ action: 'close' })}
        data-testid="pc-back"
      >
        {t('common.back')}
      </button>
    </div>
  );
}

/** The time of the round: on a small window the computer covers the one of the HUD. */
function Clock() {
  const timeLeft = useGameStore((s) => s.view.timeLeft);
  return (
    <span className="pc__clock" data-testid="pc-clock">
      {formatClock(timeLeft)}
    </span>
  );
}

/**
 * The computer in the shift office, as large as the page. The server decides what is on it: files
 * arrive only once they are opened. The round goes on, and so does the radio.
 */
export function ComputerScreen({ onClose }: { onClose: () => void }) {
  const t = useT();
  const screen = useGameStore((s) => s.screen);
  useKeys((event) => {
    if (event.code !== 'Escape') return;
    event.preventDefault();
    onClose();
  }, screen !== null);
  if (!screen) return null;
  return (
    <div className="wp" data-testid="computer" data-screen={screen.mode} data-mine={screen.mine}>
      <div className="pc" role="dialog" aria-modal="true" aria-label={t('sign.room.office')}>
        <header className="pc__bar">
          <span>{t('sign.room.office')}</span>
          <Clock />
          <button type="button" onClick={onClose} data-testid="pc-leave">
            <kbd>Esc</kbd> {t('game.pc.leave')}
          </button>
        </header>
        {!screen.mine && <p className="pc__watching">{t('game.pc.watching')}</p>}
        {/* Whoever gets the keyboard goes on with what has been typed. */}
        {screen.mode === 'login' && <LoginScreen key={String(screen.mine)} screen={screen} />}
        {screen.mode === 'desktop' && <DesktopScreen screen={screen} />}
        {screen.mode === 'file' && <FileScreen screen={screen} />}
      </div>
    </div>
  );
}
