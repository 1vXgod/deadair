/** The three tasks, the computer, the injured worker, hints and practice, without a network. */
import {
  CLOCK_FLOOR,
  COMPUTER,
  GENERATOR_START_MS,
  GENERATOR_TRIP_MS,
  HINTS,
  INTERACT_POINTS,
  KEYPAD,
  PLAYER_CENTER_Y,
  PRESSURE,
  RELAYS,
  ROUND_SECONDS_DEFAULT,
  roomPowered,
  WORKER,
  WORKER_SPOTS,
  type WorldEffect,
} from '@deadair/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import type { RoundPlan } from '../src/game/plan.js';
import { medkitSpotFor } from '../src/game/worker.js';
import { Sim } from './sim.js';

let sim: Sim;
const begin = (want?: (plan: RoundPlan) => boolean, names = ['a', 'b', 'c']) => {
  sim = new Sim(names, want ? { want } : {});
  sim.round.start(sim.now);
  return sim;
};
beforeEach(() => void begin());

const clocks = () =>
  sim.effects.filter((e): e is Extract<WorldEffect, { kind: 'clock' }> => e.kind === 'clock');
/** Everything the server has sent to anybody so far, as text. */
const sent = () =>
  JSON.stringify([sim.view, sim.documents, sim.panels, sim.screens, sim.gauge, sim.speech]);

describe('starting a round', () => {
  it('needs three players, but practice can be done alone', () => {
    const small = new Sim(['a', 'b'], { minPlayers: 3 });
    expect(small.round.start(small.now)).toBe('tooFew');
    expect(small.view.phase).toBe('lobby');
    expect(small.round.start(small.now, { practice: true })).toBeNull();
    const team = new Sim(['a', 'b', 'c'], { minPlayers: 3 });
    team.player('c').connected = false;
    expect(team.round.start(team.now)).toBe('tooFew');
    team.player('c').connected = true;
    expect(team.round.start(team.now)).toBeNull();
    expect(team.view.timeLeft).toBe(ROUND_SECONDS_DEFAULT);
  });

  it('plays the same round again for the same seed', () => {
    const [one, two] = [7, 7].map((seed) => {
      const s = new Sim(['a'], { seed, want: () => true });
      s.round.start(s.now);
      s.advance(100_000);
      return [s.plan.seed, s.view.setup, s.view.stations, s.lines, s.effects];
    });
    expect(one).toEqual(two);
  });
});

describe('task 1: the manual and the machine', () => {
  beforeEach(() => void begin((p) => p.setup.start === 'manual'));

  it('starts with the settings of the manual', () => {
    sim.use('b', 'document');
    expect(sim.documents[0]![1]).toEqual({ kind: 'manual', manual: sim.plan.manual });
    sim.restorePower();
    expect(sim.view).toMatchObject({ generator: 'running', pump: 'standby' });
  });

  it('answers one wrong setting with a bang, more water and ten seconds of waiting', () => {
    const { fuel, cooling, button } = sim.plan.settings;
    sim.use('a', 'fuse');
    sim.use('a', `start.${button}`);
    expect(sim.noticesOf('a')).toContain('generator.needsFuse');
    sim.use('a', 'generator.fuse');
    while (sim.view.fuel !== fuel) sim.use('a', 'generator.fuel');
    if (sim.view.cooling === cooling) sim.use('a', 'generator.cooling');
    const before = sim.view.water;
    sim.use('a', `start.${button}`);
    expect(sim.view.generator).toBe('tripped');
    expect(sim.view.water).toBeCloseTo(before + 0.05, 2);
    expect(sim.effects.some((e) => e.kind === 'bang')).toBe(true);
    sim.use('a', `start.${button}`);
    expect(sim.noticesOf('a')).toContain('generator.locked');
    sim.advance(GENERATOR_TRIP_MS + 100);
    sim.use('a', 'generator.cooling');
    sim.use('a', `start.${button}`);
    sim.advance(GENERATOR_START_MS + 100);
    expect(sim.view.generator).toBe('running');
  });

  it('has no switches of the start-up sheet, and the other way round', () => {
    sim.use('a', 'fuse');
    sim.use('a', 'generator.fuse');
    sim.use('a', 'generator.red');
    expect(sim.view.generatorProgress).toBe(0);
    begin();
    sim.use('a', 'fuse');
    sim.use('a', 'generator.fuse');
    sim.use('a', 'generator.fuel');
    sim.use('a', 'start.red');
    expect(sim.view).toMatchObject({ fuel: 1, generator: 'ready' });
  });

  it('keeps the rules and the answer to itself until somebody reads the manual', () => {
    sim.advance(2000);
    expect(sent()).not.toMatch(/"manual":|settings|sequence/);
  });
});

