// Lobbies and race relay. The server never simulates: it shares the seed and passes car states along.
import type { Server, Socket } from 'socket.io';

const MAX_PLAYERS = 4;
const NAMES = ['NightRider', 'RainMan', 'DonValley', 'Gardiner', 'LaneSplitter', 'Viaduct', 'TheSix', 'Bayview', 'Eglinton', 'LateShift'];
const COLORS = [0xc8141c, 0x1668ff, 0x16c05a, 0xffab10, 0x9b30ff, 0xeef2f8, 0x111318, 0xff3d9a];

interface Player {
  id: string;
  name: string;
  color: number;
  ready: boolean;
  time: number | null;
  cash: number;
}
interface Room {
  code: string;
  host: string;
  racing: boolean;
  players: Player[];
}

const rooms = new Map<string, Room>();

const cleanName = (v: unknown, fallback: string) =>
  (typeof v === 'string' && v.replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 14)) || fallback;
const cleanColor = (v: unknown, fallback: number) => (COLORS.includes(v as number) ? (v as number) : fallback);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

function newCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code = '';
  do code = Array.from({ length: 4 }, () => letters[Math.floor(Math.random() * letters.length)]).join('');
  while (rooms.has(code));
  return code;
}

export function attachRooms(io: Server) {
  const publish = (room: Room) =>
    io.to(room.code).emit('lobby', { code: room.code, host: room.host, racing: room.racing, players: room.players });
  const standings = (room: Room) =>
    io.to(room.code).emit('results', [...room.players].sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity)));

  io.on('connection', (socket: Socket) => {
    let room: Room | null = null;
    const me = () => room?.players.find((p) => p.id === socket.id);

    const leave = () => {
      if (!room) return;
      socket.leave(room.code);
      room.players = room.players.filter((p) => p.id !== socket.id);
      socket.to(room.code).emit('gone', socket.id);
      if (!room.players.length) rooms.delete(room.code);
      else {
        if (room.host === socket.id) room.host = room.players[0].id;
        publish(room);
        if (room.racing) standings(room);
      }
      room = null;
    };

    const enter = (next: Room, reply: unknown) => {
      room = next;
      const taken = new Set(next.players.map((p) => p.color));
      next.players.push({
        id: socket.id,
        name: `${NAMES[Math.floor(Math.random() * NAMES.length)]}${Math.floor(Math.random() * 90 + 10)}`,
        color: COLORS.find((c) => !taken.has(c))!,
        ready: false,
        time: null,
        cash: 0,
      });
      void socket.join(next.code);
      if (typeof reply === 'function') reply({ ok: true, id: socket.id, colors: COLORS });
      publish(next);
    };

    socket.on('create', (reply) => {
      leave();
      if (rooms.size >= 200) return typeof reply === 'function' && reply({ ok: false, error: 'Server is full.' });
      const created: Room = { code: newCode(), host: socket.id, racing: false, players: [] };
      rooms.set(created.code, created);
      enter(created, reply);
    });

    socket.on('join', (code, reply) => {
      leave();
      const found = rooms.get(String(code).toUpperCase());
      const error = !found ? 'No lobby with that code.' : found.players.length >= MAX_PLAYERS ? 'That lobby is full.' : found.racing ? 'That race already started.' : '';
      if (error) return typeof reply === 'function' && reply({ ok: false, error });
      enter(found!, reply);
    });

    socket.on('update', (change) => {
      const p = me();
      if (!room || !p || !change) return;
      p.name = cleanName(change.name, p.name);
      p.color = cleanColor(change.color, p.color);
      if (typeof change.ready === 'boolean') p.ready = change.ready;
      publish(room);
    });

    socket.on('start', () => {
      if (!room || room.host !== socket.id || room.racing) return;
      if (room.players.length < 2 || !room.players.every((p) => p.ready)) return;
      room.racing = true;
      for (const p of room.players) p.time = null;
      io.to(room.code).emit('go', {
        seed: Math.floor(Math.random() * 1e6) + 1,
        slots: Object.fromEntries(room.players.map((p, i) => [p.id, i])),
        delay: 4000,
      });
      publish(room);
    });

    socket.on('state', (v) => {
      if (!room?.racing || !Array.isArray(v)) return;
      socket.to(room.code).volatile.emit('peer', socket.id, v.slice(0, 7).map(num));
    });

    socket.on('finish', (result) => {
      const p = me();
      if (!room?.racing || !p || p.time !== null) return;
      p.time = num(result?.time);
      p.cash = num(result?.cash);
      standings(room);
    });

    socket.on('again', () => {
      if (!room || room.host !== socket.id) return;
      room.racing = false;
      for (const p of room.players) Object.assign(p, { ready: false, time: null });
      publish(room);
    });

    socket.on('leave', leave);
    socket.on('disconnect', leave);
  });
}
