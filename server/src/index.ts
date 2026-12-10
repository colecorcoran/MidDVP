// Placeholder multiplayer server. Lobbies and state sync come in the next step.
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { TICK_RATE } from '@middvp/shared';

const port = Number(process.env.PORT) || 3001;
const http = createServer((_req, res) => res.end('MidDVP server'));
const io = new Server(http, { cors: { origin: 'http://localhost:5173' } });

io.on('connection', (socket) => {
  console.log('player connected', socket.id);
  socket.on('disconnect', () => console.log('player left', socket.id));
});

http.listen(port, () => console.log(`MidDVP server on :${port} (simulation ${TICK_RATE} Hz)`));
