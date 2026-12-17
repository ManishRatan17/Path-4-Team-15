import { io, type Socket } from 'socket.io-client';
import { clientEnv } from './env';

export function createSocketClient(): Socket {
  return io(clientEnv.socketUrl, {
    autoConnect: false,
    withCredentials: true,
  });
}
