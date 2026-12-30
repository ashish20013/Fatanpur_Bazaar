import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '@fb/shared-types';
import { CONFIG } from '../config';
import { actingRole, accessTokenValue, refreshOnce } from './api';

type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
let socket: AppSocket | null = null;
let retry: ReturnType<typeof setTimeout> | null = null;

/**
 * A20: the token is sent in the handshake `auth` payload (never the query string), as a
 * FUNCTION so socket.io-client re-reads it on every (re)connect — a token refreshed after
 * the socket was first opened is picked up automatically, no manual reconnect needed.
 */
export function connectSocket(): AppSocket {
  if (socket) return socket;
  socket = io(CONFIG.socketUrl, {
    path: CONFIG.socketPath,
    transports: ['websocket', 'polling'],
    autoConnect: true,
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000,
    auth: (cb) => cb({ token: accessTokenValue(), role: actingRole() ?? undefined }),
  });
  const s = socket;
  // v2 P12b (C173) — refused by the server (a login token older than 15 min) or closed by it: the library stops for good in
  // both cases, and from then on no ring, chat or order alert came until the app was opened again.
  let wait = 1000;
  s.on('connect', () => {
    wait = 1000;
  });
  const again = (): void => {
    if (s.active || retry) return;
    retry = setTimeout(() => {
      void refreshOnce().then(() => {
        retry = null;
        if (socket === s) s.connect();
      });
    }, wait);
    wait = Math.min(wait * 2, 30_000);
  };
  s.on('connect_error', again);
  s.on('disconnect', again);
  return s;
}

export function disconnectSocket(): void {
  if (retry) clearTimeout(retry);
  retry = null;
  socket?.disconnect();
  socket = null;
}

/** Same socket, new handshake: he changed his kind of work and belongs in other rooms. Listeners stay. */
export function rejoinSocket(): void {
  socket?.disconnect().connect();
}

export function getSocket(): AppSocket | null {
  return socket;
}

/** ⚠️ There is no client-side "join a room" call anywhere — the server assigns rooms (A20). */
export function onSocketEvent<K extends keyof ServerToClientEvents>(event: K, handler: ServerToClientEvents[K]): () => void {
  const s = connectSocket();
  s.on(event, handler as never);
  return () => {
    s.off(event, handler as never);
  };
}

/**
 * Alert events, by name.
 *
 * ⚠️ Deliberately untyped at the edge, and deliberately NOT added to `@fb/shared-types`: that
 * package is shared with the live website, and the order-alert events belong to the app alone.
 * Widening a shared contract to save a cast here would mean rebuilding the website to add
 * events it will never listen for. The payloads are validated where they are used (the alert
 * store reads only the fields it needs and tolerates their absence), which is the right place
 * for it anyway — this data comes off a socket and is not to be trusted by shape alone.
 */
export function onAlert(event: string, handler: (payload: Record<string, unknown>) => void): () => void {
  const s = connectSocket();
  const wrapped = (payload: unknown): void => {
    handler(payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {});
  };
  s.on(event as never, wrapped as never);
  return () => {
    s.off(event as never, wrapped as never);
  };
}