describe('task 2: the pressure', () => {
  it('needs power first', () => {
    sim.hold('a', 'pump.valve');
    expect(sim.noticesOf('a')).toEqual(['pump.noPower']);
    sim.advance(200);
    expect(sim.view.valveEngaged).toBe(false);
  });

  it('starts when two hold wheel and switch for five seconds at the right pressure', () => {
    sim.restorePower();
    sim.turnTo('a', sim.plan.pressure.low + 3);
    sim.hold('a', 'pump.valve');
    expect(sim.noticesOf('a')).toContain('pump.needPartner');
    sim.advance(8000);
    expect(sim.view).toMatchObject({ valveEngaged: true, panelEngaged: false, pump: 'standby' });
    sim.hold('b', 'pump.panel');
    sim.advance(3000);
    expect(sim.view.pumpProgress).toBeCloseTo(0.6, 1);
    expect(sim.view.pump).toBe('standby');
    sim.advance(2200);
    expect(sim.view).toMatchObject({ pump: 'running', valveEngaged: false, pumpProgress: 0 });
    expect(sim.lines).toContain('pumps.restored');
  });

  it('counts from the start again when one lets go, walks off or drops out', () => {
    sim.restorePower();
    sim.turnTo('a', sim.plan.pressure.low + 3);
    for (const stop of [
      () => sim.round.hold('b', null),
      () => (sim.player('b').position = { x: 0, y: PLAYER_CENTER_Y, z: 0 }),
      () => sim.round.release('b'),
    ]) {
      sim.hold('a', 'pump.valve');
      sim.hold('b', 'pump.panel');
      sim.advance(4000);
      stop();
      sim.advance(200);
      expect(sim.view).toMatchObject({ panelEngaged: false, pumpProgress: 0, pump: 'standby' });
      sim.advance(3000);
      expect(sim.view.pump).toBe('standby');
    }
  });

  it('is never done by one player with both hands', () => {
    sim.restorePower();
    sim.turnTo('a', sim.plan.pressure.low + 3);
    sim.hold('a', 'pump.valve');
    sim.hold('a', 'pump.panel');
    sim.advance(7000);
    expect(sim.view).toMatchObject({ valveEngaged: false, panelEngaged: true, pump: 'standby' });
  });

  it('bursts a pipe when it is too high and stalls when it is too low', () => {
    sim.restorePower();
    const { low, high } = sim.plan.pressure;
    sim.turnTo('a', Math.min(98, high + 6));
    let before = sim.view.water;
    sim.press('a', 'b');
    expect(sim.lines.at(-1)).toBe('pumps.burst');
    expect(sim.view.water - before).toBeGreaterThan(PRESSURE.burstSurge);
    expect(sim.effects.some((e) => e.kind === 'burst')).toBe(true);
    // Both have to let go and start again.
    sim.advance(8000);
    expect(sim.view).toMatchObject({ valveEngaged: false, panelEngaged: false, pump: 'standby' });
    sim.turnTo('a', low - 6);
    before = sim.view.water;
    sim.press('a', 'b');
    expect(sim.lines.at(-1)).toBe('pumps.stalled');
    expect(sim.view.water - before).toBeLessThan(PRESSURE.burstSurge);
    sim.advance(PRESSURE.restSeconds * 1000);
    sim.restorePumps();
    expect(sim.view.pump).toBe('running');
  });

  it('shows the needle only to players at the gauge, and it stays where it is', () => {
    sim.stand('b', 'pump.panel');
    sim.advance(100);
    const { start } = sim.plan.pressure;
    expect(sim.gauge).toEqual([['b', start]]);
    sim.turnTo('a', start > 50 ? start - 10 : start + 10);
    expect(new Set(sim.gauge.map(([id]) => id))).toEqual(new Set(['b']));
    const last = sim.gauge.at(-1)![1];
    sim.advance(20_000);
    expect(sim.gauge.at(-1)![1]).toBe(last);
    expect(sim.round.pumps.pressure).toBeCloseTo(last, 0);
    // Whoever comes up later sees it too.
    sim.stand('c', 'pump.panel');
    sim.advance(100);
    expect(sim.gauge.at(-1)).toEqual(['c', last]);
    expect(JSON.stringify(sim.view)).not.toContain('pressure"');
  });

  it('turns both ways, and which way is up changes from round to round', () => {
    const ways = new Set<number>();
    for (let i = 0; i < 12; i++) {
      sim = new Sim(['a'], { seed: i });
      sim.round.start(sim.now);
      const before = sim.round.pumps.pressure;
      sim.hold('a', 'pump.right');
      sim.advance(300);
      const by = sim.round.pumps.pressure - before;
      expect(Math.abs(by)).toBeCloseTo(3, 1);
      ways.add(Math.sign(by));
      sim.hold('a', 'pump.left');
      sim.advance(300);
      expect(sim.round.pumps.pressure).toBeCloseTo(before, 1);
    }
    expect(ways.size).toBe(2);
  });

  it('gives the last player a lever that holds the wheel for 35 seconds', () => {
    sim.restorePower();
    sim.use('a', 'pump.lever');
    expect(sim.noticesOf('a')).toContain('pump.leverLocked');
    for (const id of ['b', 'c']) {
      sim.round.release(id);
      sim.player(id).connected = false;
    }
    sim.advance(100);
    expect(sim.view.solo).toBe(true);
    sim.turnTo('a', sim.plan.pressure.low + 3);
    // Too slow on the stairs.
    sim.use('a', 'pump.lever');
    sim.advance(100);
    expect(sim.view.valveEngaged).toBe(true);
    sim.advance((PRESSURE.leverSeconds - 3) * 1000);
    sim.hold('a', 'pump.panel');
    sim.advance(7000);
    expect(sim.view).toMatchObject({ pump: 'standby', valveEngaged: false });
    // In time.
    sim.use('a', 'pump.lever');
    sim.advance(25_000);
    sim.hold('a', 'pump.panel');
    sim.advance(PRESSURE.holdSeconds * 1000 + 200);
    expect(sim.view.pump).toBe('running');
  });
});

