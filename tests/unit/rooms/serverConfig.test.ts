import { describe, expect, it } from 'vitest';
import { canCreateRoom, isOriginAllowed, readServerConfig } from '../../../src/server/config';

const DEFAULTS = { port: 2567, maxRooms: 6 };

describe('server config from environment variables', () => {
  it('uses the defaults when nothing is set (local development)', () => {
    const c = readServerConfig({}, DEFAULTS);
    expect(c.port).toBe(2567);
    expect(c.maxRooms).toBe(6);
    expect(c.allowedOrigins).toBe('*');
  });

  it('reads PORT, MAX_ROOMS and a comma-separated ALLOWED_ORIGINS', () => {
    const c = readServerConfig(
      { PORT: '10000', MAX_ROOMS: '12', ALLOWED_ORIGINS: 'https://forest.vercel.app, https://forest.example.com/' },
      DEFAULTS,
    );
    expect(c.port).toBe(10000);
    expect(c.maxRooms).toBe(12);
    expect(c.allowedOrigins).toEqual(['https://forest.vercel.app', 'https://forest.example.com']);
  });

  it('ignores nonsense numbers instead of breaking the server', () => {
    const c = readServerConfig({ PORT: 'abc', MAX_ROOMS: '-3' }, DEFAULTS);
    expect(c.port).toBe(2567);
    expect(c.maxRooms).toBe(6);
  });
});

describe('allowed website addresses', () => {
  it('allows every site when set to *', () => {
    expect(isOriginAllowed('https://anything.test', readServerConfig({}, DEFAULTS))).toBe(true);
  });

  it('allows only the listed sites otherwise', () => {
    const c = readServerConfig({ ALLOWED_ORIGINS: 'https://forest.vercel.app' }, DEFAULTS);
    expect(isOriginAllowed('https://forest.vercel.app', c)).toBe(true);
    expect(isOriginAllowed('https://copycat.example', c)).toBe(false);
    expect(isOriginAllowed(null, c)).toBe(false);
  });
});

describe('room limit', () => {
  it('lets new rooms open until the limit, then refuses', () => {
    const c = readServerConfig({ MAX_ROOMS: '2' }, DEFAULTS);
    expect(canCreateRoom(0, c)).toBe(true);
    expect(canCreateRoom(1, c)).toBe(true);
    expect(canCreateRoom(2, c)).toBe(false);
  });
});
