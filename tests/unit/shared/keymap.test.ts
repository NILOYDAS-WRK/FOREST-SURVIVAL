import { describe, expect, it } from 'vitest';
import { DEFAULT_KEYMAP, actionForCode, prompt, type Action } from '../../../src/shared/keymap';
import { MAX_PLAYERS, PLAYER_COLORS, pickPlayerColor } from '../../../src/shared/types';

describe('keymap', () => {
  it('binds every code to exactly one action (one key = one job)', () => {
    const seen = new Map<string, Action>();
    for (const [action, b] of Object.entries(DEFAULT_KEYMAP) as Array<[Action, { codes: string[] }]>) {
      for (const code of b.codes) {
        expect(seen.has(code), `${code} is bound to ${seen.get(code)} and ${action}`).toBe(false);
        seen.set(code, action);
      }
    }
  });

  it('looks up actions from key codes', () => {
    expect(actionForCode('KeyW')).toBe('moveForward');
    expect(actionForCode('ShiftRight')).toBe('sprint');
    expect(actionForCode('KeyZ')).toBeUndefined();
  });

  it('formats on-screen prompts from the keymap', () => {
    expect(prompt('interact', 'Drink')).toBe('[E] Drink');
    expect(prompt('secondary', 'Eat berries')).toBe('[Right-click] Eat berries');
  });
});

describe('player colours', () => {
  it('has a distinct colour for every possible player', () => {
    expect(new Set(PLAYER_COLORS).size).toBeGreaterThanOrEqual(MAX_PLAYERS);
  });

  it('picks the first free colour', () => {
    expect(pickPlayerColor([])).toBe(PLAYER_COLORS[0]);
    expect(pickPlayerColor([PLAYER_COLORS[0], PLAYER_COLORS[2]])).toBe(PLAYER_COLORS[1]);
  });
});
