import { identity } from '../modules/auth/auth.service.js';
import type { Server as HttpServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import { env } from './env.js';

let io: SocketIOServer | null = null;

export function initializeSocket(httpServer: HttpServer): SocketIOServer {
  io = new SocketIOServer(httpServer, {
    cors: {
      origin: env.CLIENT_ORIGIN,
      credentials: true,
    },
  });

  io.use(async (socket, next) => {
    const actor = await identity(socket.handshake.auth.token);
    if (!actor) return next(new Error('Unauthorized'));
    socket.data.actor = actor;
    next();
  });
  io.on('connection', (socket) => {
    const actor = socket.data.actor;
    // Per-user membership lets account deactivation disconnect admin viewers too.
    socket.join(actor.id);
    if (actor.role === 'admin') socket.join('admin');
    if (actor.role === 'customer') socket.join('catalog');
    const timeout = setTimeout(
      () => socket.disconnect(true),
      Math.min(2147483647, Math.max(0, actor.expires - Date.now())),
    );
    socket.once('disconnect', () => clearTimeout(timeout));
  });
  return io;
}

export function getSocketServer(): SocketIOServer {
  if (!io) {
    throw new Error('Socket.IO server has not been initialized.');
  }
  return io;
}
