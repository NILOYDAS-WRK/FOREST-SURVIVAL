import { beforeEach, describe, expect, it, vi } from 'vitest';

/** A fake room whose leave() only finishes when the test says so (like a slow network close). */
class FakeRoom {
  sessionId = 'me';
  roomId: string;
  reconnectionToken = 'token';
  state = { phase: 'lobby', leader: 'me', players: new Map() };
  private handlers: Record<string, (...a: unknown[]) => void> = {};
  finishLeave: () => void = () => {};
  constructor(id: string) {
    this.roomId = id;
  }
  onStateChange(cb: () => void) { this.handlers.state = cb; }
  onMessage() {}
  onDrop(cb: () => void) { this.handlers.drop = cb; }
  onReconnect(cb: () => void) { this.handlers.reconnect = cb; }
  onLeave(cb: () => void) { this.handlers.leave = cb; }
  leave(): Promise<void> {
    return new Promise((resolve) => {
      this.finishLeave = () => {
        this.handlers.leave?.();
        resolve();
      };
    });
  }
}

const rooms: FakeRoom[] = [];
vi.mock('@colyseus/sdk', () => ({
  Client: class {
    async create() {
      const r = new FakeRoom(`R${rooms.length + 1}`);
      rooms.push(r);
      return r;
    }
  },
}));

beforeEach(() => {
  rooms.length = 0;
  const store = new Map<string, string>();
  vi.stubGlobal('location', { protocol: 'https:', hostname: 'example.test' });
  vi.stubGlobal('sessionStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  });
});

describe('leaving a room', () => {
  it('returns the player home at once, without waiting for the connection to close', async () => {
    const { GameSession } = await import('../../../src/client/net/session');
    const s = new GameSession();
    const left: string[] = [];
    s.onLeft = (m) => left.push(m);
    await s.create('Ana');

    void s.leave(); // the network close never finishes in this test

    expect(s.active).toBe(false);
    expect(left).toEqual(['']);
  });

  it('a slow close of the old room never kicks the player out of a new room', async () => {
    const { GameSession } = await import('../../../src/client/net/session');
    const s = new GameSession();
    const left: string[] = [];
    s.onLeft = (m) => left.push(m);
    await s.create('Ana');
    void s.leave();
    await s.create('Ana'); // straight into a new room

    rooms[0].finishLeave(); // the old room's close arrives late

    expect(s.active).toBe(true);
    expect(s.code).toBe('R2');
    expect(left).toEqual(['']);
  });
});
