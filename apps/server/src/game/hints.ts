import {
  CLOCK_FLOOR,
  DOCUMENT_SPOTS,
  HINTS,
  roomAt,
  SYMBOL_WALL_SPOTS,
  type AnnouncePayload,
} from '@deadair/shared';
import type { TaskHost } from './host.js';

/** After three minutes without progress the intercom says where to look next. It costs time. */
export class Hints {
  private since = 0;
  private readonly given: string[] = [];

  constructor(
    private readonly host: TaskHost,
    private readonly computerOpen: () => boolean,
  ) {}

  start(now: number) {
    this.since = now;
    this.given.length = 0;
  }

  progress(now: number) {
    this.since = now;
  }

  tick(now: number) {
    if (now - this.since < HINTS.afterSeconds * 1000) return;
    const { view, events } = this.host;
    if (view.exit === 'open' || (!view.practice && view.timeLeft <= CLOCK_FLOOR)) return;
    this.since = now;
    // What hasn't been said yet first, then what was said longest ago.
    const hint = this.useful().sort(
      (a, b) => this.given.lastIndexOf(a.line) - this.given.lastIndexOf(b.line),
    )[0];
    if (!hint) return;
    this.given.push(hint.line);
    events.announce(hint.line, hint.room);
    this.host.changeClock(-HINTS.costSeconds, 'hint');
  }

  private useful(): AnnouncePayload[] {
    const { view, plan } = this.host;
    const { setup } = plan;
    const list: AnnouncePayload[] = [];
    const sheet = DOCUMENT_SPOTS[plan.documentSpot]!.room;
    if (view.generator !== 'running') {
      const room = roomAt(view.fusePosition, 0.5);
      if (view.fuse === 'world' && room) list.push({ line: 'hint.fuse', room });
      list.push({ line: setup.start === 'manual' ? 'hint.manual' : 'hint.sheet', room: sheet });
    } else if (view.pump !== 'running') {
      list.push({ line: this.computerOpen() ? 'hint.pumps' : 'hint.computer' });
    }
    if (!view.relays) {
      list.push({ line: 'hint.relays', room: SYMBOL_WALL_SPOTS[setup.wallSpot]!.room });
    }
    if (list.length === 0) list.push({ line: 'hint.exit' });
    return list;
  }
}
