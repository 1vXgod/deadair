import type { ReactNode } from 'react';
import { useT } from '../../i18n';
import { useKeys } from './use-keys';

/** The frame around something a player works on with the mouse. The round goes on behind it. */
export function WorkPanel({
  id,
  title,
  closeKeys,
  onClose,
  children,
}: {
  id: string;
  title: string;
  /** Besides Esc. */
  closeKeys: readonly string[];
  onClose: () => void;
  children: ReactNode;
}) {
  const t = useT();
  useKeys((event) => {
    if (event.code !== 'Escape' && !closeKeys.includes(event.code)) return;
    event.preventDefault();
    onClose();
  });
  return (
    <div className="wp" data-testid={`panel-${id}`}>
      <div className={`wp__box wp__box--${id}`} role="dialog" aria-modal="true" aria-label={title}>
        <header className="wp__head">
          <h2>{title}</h2>
          <button type="button" className="wp__close" onClick={onClose} data-testid="panel-close">
            {t('game.panel.close')}
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}
