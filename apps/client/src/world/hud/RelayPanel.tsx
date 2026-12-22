import { RELAY_COLUMNS, RELAYS } from '@deadair/shared';
import { useState } from 'react';
import { Button } from '../../components/Button';
import { useT } from '../../i18n';
import { useGameStore } from '../game-store';
import { roomConnection } from '../net/room-store';
import { SymbolIcon } from '../SymbolIcon';
import { WorkPanel } from './WorkPanel';

/** The cable between the two chosen symbols of a row, hanging a little. */
function Cable({ from, to }: { from: number; to: number }) {
  const [a, b] = [Math.min(from, to), Math.max(from, to)].map((i) => 50 + i * 100) as [
    number,
    number,
  ];
  const sag = 22 + (b - a) * 0.09;
  return (
    <svg
      className="relays__cable"
      viewBox={`0 0 ${RELAY_COLUMNS * 100} 60`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path d={`M${a} 4C${a} ${sag} ${b} ${sag} ${b} 4`} />
    </svg>
  );
}

function Rows({ rows, locked }: { rows: number[][]; locked: boolean }) {
  const t = useT();
  /** Up to two symbols for each row. */
  const [picks, setPicks] = useState<number[][]>(() => rows.map(() => []));
  const complete = picks.every((p) => p.length === 2);

  // A third choice takes the place of the first one.
  const toggle = (row: number, symbol: number) =>
    setPicks((all) =>
      all.map((p, i) => {
        if (i !== row) return p;
        return p.includes(symbol) ? p.filter((s) => s !== symbol) : [...p, symbol].slice(-2);
      }),
    );

  return (
    <>
      <div className="relays__rows">
        {rows.map((row, r) => {
          const [a, b] = picks[r]!;
          return (
            <div
              key={r}
              className="relays__row"
              role="group"
              aria-label={t('game.relays.row', { row: r + 1 })}
            >
              {row.map((symbol, column) => (
                <button
                  key={symbol}
                  type="button"
                  className="relays__symbol"
                  aria-pressed={picks[r]!.includes(symbol)}
                  aria-label={t('game.relays.symbol', { number: column + 1 })}
                  disabled={locked}
                  onClick={() => toggle(r, symbol)}
                  data-testid={`relay-${r}-${symbol}`}
                >
                  <SymbolIcon id={symbol} />
                </button>
              ))}
              {a !== undefined && b !== undefined && (
                <Cable from={row.indexOf(a)} to={row.indexOf(b)} />
              )}
            </div>
          );
        })}
      </div>
      <p className={locked ? 'wp__alert' : 'wp__note'}>
        {locked
          ? t('game.notice.relays.locked')
          : t('game.relays.warning', { seconds: RELAYS.penaltySeconds })}
      </p>
      <Button
        variant="primary"
        size="lg"
        block
        disabled={!complete || locked}
        onClick={() => roomConnection.connectRelays(picks as [number, number][])}
        data-testid="relays-connect"
      >
        {t('game.relays.connect')}
      </Button>
    </>
  );
}

/** Task 3: one cable per row. The answer is on a wall somewhere else. */
export function RelayPanel({ onClose }: { onClose: () => void }) {
  const t = useT();
  const rows = useGameStore((s) => s.view.setup?.rows);
  const locked = useGameStore((s) => s.view.relaysLocked);
  if (!rows) return null;
  return (
    <WorkPanel id="relays" title={t('game.relays.title')} closeKeys={['KeyE']} onClose={onClose}>
      <p>
        <strong>{t('game.relays.intro')}</strong> {t('game.relays.how')}
      </p>
      {/* New rows after a mistake: the choices belong to the old ones. */}
      <Rows key={rows.flat().join()} rows={rows} locked={locked} />
    </WorkPanel>
  );
}
