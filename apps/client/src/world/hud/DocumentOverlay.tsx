import { useEffect } from 'react';
import { useT } from '../../i18n';
import { useGameStore } from '../game-store';
import { SwitchShape } from '../SwitchShape';

/** The start-up sheet, held up to the eyes. The colours come from the server, for the reader only. */
export function DocumentOverlay({ enabled }: { enabled: boolean }) {
  const t = useT();
  const sequence = useGameStore((s) => s.document);
  const close = () => useGameStore.setState({ document: null });

  useEffect(() => {
    if (!sequence) return;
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
  }, [sequence]);
  useEffect(() => {
    if (!enabled) close();
  }, [enabled]);

  if (!sequence || !enabled) return null;
  return (
    <div className="gh-doc" role="dialog" aria-label={t('game.doc.title')} data-testid="document">
      <div className="gh-doc__sheet">
        <header>
          <strong>{t('game.doc.unit')}</strong>
          <span>{t('game.doc.title')}</span>
        </header>
        <p>{t('game.doc.intro')}</p>
        <ol>
          {sequence.map((color, i) => (
            <li key={i} data-color={color}>
              <SwitchShape color={color} />
              {t(`game.color.${color}`)}
            </li>
          ))}
        </ol>
        <p className="gh-doc__warning">{t('game.doc.warning')}</p>
      </div>
      <div className="gh-doc__close">{t('game.doc.close')}</div>
    </div>
  );
}
