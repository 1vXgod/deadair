import { describe, expect, it } from 'vitest';
import { ROOM_CODE_ALPHABET, ROOM_CODE_PATTERN } from '../constants.js';
import {
  dequantizePosition,
  dequantizeYaw,
  quantizePosition,
  quantizeYaw,
  MAX_JUMP_HEIGHT,
} from '../world.js';
import {
  chatMessageSchema,
  createRoomSchema,
  joinRoomSchema,
  moveMessageSchema,
  roomCodeSchema,
  updateRoomSchema,
} from './rooms.js';

const issue = (result: { success: boolean; error?: { issues: { message: string }[] } }) =>
  result.error?.issues[0]?.message;

describe('room codes', () => {
  it('uses an alphabet without look-alike characters', () => {
    for (const c of '01OIL') expect(ROOM_CODE_ALPHABET).not.toContain(c);
    expect(ROOM_CODE_ALPHABET).toHaveLength(31);
    expect(new Set(ROOM_CODE_ALPHABET).size).toBe(31);
  });

  it('normalizes case and whitespace and rejects ambiguous or malformed codes', () => {
    expect(roomCodeSchema.parse(' 6f2j8 ')).toBe('6F2J8');
    expect(issue(roomCodeSchema.safeParse(''))).toBe('room.codeRequired');
    for (const bad of ['6F2J', '6F2J8X', '0F2J8', 'OF2J8', '1F2J8', 'IF2J8', 'LF2J8', '6F-J8']) {
      expect(issue(roomCodeSchema.safeParse(bad)), bad).toBe('room.codeInvalid');
    }
    expect(ROOM_CODE_PATTERN.test('6F2J8')).toBe(true);
  });
});

describe('createRoomSchema', () => {
  it('applies defaults and collapses whitespace in the name', () => {
    expect(createRoomSchema.parse({ name: '  Friday   night ' })).toEqual({
      name: 'Friday night',
      visibility: 'public',
      capacity: 8,
    });
  });

  it('validates capacity, visibility, name and password', () => {
    expect(issue(createRoomSchema.safeParse({ name: 'x', capacity: 1 }))).toBe('room.capacity');
    expect(issue(createRoomSchema.safeParse({ name: 'x', capacity: 21 }))).toBe('room.capacity');
    expect(issue(createRoomSchema.safeParse({ name: 'x', capacity: 2.5 }))).toBe('room.capacity');
    expect(issue(createRoomSchema.safeParse({ name: 'x', visibility: 'secret' }))).toBe(
      'room.visibility',
    );
    expect(issue(createRoomSchema.safeParse({ name: '   ' }))).toBe('room.nameRequired');
    expect(issue(createRoomSchema.safeParse({ name: 'a'.repeat(41) }))).toBe('room.nameTooLong');
    expect(issue(createRoomSchema.safeParse({ name: 'a‮b' }))).toBe('room.nameInvalid');
    expect(issue(createRoomSchema.safeParse({ name: 'x', password: 'abc' }))).toBe(
      'room.passwordTooShort',
    );
    expect(createRoomSchema.parse({ name: 'x', password: '' }).password).toBe('');
    expect(createRoomSchema.parse({ name: 'x', password: ' pa ss ' }).password).toBe(' pa ss ');
    expect(createRoomSchema.safeParse({ name: 'x', hostUserId: 'me' }).success).toBe(false);
  });

  it('lets updates clear the password with null', () => {
    expect(updateRoomSchema.parse({ password: null })).toEqual({ password: null });
    expect(updateRoomSchema.parse({})).toEqual({});
  });

  it('bounds a join password without revealing the rules', () => {
    expect(joinRoomSchema.parse({ password: 'x' })).toEqual({ password: 'x' });
    expect(issue(joinRoomSchema.safeParse({ password: 'x'.repeat(65) }))).toBe(
      'room.passwordWrong',
    );
  });
});

describe('realtime messages', () => {
  it('accepts quantized moves and rejects anything else', () => {
    const move = { x: 120, y: 95, z: -3000, yaw: 65_535, state: 'run' };
    expect(moveMessageSchema.parse(move)).toEqual(move);
    expect(moveMessageSchema.safeParse({ ...move, x: 1.5 }).success).toBe(false);
    expect(moveMessageSchema.safeParse({ ...move, x: 40_000 }).success).toBe(false);
    expect(moveMessageSchema.safeParse({ ...move, yaw: 65_536 }).success).toBe(false);
    expect(moveMessageSchema.safeParse({ ...move, state: 'fly' }).success).toBe(false);
    expect(moveMessageSchema.safeParse({ ...move, speed: 99 }).success).toBe(false);
  });

  it('trims chat, collapses whitespace and enforces 1–300 characters', () => {
    expect(chatMessageSchema.parse({ text: '  hi \n there ' }).text).toBe('hi there');
    expect(chatMessageSchema.safeParse({ text: '   ' }).success).toBe(false);
    expect(chatMessageSchema.safeParse({ text: 'a'.repeat(300) }).success).toBe(true);
    expect(chatMessageSchema.safeParse({ text: 'a'.repeat(301) }).success).toBe(false);
    expect(chatMessageSchema.safeParse({ text: 'a\u0007b' }).success).toBe(false);
    // HTML is kept as text; the client renders it escaped.
    expect(chatMessageSchema.parse({ text: '<b>x</b>' }).text).toBe('<b>x</b>');
  });
});

describe('quantization', () => {
  it('round-trips positions to the centimetre', () => {
    for (const metres of [0, 1.234, -59.999, 12.005]) {
      expect(Math.abs(dequantizePosition(quantizePosition(metres)) - metres)).toBeLessThanOrEqual(
        0.005,
      );
    }
  });

  it('wraps yaw into one turn', () => {
    expect(quantizeYaw(0)).toBe(0);
    expect(quantizeYaw(2 * Math.PI)).toBe(0);
    expect(quantizeYaw(-Math.PI / 2)).toBe(49_152);
    expect(dequantizeYaw(quantizeYaw(1))).toBeCloseTo(1, 3);
  });

  it('derives the jump height from the controller constants', () => {
    expect(MAX_JUMP_HEIGHT).toBeCloseTo(1.024, 3);
  });
});