describe('task 3: the relays', () => {
  it('takes three right cables, from the start on', () => {
    sim.use('b', 'relays');
    expect(sim.panels).toEqual([['b', 'relays']]);
    sim.resetRelays('b');
    expect(sim.view.relays).toBe(true);
    expect(sim.panels.at(-1)![1]).toBeNull();
    sim.use('b', 'relays');
    expect(sim.panels.filter(([, panel]) => panel === 'relays')).toHaveLength(1);
  });

  it('is only done at the board', () => {
    sim.player('b').position = { x: 0, y: PLAYER_CENTER_Y, z: 0 };
    sim.round.connectRelays('b', sim.answer(), sim.now);
    expect(sim.view.relays).toBe(false);
  });

  it('costs 15 seconds and ten seconds of power when wrong, and has new rows then', () => {
    sim.restorePower();
    const { setup, timeLeft } = sim.view;
    const wrong = sim.answer();
    wrong[1] = [setup!.rows[1]![0]!, setup!.rows[0]![0]!];
    sim.stand('b', 'relays');
    sim.round.connectRelays('b', wrong, sim.now);
    expect(sim.view.relays).toBe(false);
    expect(sim.view.timeLeft).toBe(timeLeft - RELAYS.penaltySeconds);
    expect(clocks()).toEqual([{ kind: 'clock', seconds: -15, why: 'relays' }]);
    expect(sim.view.setup!.rows).not.toEqual(setup!.rows);
    expect(sim.view.setup!.wall).toEqual(setup!.wall);
    expect(roomPowered(sim.view, 'office')).toBe(false);
    expect(roomPowered(sim.view, 'pump')).toBe(true);
    // Nobody can try all the answers one after another.
    sim.resetRelays('b');
    expect(sim.view.relays).toBe(false);
    expect(sim.noticesOf('b')).toContain('relays.locked');
    sim.advance(RELAYS.powerCutSeconds * 1000 + 100);
    expect(sim.view).toMatchObject({ powerCut: false, relaysLocked: false });
    sim.resetRelays('b');
    expect(sim.view.relays).toBe(true);
  });

  it('is locked after a wrong try even before there is power', () => {
    const wrong = sim.view.setup!.rows.map((r): [number, number] => [r[0]!, r[0]!]);
    sim.stand('b', 'relays');
    sim.round.connectRelays('b', wrong, sim.now);
    expect(sim.view).toMatchObject({ powerCut: false, relaysLocked: true });
  });

  it('charges nothing in the Power sector while the breaker is out', () => {
    sim.restorePower();
    sim.view.stations = [{ spot: 3, user: '', device: 'radio' }]; // generator hall
    sim.round.radio.batteries.drain({ userId: 'user-a' }, 10);
    sim.player('a').position = { x: 19.8, y: PLAYER_CENTER_Y, z: -4.6 };
    sim.advance(200);
    expect(sim.view.stations[0]!.user).toBe('a');
    sim.view.powerCut = sim.view.relaysLocked = true;
    (sim.round as unknown as { breakerUntil: number }).breakerUntil = sim.now + 5000;
    sim.advance(200);
    expect(sim.view.stations[0]!.user).toBe('');
  });
});

