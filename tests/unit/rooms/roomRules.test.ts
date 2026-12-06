import { describe, expect, it } from 'vitest';
import { RoomRules } from '../../../src/server/rules/RoomRules';
import { ROOM_TUNING } from '../../../src/shared/rooms';

/** A lobby with the given players already joined, in order. */
function lobbyWith(...ids: string[]): RoomRules {
  const rules = new RoomRules(ROOM_TUNING);
  for (const id of ids) rules.join(id, `Name ${id}`);
  return rules;
}

describe('room rules: lobby', () => {
  it('makes the first player to join the leader', () => {
    const rules = lobbyWith('a', 'b');
    expect(rules.leaderId).toBe('a');
    expect(rules.phase).toBe('lobby');
    expect(rules.players.map((p) => p.id)).toEqual(['a', 'b']);
  });

  it('lets a single player start alone (solo play)', () => {
    const rules = lobbyWith('a');
    expect(rules.start('a')).toEqual({ ok: true });
    expect(rules.phase).toBe('playing');
  });

  it('refuses a ninth player when the room is full', () => {
    const rules = lobbyWith('1', '2', '3', '4', '5', '6', '7', '8');
    expect(rules.join('9', 'Late')).toEqual({ ok: false, reason: 'full' });
    expect(rules.players).toHaveLength(ROOM_TUNING.maxPlayers);
  });

  it('only lets the leader press Start', () => {
    const rules = lobbyWith('a', 'b');
    expect(rules.start('b')).toEqual({ ok: false, reason: 'not-leader' });
    expect(rules.phase).toBe('lobby');
  });

  it('gives duplicate names a number so the lobby list stays readable', () => {
    const rules = new RoomRules(ROOM_TUNING);
    rules.join('a', 'Sam');
    rules.join('b', 'Sam');
    rules.join('c', '   ');
    expect(rules.players.map((p) => p.name)).toEqual(['Sam', 'Sam 2', 'Player 3']);
  });
});

describe('room rules: after Start', () => {
  it('locks the room: nobody new can join', () => {
    const rules = lobbyWith('a', 'b');
    rules.start('a');
    expect(rules.join('c', 'Late')).toEqual({ ok: false, reason: 'started' });
  });

  it('cannot be started twice', () => {
    const rules = lobbyWith('a');
    rules.start('a');
    expect(rules.start('a')).toEqual({ ok: false, reason: 'not-lobby' });
  });

  it('keeps a dropped player in the game so they can rejoin, with the longer in-game window', () => {
    const rules = lobbyWith('a', 'b');
    rules.start('a');
    expect(rules.drop('b')).toBe(ROOM_TUNING.gameRejoinSeconds);
    expect(rules.get('b')?.connected).toBe(false);
    rules.reconnect('b');
    expect(rules.get('b')?.connected).toBe(true);
  });

  it('uses the short rejoin window while still in the lobby', () => {
    const rules = lobbyWith('a', 'b');
    expect(rules.drop('b')).toBe(ROOM_TUNING.lobbyRejoinSeconds);
  });
});

describe('room rules: leader hand-off and the end of the session', () => {
  it('passes leadership to the next player when the leader leaves', () => {
    const rules = lobbyWith('a', 'b', 'c');
    rules.leave('a');
    expect(rules.leaderId).toBe('b');
  });

  it('passes leadership on when the leader drops, and does not take it back on reconnect', () => {
    const rules = lobbyWith('a', 'b');
    rules.drop('a');
    expect(rules.leaderId).toBe('b');
    rules.reconnect('a');
    expect(rules.leaderId).toBe('b');
  });

  it('skips disconnected players when choosing a new leader', () => {
    const rules = lobbyWith('a', 'b', 'c');
    rules.drop('b');
    rules.leave('a');
    expect(rules.leaderId).toBe('c');
  });

  it('keeps the game going while anyone remains, including after the creator leaves', () => {
    const rules = lobbyWith('a', 'b');
    rules.start('a');
    expect(rules.leave('a')).toEqual({ empty: false });
    expect(rules.phase).toBe('playing');
    expect(rules.leaderId).toBe('b');
  });

  it('reports the room empty when the last player leaves', () => {
    const rules = lobbyWith('a', 'b');
    rules.leave('a');
    expect(rules.leave('b')).toEqual({ empty: true });
    expect(rules.leaderId).toBe('');
  });
});
