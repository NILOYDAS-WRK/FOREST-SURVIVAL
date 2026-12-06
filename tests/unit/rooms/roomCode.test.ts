import { describe, expect, it } from 'vitest';
import { generateRoomCode, isValidRoomCode, normalizeRoomCode, ROOM_TUNING } from '../../../src/shared/rooms';
import { createRng } from '../../../src/shared/world';

describe('room codes', () => {
  it('are short and use only easy-to-read characters (no 0/O or 1/I)', () => {
    const rng = createRng(3);
    for (let i = 0; i < 200; i++) {
      const code = generateRoomCode(rng, () => false);
      expect(code).toHaveLength(ROOM_TUNING.codeLength);
      expect(code).toMatch(/^[A-HJ-NP-Z2-9]+$/);
      expect(isValidRoomCode(code)).toBe(true);
    }
  });

  it('never reuse a code that is already taken', () => {
    const taken = new Set<string>();
    const rng = createRng(9);
    // Every first guess from this seed is "taken", so the generator must keep trying.
    const first = generateRoomCode(createRng(9), () => false);
    taken.add(first);
    const code = generateRoomCode(rng, (c) => taken.has(c));
    expect(code).not.toBe(first);
  });

  it('accept what a friend types: lower case, spaces and dashes are fine', () => {
    expect(normalizeRoomCode(' k7q-pm ')).toBe('K7QPM');
    expect(isValidRoomCode(normalizeRoomCode('k7qpm'))).toBe(true);
  });

  it('reject codes with the wrong length or confusing characters', () => {
    expect(isValidRoomCode('K7QP')).toBe(false);
    expect(isValidRoomCode('K7QPO')).toBe(false);
    expect(isValidRoomCode('K1QPM')).toBe(false);
  });
});