describe('the exit', () => {
  it('needs all three tasks', () => {
    sim.restorePower();
    sim.restorePumps();
    sim.advance(200);
    expect(sim.view.exit).toBe('locked');
    sim.resetRelays();
    expect(sim.view.exit).toBe('ready');
  });
});

describe('puzzle C: the computer', () => {
  const screen = (id: string) => sim.screens.findLast(([who]) => who === id)?.[1];
  const act = (id: string, action: Parameters<typeof sim.round.useComputer>[1]) =>
    sim.round.useComputer(id, action, sim.now);
  const type = (id: string, text: string) => {
    act(id, { action: 'type', text });
    act(id, { action: 'enter' });
  };

  it('needs power', () => {
    sim.use('a', 'computer');
    expect(sim.noticesOf('a')).toEqual(['computer.noPower']);
    expect(sim.screens).toEqual([]);
  });

  it('opens with the password, and one after the other the files', () => {
    sim.restorePower();
    sim.use('a', 'computer');
    expect(screen('a')).toMatchObject({ mode: 'login', mine: true, user: sim.plan.shift.user });
    type('a', sim.plan.password);
    expect(sim.view.computer).toBe('open');
    const { files } = sim.plan;
    expect(screen('a')).toMatchObject({ mode: 'desktop', bin: false });
    // Titles only: nothing of what is in the files has left the server.
    for (const { body } of files) {
      expect(sent()).not.toContain(JSON.stringify(body.en).slice(1, 40));
    }
    const range = files.findIndex(
      (f) => f.deleted && f.body.en.includes(`${sim.plan.pressure.low}`),
    );
    act('a', { action: 'open', file: range });
    expect(screen('a')).toMatchObject({ mode: 'desktop' }); // still in the bin
    act('a', { action: 'bin', open: true });
    act('a', { action: 'open', file: range });
    expect(screen('a')).toMatchObject({ mode: 'file', body: files[range]!.body });
    act('a', { action: 'close' });
    expect(screen('a')).toMatchObject({ mode: 'desktop', bin: true });
  });

  it('locks for 30 seconds after three wrong passwords', () => {
    sim.restorePower();
    sim.use('a', 'computer');
    for (let i = 0; i < COMPUTER.tries; i++) type('a', '000000');
    expect(screen('a')).toMatchObject({ mode: 'login', wrong: true, locked: 30, typed: '' });
    type('a', sim.plan.password);
    expect(sim.view.computer).toBe('login');
    sim.advance(10_000);
    expect(screen('a')).toMatchObject({ locked: 20 });
    sim.advance(20_100);
    expect(screen('a')).toMatchObject({ locked: 0 });
    type('a', sim.plan.password);
    expect(sim.view.computer).toBe('open');
  });

  it('gives one player the keyboard; the others see the same and take over', () => {
    sim.restorePower();
    sim.use('a', 'computer');
    sim.use('b', 'computer');
    expect(screen('b')).toMatchObject({ mine: false });
    act('b', { action: 'type', text: '12' });
    expect(screen('b')).toMatchObject({ typed: '' });
    act('a', { action: 'type', text: '34' });
    expect(screen('b')).toMatchObject({ typed: '34', mine: false });
    act('a', { action: 'leave' });
    expect(screen('a')).toBeNull();
    expect(screen('b')).toMatchObject({ typed: '34', mine: true });
    // Walking away is leaving. Nobody else gets anything.
    sim.player('b').position = { x: 30, y: INTERACT_POINTS.computer.y - 0.4, z: 14 };
    sim.advance(100);
    expect(screen('b')).toBeNull();
    expect(sim.screens.some(([id]) => id === 'c')).toBe(false);
  });

  it('goes dark in the middle of reading when the breaker trips', () => {
    sim.restorePower();
    sim.use('a', 'computer');
    type('a', sim.plan.password);
    sim.view.powerCut = sim.view.relaysLocked = true;
    (sim.round as unknown as { breakerUntil: number }).breakerUntil = sim.now + 1000;
    sim.advance(100);
    expect(screen('a')).toBeNull();
    expect(sim.view.computer).toBe('off');
    expect(sim.noticesOf('a')).toContain('computer.cut');
    sim.advance(1200);
    // Whoever knew the password doesn't have to type it again.
    expect(sim.view.computer).toBe('open');
  });
});

