import { BOT_ORDERS, isBot, type BotOrder } from '@deadair/shared';
import { useEffect } from 'react';
import { useT } from '../../i18n';
import { useGameStore } from '../game-store';
import { roomConnection, useRoomStore } from '../net/room-store';
import { useBotMenu } from './bot-menu';
import { digitOf, useKeys } from './use-keys';

const ORDERS = BOT_ORDERS.filter(
  (order): order is Exclude<BotOrder, 'add' | 'remove'> => order !== 'add' && order !== 'remove',
);

/** Development only: B opens the orders for the test players, the number keys give them. */
export function BotOrders({ active }: { active: boolean }) {
  const t = useT();
  const open = useBotMenu((s) => s.open);
  const any = useRoomStore((s) => s.players.some((p) => isBot(p.userId)));
  const host = useRoomStore((s) => s.players.some((p) => p.sessionId === s.sessionId && p.isHost));
  const allowed = useGameStore((s) => s.view.botsAllowed);
  const usable = active && any && host && allowed;

  useKeys((event) => {
    if (event.code === 'KeyB') return useBotMenu.setState({ open: !open });
    const order = open ? ORDERS[Number(digitOf(event) ?? 0) - 1] : undefined;
    if (!order) return;
    roomConnection.orderBots(order);
    useBotMenu.setState({ open: false });
  }, usable);
  useEffect(() => {
    if (!usable) useBotMenu.setState({ open: false });
  }, [usable]);

  if (!usable) return null;
  if (!open) {
    return (
      <div className="gh-bots gh-bots--shut">
        <kbd>B</kbd> {t('game.bots.orders')}
      </div>
    );
  }
  return (
    <div className="gh-bots" data-testid="bot-orders">
      <strong>{t('game.bots.orders')}</strong>
      <ol>
        {ORDERS.map((order, i) => (
          <li key={order}>
            <kbd>{i + 1}</kbd> {t(`game.bots.${order}`)}
          </li>
        ))}
      </ol>
    </div>
  );
}
