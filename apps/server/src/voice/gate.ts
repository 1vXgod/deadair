import type { VoiceAccess, VoiceService } from './livekit.js';

/** Restrictions are repeated this often, and failed calls are tried again. */
const REPEAT_MS = 5_000;
/** Whoever got a token connects within this time; until then every state is repeated. */
const JOIN_MS = 15_000;
const JOIN_REPEAT_MS = 1_000;

interface Seat {
  told: VoiceAccess;
  at: number;
  busy: boolean;
  failed: boolean;
  joiningUntil: number;
}

/**
 * Keeps LiveKit's permissions equal to the rules of the game, whatever the browser does. One
 * call per player at a time, so an "on" can never overtake an "off". A connection starts with
 * the rights its token had when it was made: that is why states are repeated.
 */
export class VoiceGate {
  private readonly seats = new Map<string, Seat>();

  constructor(
    private readonly voice: Pick<VoiceService, 'setAccess'>,
    private readonly roomName: string,
    private readonly onError: (error: unknown) => void,
  ) {}

  /** Call it as often as you like; LiveKit only hears about changes and repeats. */
  set(identity: string, access: VoiceAccess, now: number): void {
    const seat = this.seat(identity);
    if (seat.busy) return;
    const same = seat.told.talk === access.talk && seat.told.hear === access.hear;
    const restricted = !access.talk || !access.hear;
    const repeat =
      now < seat.joiningUntil
        ? JOIN_REPEAT_MS
        : restricted || seat.failed
          ? REPEAT_MS
          : Number.POSITIVE_INFINITY;
    if (same && now - seat.at < repeat) return;
    seat.told = access;
    seat.at = now;
    seat.busy = true;
    this.voice
      .setAccess(this.roomName, identity, access)
      .then(
        () => {
          seat.failed = false;
        },
        (error: unknown) => {
          seat.failed = true;
          this.onError(error);
        },
      )
      .finally(() => {
        seat.busy = false;
      });
  }

  /** A token is handed out: a connection with these rights will follow. */
  expect(identity: string, now: number): void {
    this.seat(identity).joiningUntil = now + JOIN_MS;
  }

  forget(identity: string): void {
    this.seats.delete(identity);
  }

  private seat(identity: string): Seat {
    let seat = this.seats.get(identity);
    if (!seat) {
      seat = {
        told: { talk: true, hear: true },
        at: 0,
        busy: false,
        failed: false,
        joiningUntil: 0,
      };
      this.seats.set(identity, seat);
    }
    return seat;
  }
}
