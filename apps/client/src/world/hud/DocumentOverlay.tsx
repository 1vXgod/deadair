import type { SwitchColor } from '@deadair/shared';
import { useEffect } from 'react';
import { useT } from '../../i18n';
import { ColorShape } from '../ColorShape';
import { useGameStore } from '../game-store';
import { ManualSheet } from './ManualSheet';

function StartSheet({ sequence }: { sequence: SwitchColor[] }) {
  const t = useT();
  return (
    <>
      <p>{t('game.doc.intro')}</p>
      <ol className="gh-doc__order">
        {sequence.map((color, i) => (
          <li key={i} data-color={color}>
            <ColorShape color={color} />
            {t(`game.color.${color}`)}
          </li>
        ))}
      </ol>
      <p className="gh-doc__warning">{t('game.doc.warning')}</p>
    </>
  );
}

/**
 * The start-up sheet or the manual, held up to the eyes. What it says comes from the server, for
 * the reader only.
 */
export function DocumentOverlay({ enabled }: { enabled: boolean }) {
  const t = useT();
  const document = useGameStore((s) => s.document);
  const close = () => useGameStore.setState({ document: null });

  useEffect(() => {
    if (!document) return;
    // Walking away or pressing E again puts it back.
    const onKey = (event: KeyboardEvent) => {
      if (['KeyE', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(event.code) && !event.repeat) close();
    };
    // Not for the very key press that opened it.
    const timer = setTimeout(() => window.addEventListener('keydown', onKey), 250);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
    };
  }, [document]);
  useEffect(() => {
    if (!enabled) close();
  }, [enabled]);

  if (!document || !enabled) return null;
  const manual = document.kind === 'manual';
  const title = t(manual ? 'game.doc.manual' : 'game.doc.title');
  return (
    <div
      className="gh-doc"
      role="dialog"
      aria-label={title}
      data-testid="document"
      data-kind={document.kind}
    >
      <div className={`gh-doc__sheet${manual ? ' gh-doc__sheet--manual' : ''}`}>
        <header>
          <strong>{t('game.doc.unit')}</strong>
          <span>{title}</span>
        </header>
        {manual ? (
          <ManualSheet manual={document.manual} />
        ) : (
          <StartSheet sequence={document.sequence} />
        )}
      </div>
      <div className="gh-doc__close">{t('game.doc.close')}</div>
    </div>
  );
}
