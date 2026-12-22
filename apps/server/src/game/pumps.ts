import { PRESSURE, roomAt, roomPowered, type HoldId } from '@deadair/shared';
import type { TaskHost } from './host.js';

/** While the wheel turns, everybody nearby hears it this often. */
const TURN_SOUND_SECONDS = 0.9;

/**
 * Task 2: one turns the valve wheel, another reads the gauge one floor up, and then both hold
 * wheel and switch for five seconds. The needle is only sent to those who can see the gauge.
 */
export class Pumps {
  private readonly holds = new Map<string, HoldId>();
  private needle = 0;
  private held = 0;
  private restUntil = 0;
  private leverUntil = 0;
  private turned = 0;
  /** The last value each player at the gauge got. */
  private readonly shown = new Map<string, number>();

  constructor(private readonly host: TaskHost) {}

  start() {
    this.holds.clear();
    this.shown.clear();
    this.needle = this.host.plan.pressure.start;
    this.held = this.restUntil = this.leverUntil = this.turned = 0;
    this.show(false, false);
    this.host.view.solo = false;
  }

  /** For tests and logs. */
  get pressure(): number {
    return this.needle;
  }

  /** E went down on a control, or up again (null). */
  hold(playerId: string, target: HoldId | null) {
    const before = this.holds.get(playerId);
    if (before === (target ?? undefined)) return;
    this.holds.delete(playerId);
    const { view, events } = this.host;
    const player = this.host.players().find((p) => p.id === playerId);
    if (!target || view.phase !== 'playing' || !player?.connected) return;
    if (!this.host.canReach(player, target)) return;
    if (view.pump === 'running') return events.notice(playerId, 'pump.running');
    const turns = target === 'pump.left' || target === 'pump.right';
    if (!turns && view.pump === 'noPower') return events.notice(playerId, 'pump.noPower');
    this.holds.set(playerId, target);
    events.effect({ kind: 'control', at: target, by: playerId });
    this.turned = 0;
    if (turns) return;
    if (view.practice) events.notice(playerId, 'pump.standIn');
    else if (!(target === 'pump.valve' ? view.panelEngaged : view.valveEngaged)) {
      events.notice(playerId, 'pump.needPartner');
    }
  }

  /** The last one standing locks the wheel and has time to go upstairs. */
  pullLever(playerId: string, now: number) {
    const { view, events } = this.host;
    if (view.pump === 'running') return events.notice(playerId, 'pump.running');
    if (view.pump === 'noPower') return events.notice(playerId, 'pump.noPower');
    if (!view.solo) return events.notice(playerId, 'pump.leverLocked');
    this.leverUntil = now + PRESSURE.leverSeconds * 1000;
    events.effect({ kind: 'control', at: 'pump.lever', by: playerId });
    events.notice(playerId, 'pump.lever');
  }

  /** Is this player keeping something in their hands? */
  holding(playerId: string): HoldId | undefined {
    return this.holds.get(playerId);
  }

  release(playerId: string) {
    this.holds.delete(playerId);
    this.shown.delete(playerId);
  }

  tick(now: number, elapsed: number) {
    const { view, plan } = this.host;
    const players = this.host.players();
    const present = players.filter((p) => p.connected);
    view.solo = !view.practice && present.length === 1;
    for (const [id, target] of this.holds) {
      const player = present.find((p) => p.id === id);
      if (!player || !this.host.canReach(player, target)) this.holds.delete(id);
    }
    if (view.pump !== 'running') {
      const targets = [...this.holds];
      const right = targets.filter(([, t]) => t === 'pump.right').length;
      const left = targets.filter(([, t]) => t === 'pump.left').length;
      const way = Math.sign(right - left);
      if (way !== 0) this.turn(way * plan.pressure.right, elapsed, targets);
      this.press(now, elapsed);
    }
    for (const p of present) {
      if (roomAt(p.position, 0.3) !== 'switchroom') this.shown.delete(p.id);
      else {
        const value = Math.round(this.needle * 10) / 10;
        if (this.shown.get(p.id) === value) continue;
        this.shown.set(p.id, value);
        this.host.events.gauge(p.id, value);
      }
    }
  }

  private turn(way: number, elapsed: number, holds: [string, HoldId][]) {
    this.needle = Math.min(100, Math.max(0, this.needle + way * PRESSURE.perSecond * elapsed));
    this.turned += elapsed;
    if (this.turned < TURN_SOUND_SECONDS) return;
    this.turned = 0;
    const [by, at] = holds.find(([, t]) => t === 'pump.left' || t === 'pump.right')!;
    this.host.events.effect({ kind: 'control', at, by });
  }

  private press(now: number, elapsed: number) {
    const { view, events, plan } = this.host;
    const targets = [...this.holds.values()];
    let valve = targets.includes('pump.valve') || now < this.leverUntil;
    let panel = targets.includes('pump.panel');
    if (view.practice && (valve || panel)) valve = panel = true;
    const ready = view.pump === 'standby' && roomPowered(view, 'switchroom');
    if (!ready || now < this.restUntil) valve = panel = false;
    this.held = valve && panel ? this.held + elapsed : 0;
    this.show(valve, panel);
    if (this.held < PRESSURE.holdSeconds) return;

    this.holds.clear();
    this.held = this.leverUntil = 0;
    this.restUntil = now + PRESSURE.restSeconds * 1000;
    this.show(false, false);
    const { low, high } = plan.pressure;
    // As exact as the needle is shown.
    const value = Math.round(this.needle * 10) / 10;
    if (value > high) {
      this.host.flood(PRESSURE.burstSurge);
      events.effect({ kind: 'burst' });
      events.announce('pumps.burst');
    } else if (value < low) {
      events.announce('pumps.stalled');
    } else {
      view.pump = 'running';
      this.host.progress();
      events.announce('pumps.restored');
    }
  }

  private show(valve: boolean, panel: boolean) {
    const { view } = this.host;
    view.valveEngaged = valve;
    view.panelEngaged = panel;
    view.pumpProgress = Math.min(1, this.held / PRESSURE.holdSeconds);
  }
}
