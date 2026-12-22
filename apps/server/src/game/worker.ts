import {
  dropPlace,
  MEDKIT_SPOTS,
  roomAt,
  ROOM_PLACES,
  walkingDistance,
  WORKER,
  WORKER_SPOTS,
  WORKER_TOPICS,
  type SpeechLine,
  type WorkerAction,
  type WorkerTopic,
} from '@deadair/shared';
import type { TaskHost } from './host.js';
import { between, type Random } from './random.js';
import type { RoundPlayer } from './round.js';

const metres = (a: RoundPlayer['position'], b: RoundPlayer['position']) =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** The medkit is in the worker's sector, as far away as possible. */
export function medkitSpotFor(workerSpot: number): number {
  const worker = WORKER_SPOTS[workerSpot]!;
  const sector = ROOM_PLACES[worker.room].sector;
  return MEDKIT_SPOTS.map((spot, i) => ({
    i,
    far: ROOM_PLACES[spot.room].sector === sector ? (walkingDistance(worker, spot) ?? 0) : -1,
  })).reduce((a, b) => (b.far > a.far ? b : a)).i;
}

/**
 * One injured worker. Life runs out from the moment somebody finds them. Ask or save, never both;
 * every question costs life, and what they say is always true. Nothing in a round needs them.
 */
export class InjuredWorker {
  private life = 0;
  private nextCallIn = 0;
  private readonly asked = new Set<'task' | 'shaft'>();
  private random: Random = Math.random;

  constructor(
    private readonly host: TaskHost,
    /** Which tasks are still worth asking about. */
    private readonly open: (topic: WorkerTopic) => boolean,
  ) {}

  start() {
    const { view, plan } = this.host;
    this.random = plan.random;
    this.life = WORKER.lifeSeconds;
    this.asked.clear();
    this.scheduleCall();
    view.worker = 'waiting';
    view.workerLife = 1;
    view.workerAsked = false;
    view.medkit = 'world';
    view.medkitHolder = '';
    this.returnMedkit();
    this.refresh();
  }

  private get spot() {
    return WORKER_SPOTS[this.host.plan.setup.worker.spot]!;
  }

  act(player: RoundPlayer, action: WorkerAction) {
    const { view, events, plan } = this.host;
    if (view.worker !== 'waiting' && view.worker !== 'found') return;
    if (!this.host.canReach(player, 'worker')) return;
    if (view.worker === 'waiting') this.find();
    if (action === 'save') {
      if (this.asked.size > 0) return events.notice(player.id, 'worker.tooLate');
      if (view.medkit !== 'carried' || view.medkitHolder !== player.id) {
        return events.notice(player.id, 'worker.noMedkit');
      }
      view.medkit = 'used';
      view.medkitHolder = '';
      view.worker = 'saved';
      this.say('thanks');
      this.host.progress();
      events.announce('worker.saved');
      this.host.changeClock(WORKER.savedSeconds, 'saved');
      return;
    }
    if (action === 'task' ? view.workerTopic === null : !view.workerShaft) return;
    const topic = view.workerTopic;
    this.asked.add(action);
    view.workerAsked = true;
    this.life -= WORKER.questionSeconds;
    const cut = this.life <= 0;
    const { low, high } = plan.pressure;
    const { fuel } = plan.settings;
    if (action === 'shaft') {
      this.answer('shaft', cut, { code: plan.shaftCode, start: plan.shaftCode.slice(0, 2) });
    } else if (topic === 'pressure') {
      this.answer('pressure', cut, { value: Math.round((low + high) / 2), low });
    } else if (topic === 'fuel') {
      const other = fuel === 1 ? 2 : fuel === 6 ? 5 : fuel + (this.random() < 0.5 ? 1 : -1);
      this.answer('fuel', cut, {
        value: fuel,
        a: Math.min(fuel, other),
        b: Math.max(fuel, other),
      });
    } else {
      this.answer('password', cut, { value: plan.password, start: plan.password.slice(0, 4) });
    }
    this.host.progress();
    this.refresh();
    if (cut) this.die();
  }