describe('the service shaft', () => {
  it('opens with its code from outside, and waits after a wrong one', () => {
    sim.use('a', 'keypad');
    expect(sim.panels).toEqual([['a', 'keypad']]);
    const { shaftCode } = sim.plan;
    const wrong = shaftCode === '1234' ? '4321' : '1234';
    sim.round.enterCode('a', wrong, sim.now);
    expect(sim.noticesOf('a')).toEqual(['keypad.wrong']);
    sim.round.enterCode('a', shaftCode, sim.now + 500);
    expect(sim.view.doors.hatch).toBe('locked');
    sim.round.enterCode('b', shaftCode, sim.now + KEYPAD.lockSeconds * 1000);
    expect(sim.view.doors.hatch).toBe('locked'); // b is somewhere else
    sim.round.enterCode('a', shaftCode, sim.now + KEYPAD.lockSeconds * 1000);
    expect(sim.view.doors.hatch).toBe('open');
  });
});

describe('the injured worker', () => {
  const pumps = (p: RoundPlan) => p.setup.worker.department === 'pumps';
  const speech = () => sim.speech.map(([id, s]) => [id, s.line]);

  it('calls for help, but costs nothing as long as nobody finds them', () => {
    sim.advance(120_000);
    expect(sim.effects.filter((e) => e.kind === 'worker').length).toBeGreaterThan(6);
    expect(sim.view).toMatchObject({ worker: 'waiting', workerLife: 1 });
    expect(clocks()).toEqual([]);
    expect(sim.speech).toEqual([]);
  });

  it('starts to fade when somebody comes near, and then costs 30 seconds', () => {
    sim.stand('a', 'worker');
    sim.advance(100);
    expect(sim.view.worker).toBe('found');
    expect(speech()).toEqual([['a', 'hello']]);
    sim.advance((WORKER.lifeSeconds - 1) * 1000);
    expect(sim.view.worker).toBe('found');
    sim.advance(1500);
    expect(sim.view.worker).toBe('dead');
    expect(clocks()).toEqual([{ kind: 'clock', seconds: -30, why: 'dead' }]);
    expect(sim.lines).toContain('worker.dead');
  });

  it('is saved with the medkit of the same sector for 15 seconds, and says nothing', () => {
    expect(medkitSpotFor(sim.plan.setup.worker.spot)).toBeGreaterThanOrEqual(0);
    sim.ask('b', 'save');
    expect(sim.noticesOf('b')).toEqual(['worker.noMedkit']);
    sim.use('b', 'medkit');
    expect(sim.view).toMatchObject({ medkit: 'carried', medkitHolder: 'b' });
    sim.use('a', 'medkit');
    expect(sim.noticesOf('a')).toContain('medkit.taken');
    sim.ask('b', 'save');
    expect(sim.view).toMatchObject({ worker: 'saved', medkit: 'used', medkitHolder: '' });
    expect(clocks()).toEqual([{ kind: 'clock', seconds: 15, why: 'saved' }]);
    expect(sim.speech.at(-1)![1]).toEqual({ line: 'thanks', vars: {} });
    sim.ask('b', 'task');
    sim.advance(100_000);
    expect(sim.view.worker).toBe('saved');
    expect(clocks()).toHaveLength(1);
  });

  it('answers two questions truly, and can’t be saved any more', () => {
    begin(pumps);
    expect(sim.view.workerTopic).toBe('pressure');
    sim.ask('a', 'task');
    const { low, high } = sim.plan.pressure;
    const answer = sim.speech.at(-1)![1];
    expect(answer.line).toBe('pressure');
    expect(answer.vars.value).toBeGreaterThan(low);
    expect(answer.vars.value).toBeLessThan(high);
    expect(sim.view).toMatchObject({ workerAsked: true, workerTopic: null, workerShaft: true });
    sim.ask('a', 'shaft');
    expect(sim.speech.at(-1)![1]).toEqual({ line: 'shaft', vars: { code: sim.plan.shaftCode } });
    sim.use('b', 'medkit');
    sim.ask('b', 'save');
    expect(sim.noticesOf('b')).toContain('worker.tooLate');
    sim.advance(100);
    expect(sim.view.workerLife).toBeCloseTo(
      1 - (2 * WORKER.questionSeconds) / WORKER.lifeSeconds,
      1,
    );
    expect(sim.view.worker).toBe('found');
  });

  it('cuts the last answer short, but what is said still helps', () => {
    begin(pumps);
    sim.stand('a', 'worker');
    sim.advance((WORKER.lifeSeconds - 10) * 1000);
    sim.ask('a', 'shaft');
    expect(sim.speech.at(-1)![1]).toEqual({
      line: 'shaft.cut',
      vars: { start: sim.plan.shaftCode.slice(0, 2) },
    });
    expect(sim.view.worker).toBe('dead');
    // The rest of the code has not left the server.
    expect(sent()).not.toContain(`"${sim.plan.shaftCode}"`);
  });

  it('knows something about a task that is still open', () => {
    begin((p) => p.setup.start === 'manual' && p.setup.worker.department === 'electrical');
    expect(sim.view.workerTopic).toBe('fuel');
    sim.restorePower();
    sim.advance(100);
    expect(sim.view.workerTopic).toBe('password');
    sim.ask('c', 'task');
    expect(sim.speech.at(-1)).toEqual([
      'c',
      { line: 'password', vars: { value: sim.plan.password } },
    ]);
  });

  it('is only heard by those nearby', () => {
    sim.player('b').position = { x: 0, y: PLAYER_CENTER_Y, z: -8 };
    sim.ask('a', 'shaft');
    expect(new Set(sim.speech.map(([id]) => id))).toEqual(new Set(['a']));
  });

  it('gives the medkit back to its box when its carrier drops out, and G puts it down', () => {
    const box = { ...sim.view.medkitPosition };
    sim.use('b', 'medkit');
    sim.player('b').position = { x: 2, y: PLAYER_CENTER_Y, z: 3 };
    expect(sim.round.drop('b')).toBe(true);
    expect(sim.view).toMatchObject({ medkit: 'world', medkitPosition: { x: 2, z: 3 } });
    sim.use('b', 'medkit');
    sim.round.release('b');
    expect(sim.view).toMatchObject({ medkit: 'world', medkitPosition: box, medkitHolder: '' });
    // The fuse takes both hands.
    sim.use('c', 'fuse');
    sim.use('c', 'medkit');
    expect(sim.noticesOf('c')).toContain('hands.full');
  });

  it('never takes the clock below a minute', () => {
    sim.round.toLobby();
    sim.view.phase = 'lost';
    sim.round.setRoundSeconds(150);
    sim.round.start(sim.now);
    sim.advance(5000);
    sim.stand('a', 'worker');
    sim.advance(WORKER.lifeSeconds * 1000 - 20_000);
    expect(sim.view.timeLeft).toBe(75);
    sim.ask('a', 'task');
    expect(sim.view.worker).toBe('dead');
    expect(sim.view.timeLeft).toBe(CLOCK_FLOOR);
    expect(clocks()).toEqual([{ kind: 'clock', seconds: -15, why: 'dead' }]);
    // Time itself still does.
    sim.advance(5000);
    expect(sim.view.timeLeft).toBe(55);
  });

  it('sits in reach of the rooms of Power and Water', () => {
    expect(WORKER_SPOTS).toHaveLength(6);
  });
});

