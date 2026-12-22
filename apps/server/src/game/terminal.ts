import {
  COMPUTER,
  EYE_OFFSET,
  INTERACT_POINTS,
  PASSWORD_LENGTH,
  roomPowered,
  type ComputerAction,
} from '@deadair/shared';
import type { TaskHost } from './host.js';
import type { RoundPlayer } from './round.js';

/**
 * The computer in the shift office. The first one to sit down has the keyboard, others in front of
 * it see the same screen. What is in a file leaves the server only when somebody opens it.
 */
export class Terminal {
  /** In front of it, the one with the keyboard first. */
  private users: string[] = [];
  private typed = '';
  private wrong = false;
  private tries = 0;
  private lockedUntil = 0;
  private unlocked = false;
  private bin = false;
  private file: number | null = null;
  private readonly read = new Set<number>();
  private lastLocked = 0;
  private now = 0;

  constructor(private readonly host: TaskHost) {}

  start() {
    this.clear();
    this.typed = '';
    this.wrong = this.unlocked = this.bin = false;
    this.tries = this.lockedUntil = this.lastLocked = 0;
    this.file = null;
    this.read.clear();
    this.host.view.computer = 'off';
  }

  /** Somebody knows the password, so nobody needs to look for it any more. */
  get isOpen(): boolean {
    return this.unlocked;
  }

  private get powered(): boolean {
    return roomPowered(this.host.view, 'office');
  }

  use(player: RoundPlayer) {
    if (!this.powered) return this.host.events.notice(player.id, 'computer.noPower');
    if (!this.users.includes(player.id)) this.users.push(player.id);
    this.show();
  }

  leave(playerId: string) {
    const before = this.users.length;
    this.users = this.users.filter((id) => id !== playerId);
    if (this.users.length === before) return;
    this.host.events.screen(playerId, null);
    // The keyboard goes to whoever is next.
    this.show();
  }

  /** The round is over: everybody looks up. */
  clear() {
    for (const id of this.users) this.host.events.screen(id, null);
    this.users = [];
  }

  act(playerId: string, action: ComputerAction, now: number) {
    if (action.action === 'leave') return this.leave(playerId);
    if (this.users[0] !== playerId || !this.powered) return;
    this.now = now;
    const { events } = this.host;
    if (!this.unlocked) {
      if (now < this.lockedUntil) return;
      if (action.action === 'type') {
        if (action.text === this.typed) return;
        this.typed = action.text;
        this.wrong = false;
        events.effect({ kind: 'computer', what: 'key' });
      } else if (action.action === 'enter' && this.typed.length === PASSWORD_LENGTH) {
        this.enter(now);
      } else return;
    } else if (action.action === 'bin') {
      this.bin = action.open;
      this.file = null;
    } else if (action.action === 'open') {
      const file = this.host.plan.files[action.file];
      if (!file || file.deleted !== this.bin) return;
      this.file = action.file;
      if (!this.read.has(action.file)) this.host.progress();
      this.read.add(action.file);
      events.effect({ kind: 'computer', what: 'key' });
    } else if (action.action === 'close') this.file = null;
    else return;
    this.show();
  }

  tick(now: number) {
    this.now = now;
    const { view, events } = this.host;
    view.computer = !this.powered ? 'off' : this.unlocked ? 'open' : 'login';
    if (!this.powered && this.users.length > 0) {
      for (const id of this.users) events.notice(id, 'computer.cut');
      return this.clear();
    }
    const at = INTERACT_POINTS.computer;
    for (const { id, position: p, connected } of this.host.players()) {
      if (!this.users.includes(id)) continue;
      const metres = Math.hypot(p.x - at.x, p.y + EYE_OFFSET - at.y, p.z - at.z);
      if (!connected || metres > COMPUTER.range) this.leave(id);
    }
    if (this.locked !== this.lastLocked) {
      this.lastLocked = this.locked;
      this.show();
    }
  }

  private get locked(): number {
    return Math.max(0, Math.ceil((this.lockedUntil - this.now) / 1000));
  }

  private enter(now: number) {
    const { events, plan } = this.host;
    if (this.typed === plan.password) {
      this.unlocked = true;
      this.tries = 0;
      this.host.view.computer = 'open';
      this.host.progress();
      events.effect({ kind: 'computer', what: 'open' });
      return;
    }
    this.wrong = true;
    this.typed = '';
    this.tries += 1;
    if (this.tries >= COMPUTER.tries) {
      this.tries = 0;
      this.lockedUntil = now + COMPUTER.lockSeconds * 1000;
      this.lastLocked = this.locked;
    }
    events.effect({ kind: 'computer', what: 'wrong' });
  }

  private show() {
    for (const [i, id] of this.users.entries()) {
      this.host.events.screen(id, { ...this.picture(), mine: i === 0 });
    }
  }

  private picture() {
    const { files, shift } = this.host.plan;
    if (!this.unlocked) {
      return {
        mode: 'login',
        user: shift.user,
        hint: { kind: shift.hint, colleague: shift.staff[shift.colleague]!.name },
        typed: this.typed,
        wrong: this.wrong,
        locked: this.locked,
      } as const;
    }
    const file = this.file === null ? undefined : files[this.file];
    if (file) return { mode: 'file', title: file.title, body: file.body, bin: this.bin } as const;
    return {
      mode: 'desktop',
      bin: this.bin,
      files: files.map(({ title, deleted }, id) => ({ id, title, deleted })),
    } as const;
  }
}
