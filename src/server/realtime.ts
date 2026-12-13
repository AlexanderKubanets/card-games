import type { IncomingMessage, Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import type { Socket } from 'socket.io';
import type { ClientEvents, SeatId, ServerEvents } from '../shared/protocol.ts';
import type { Rooms } from './rooms.ts';
import { sessionToken } from './session.ts';

type SocketData = { code: string; seatId: SeatId };
type GameSocket = Socket<ClientEvents, ServerEvents, Record<string, never>, SocketData>;

export function originAllowed(request: IncomingMessage, publicOrigin?: string): boolean {
  const { origin, host } = request.headers;
  if (origin === undefined) return true;
  if (publicOrigin) return origin === publicOrigin;
  return origin === `http://${host}` || origin === `https://${host}`;
}

export function attachRealtime(http: HttpServer, rooms: Rooms, publicOrigin?: string) {
  const io = new Server<ClientEvents, ServerEvents, Record<string, never>, SocketData>(http, {
    maxHttpBufferSize: 16_384,
    allowRequest: (request, done) => done(null, originAllowed(request, publicOrigin)),
  });

  function socketsIn(code: string): GameSocket[] {
    const ids = io.sockets.adapter.rooms.get(code);
    return Array.from(ids ?? [], id => io.sockets.sockets.get(id)!).filter(Boolean);
  }

  function connected(code: string): Set<SeatId> {
    return new Set(socketsIn(code).map(socket => socket.data.seatId));
  }

  function publish(code: string, recipient?: GameSocket) {
    const sockets = socketsIn(code);
    if (sockets.length === 0) return;
    const views = rooms.views(code, new Set(sockets.map(socket => socket.data.seatId)));
    for (const socket of recipient ? [recipient] : sockets) {
      const view = views.get(socket.data.seatId);
      if (view) socket.emit('room:view', view);
    }
  }

  io.use((socket, next) => {
    const code: unknown = socket.handshake.auth.code;
    const seatId = rooms.authorize(code, sessionToken(socket.request.headers.cookie));
    if (!seatId || typeof code !== 'string') return next(new Error('not_a_member'));
    socket.data = { code, seatId };
    next();
  });

  io.on('connection', socket => {
    const { code, seatId } = socket.data;
    socket.join(code);
    socket.on('disconnect', () => publish(code));
    socket.on('room:command', (input, ack) => {
      let outcome: ReturnType<Rooms['command']>;
      try {
        outcome = rooms.command(code, seatId, input);
      } catch (error) {
        console.error('Room command failed', error);
        if (typeof ack === 'function') ack({ ok: false, error: 'server_error', revision: -1 });
        return;
      }
      if (typeof ack === 'function') ack(outcome.result);
      if (outcome.changed) publish(code);
      else if (outcome.resync) publish(code, socket);
    });
    publish(code);
  });

  return { io, connected, publish };
}
