/**
 * Game server entry point. Runs locally with `npm run dev`, on Render's free web service, or on
 * any Node.js host: every setting comes from environment variables (see config.ts).
 * `GET /health` answers as soon as the server is awake (the home screen polls it while Render
 * wakes the service up).
 */
import { defineRoom, defineServer, matchMaker } from 'colyseus';
import { ROOM_NAME } from '../shared/types';
import { isOriginAllowed, SERVER_CONFIG } from './config';
import { ForestRoom } from './ForestRoom';

/** CORS answer for a request from `origin`: echo it when allowed, else name an allowed site. */
function allowOriginHeader(origin: string | null | undefined): string {
  if (SERVER_CONFIG.allowedOrigins === '*') return origin || '*';
  return isOriginAllowed(origin, SERVER_CONFIG) ? origin! : SERVER_CONFIG.allowedOrigins[0];
}

// Only the game's own website may create and join rooms (browsers enforce this for us).
matchMaker.controller.getCorsHeaders = (headers: Headers) => ({
  'Access-Control-Allow-Origin': allowOriginHeader(headers.get('origin')),
  Vary: 'Origin',
});

/** Minimal shape of the Express app Colyseus hands us (avoids a dependency on its types). */
interface HttpApp {
  get(
    path: string,
    handler: (req: { headers: Record<string, string | undefined> }, res: { json(body: unknown): void; setHeader(k: string, v: string): void }) => void,
  ): void;
}

const server = defineServer({
  rooms: {
    [ROOM_NAME]: defineRoom(ForestRoom),
  },
  express: (app) => {
    (app as unknown as HttpApp).get('/health', (req, res) => {
      res.setHeader('Access-Control-Allow-Origin', allowOriginHeader(req.headers.origin));
      res.setHeader('Vary', 'Origin');
      res.json({ ok: true });
    });
  },
});

const { port, maxRooms, allowedOrigins } = SERVER_CONFIG;
await server.listen(port);
console.log(
  `[forest] server listening on ws://localhost:${port} · up to ${maxRooms} rooms · sites: ${allowedOrigins === '*' ? 'any' : allowedOrigins.join(', ')}`,
);
