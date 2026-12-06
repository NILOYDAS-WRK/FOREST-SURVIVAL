import { describe, expect, it } from 'vitest';
import { friendlyJoinError } from '../../../src/client/net/session';

describe('join and create errors shown to the player', () => {
  it('says the servers are busy when the room limit is reached', () => {
    expect(friendlyJoinError(new Error('server-busy'))).toBe('All game servers are busy. Please try again in a few minutes.');
  });

  it('still explains a wrong code and a started game', () => {
    expect(friendlyJoinError(new Error('room "ABCDE" not found'))).toMatch(/No game with that code/);
    expect(friendlyJoinError(new Error('room "ABCDE" is locked'))).toMatch(/already started/);
  });
});
