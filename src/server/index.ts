/**
 * Game server entry point. Runs locally with `npm run dev`, and on Render's free web service later.
 */
import { defineRoom, defineServer } from 'colyseus';
import { DEFAULT_SERVER_PORT, ROOM_NAME } from '../shared/types';
import { ForestRoom } from './ForestRoom';

const server = defineServer({
  rooms: {
    [ROOM_NAME]: defineRoom(ForestRoom),
  },
});

const port = Number(process.env.PORT ?? DEFAULT_SERVER_PORT);
await server.listen(port);
console.log(`[forest] server listening on ws://localhost:${port}`);
