/**
 * Game server entry point. Runs locally with `npm run dev`, and on Render's free web service.
 * `GET /health` answers as soon as the server is awake (the home screen polls it while Render
 * wakes the service up).
 */
import { defineRoom, defineServer } from 'colyseus';
import { DEFAULT_SERVER_PORT, ROOM_NAME } from '../shared/types';
import { ForestRoom } from './ForestRoom';

/** Minimal shape of the Express app Colyseus hands us (avoids a dependency on its types). */
interface HttpApp {
  get(path: string, handler: (req: unknown, res: { json(body: unknown): void; setHeader(k: string, v: string): void }) => void): void;
}

const server = defineServer({
  rooms: {
    [ROOM_NAME]: defineRoom(ForestRoom),
  },
  express: (app) => {
    (app as unknown as HttpApp).get('/health', (_req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.json({ ok: true });
    });
  },
});

const port = Number(process.env.PORT ?? DEFAULT_SERVER_PORT);
await server.listen(port);
console.log(`[forest] server listening on ws://localhost:${port}`);