describe('hints', () => {
  it('come after three minutes without progress and cost 15 seconds', () => {
    sim.advance(HINTS.afterSeconds * 1000 - 500);
    expect(sim.hints).toEqual([]);
    const { timeLeft } = sim.view;
    sim.advance(1000);
    expect(sim.lines).toContain('hint.fuse');
    expect(sim.view.timeLeft).toBe(timeLeft - 1 - HINTS.costSeconds);
    expect(clocks()).toEqual([{ kind: 'clock', seconds: -15, why: 'hint' }]);
    // The next one is about something else.
    sim.advance(HINTS.afterSeconds * 1000 + 500);
    expect(sim.lines.filter((l) => l.startsWith('hint.'))).toEqual(['hint.fuse', 'hint.sheet']);
  });

  it('wait after every step forward', () => {
    sim.advance(170_000);
    sim.restorePower();
    sim.advance(170_000);
    expect(sim.hints).toEqual([]);
    sim.advance(11_000);
    expect(sim.lines).toContain('hint.computer');
  });
});

describe('practice', () => {
  beforeEach(() => {
    sim = new Sim(['a'], { minPlayers: 3 });
    sim.round.start(sim.now, { practice: true });
  });

  it('has no clock, no flood, no incidents and no penalties', () => {
    const { water } = sim.view;
    sim.advance(1_000_000, 500);
    expect(sim.view).toMatchObject({ phase: 'playing', timeLeft: 1000, water });
    expect(sim.effects.some((e) => e.kind === 'incident')).toBe(false);
    expect(clocks()).toEqual([]);
    expect(sim.hints.length).toBeGreaterThan(3);
  });

  it('can be finished alone: a stand-in holds the other switch', () => {
    sim.restorePower();
    sim.turnTo('a', sim.plan.pressure.low + 3);
    sim.hold('a', 'pump.panel');
    expect(sim.noticesOf('a')).toContain('pump.standIn');
    sim.advance(PRESSURE.holdSeconds * 1000 + 200);
    expect(sim.view).toMatchObject({ pump: 'running', solo: false });
    sim.resetRelays();
    sim.use('a', 'exit.override');
    sim.player('a').position = { x: 0, y: PLAYER_CENTER_Y, z: -13 };
    sim.advance(200);
    expect(sim.view.phase).toBe('won');
  });

  it('can be left for the lobby at any time', () => {
    expect(sim.round.toLobby()).toBe(true);
    expect(sim.view).toMatchObject({ phase: 'lobby', practice: false });
  });
});