  tick(elapsed: number) {
    const { view, events } = this.host;
    if (view.worker !== 'waiting' && view.worker !== 'found') return;
    if (view.worker === 'waiting') {
      const near = this.host
        .players()
        .some(
          (p) =>
            p.connected &&
            metres(p.position, this.spot) < WORKER.findMetres &&
            roomAt(p.position, 0.3) === this.spot.room,
        );
      if (near) this.find();
    } else {
      this.life -= elapsed;
      if (this.life <= 0) {
        this.say('last');
        return this.die();
      }
    }
    this.refresh();
    this.nextCallIn -= elapsed;
    if (this.nextCallIn > 0) return;
    this.scheduleCall();
    events.effect({ kind: 'worker', what: 'call' });
  }

  takeMedkit(player: RoundPlayer) {
    const { view, events } = this.host;
    if (view.medkit !== 'world') {
      if (view.medkitHolder !== player.id) events.notice(player.id, 'medkit.taken');
      return;
    }
    if (view.fuse === 'carried' && view.fuseHolder === player.id) {
      return events.notice(player.id, 'hands.full');
    }
    view.medkit = 'carried';
    view.medkitHolder = player.id;
    events.notice(player.id, 'medkit.pickedUp');
    events.effect({ kind: 'control', at: 'medkit', by: player.id });
  }

  /** On the floor, for somebody else. */
  dropMedkit(player: RoundPlayer): boolean {
    const { view, events } = this.host;
    if (view.medkit !== 'carried' || view.medkitHolder !== player.id) return false;
    view.medkit = 'world';
    view.medkitHolder = '';
    view.medkitPosition = dropPlace(player.position, player.facing ?? 0);
    events.effect({ kind: 'control', at: 'medkit', by: player.id });
    return true;
  }

  /** Whoever had the medkit is gone: it is back in its box. */
  release(playerId: string) {
    const { view } = this.host;
    if (view.medkit !== 'carried' || view.medkitHolder !== playerId) return;
    view.medkit = 'world';
    view.medkitHolder = '';
    this.returnMedkit();
  }

  private returnMedkit() {
    const { x, y, z } = MEDKIT_SPOTS[medkitSpotFor(this.host.plan.setup.worker.spot)]!;
    this.host.view.medkitPosition = { x, y, z };
  }

  private find() {
    this.host.view.worker = 'found';
    this.say('hello');
    this.host.events.effect({ kind: 'worker', what: 'groan' });
  }

  private die() {
    const { view, events } = this.host;
    view.worker = 'dead';
    this.life = 0;
    this.refresh();
    events.effect({ kind: 'worker', what: 'dies' });
    events.announce('worker.dead');
    this.host.changeClock(WORKER.deadSeconds, 'dead');
  }

  private answer(line: WorkerTopic | 'shaft', cut: boolean, vars: Record<string, string | number>) {
    this.say(cut ? `${line}.cut` : line, vars, cut);
  }

  /** Only to those close by, and only what they get to hear. */
  private say(line: SpeechLine, vars: Record<string, string | number> = {}, cut = false) {
    const heard = Object.fromEntries(
      Object.entries(vars).filter(([name]) => cut !== ['value', 'code'].includes(name)),
    );
    for (const p of this.host.players()) {
      if (!p.connected || metres(p.position, this.spot) > WORKER.hearMetres) continue;
      this.host.events.speech(p.id, { line, vars: heard });
    }
  }

  private refresh() {
    const { view, plan } = this.host;
    view.workerLife = Math.max(0, Math.round((this.life / WORKER.lifeSeconds) * 50) / 50);
    // First what their own department knows.
    const topics = plan.setup.worker.department === 'pumps' ? WORKER_TOPICS : ELECTRICIAN;
    view.workerTopic = this.asked.has('task') ? null : (topics.find(this.open) ?? null);
    view.workerShaft = !this.asked.has('shaft') && view.doors.hatch !== 'open';
  }

  private scheduleCall() {
    const [low, high] = WORKER.callEvery;
    this.nextCallIn = between(this.random, low, high);
  }
}

const ELECTRICIAN: readonly WorkerTopic[] = ['fuel', 'password', 'pressure'];
