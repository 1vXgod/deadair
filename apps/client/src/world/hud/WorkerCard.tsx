import { type WorkerAction } from '@deadair/shared';
import { useT, type MessageKey } from '../../i18n';
import { useGameStore } from '../game-store';
import { useTargetStore } from '../hand-stores';
import { roomConnection, useRoomStore } from '../net/room-store';
import { useBotMenu } from './bot-menu';
import { digitOf, useKeys } from './use-keys';

/**
 * The injured worker under the crosshair: who they are, how much life is left, and what the number
 * keys do. Ask or save, never both.
 */
export function WorkerCard() {
  const t = useT();
  const looking = useTargetStore((s) => s.target?.id === 'worker');
  const view = useGameStore((s) => s.view);
  const sessionId = useRoomStore((s) => s.sessionId);
  const ordering = useBotMenu((s) => s.open);
  const { setup, workerTopic, workerShaft, workerAsked, workerLife } = view;
  const hasMedkit = view.medkit === 'carried' && view.medkitHolder === sessionId;

  const actions: [WorkerAction, MessageKey, boolean][] = [];
  if (workerTopic) actions.push(['task', `game.worker.ask.${workerTopic}`, true]);
  if (workerShaft) actions.push(['shaft', 'game.worker.ask.shaft', true]);
  if (!workerAsked) {
    actions.push(['save', hasMedkit ? 'game.worker.save' : 'game.worker.noMedkit', hasMedkit]);
  }

  useKeys((event) => {
    const action = actions[Number(digitOf(event) ?? 0) - 1];
    if (action) roomConnection.askWorker(action[0]);
  }, looking && !ordering);

  if (!looking || !setup || ordering) return null;
  return (
    <div className="gh-worker" data-testid="worker-card" data-asked={workerAsked}>
      <div className="gh-worker__who">
        <strong>{setup.worker.name}</strong>
        <span>{t(`game.worker.${setup.worker.department}`)}</span>
      </div>
      <div
        className="gh-worker__life"
        role="meter"
        aria-label={t('game.worker.life')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(workerLife * 100)}
      >
        <span style={{ transform: `scaleX(${workerLife})` }} />
      </div>
      <ul>
        {actions.map(([action, label, able], i) => (
          <li key={action} data-able={able} data-testid={`worker-${action}`}>
            <kbd>{i + 1}</kbd> {t(label)}
          </li>
        ))}
      </ul>
      <p>{t(workerAsked ? 'game.worker.asked' : 'game.worker.choice')}</p>
    </div>
  );
}
