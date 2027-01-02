'use client';

import type { Socket } from 'socket.io-client';
import { PUBLIC_API_URL, SOCKET_PATH } from './env';

/**
 * v2 P12b (C173) — ONE live connection per page, shared by everything on it, that never gives up. Before, every part of a
 * page opened its own (the server allows five per person, so a second tab silently cut the call listener of the first), a
 * login token older than 15 minutes ended it for good, and so did five failed tries on a weak network.
 */
type Fn = (payload: unknown) => void;
const listeners = new Map<string, Set<Fn>>();
const upFns = new Set<() => void>();
let socket: Socket | null = null;
let opening = false;
let users = 0;
let closing: ReturnType<typeof setTimeout> | null = null;
let retry: ReturnType<typeof setTimeout> | null = null;
let wait = 1000;

export const liveUp = (): boolean => socket?.connected === true;

/** the login and, on a panel, the role it belongs to (C292) */
async function auth(): Promise<{ token: string }> {
  const j = (await fetch('/api/socket-token', { credentials: 'same-origin' }).then((r) => r.json())) as { data?: { token: string } };
  return j.data ?? { token: '' };
}

async function open(): Promise<void> {
  if (socket || opening) return;
  opening = true;
  try {
    const { io } = await import('socket.io-client');
    if (!users || socket) return;
    // asked again for every try: a page that stayed open for an hour gets a fresh token
    const s = io(PUBLIC_API_URL, { path: SOCKET_PATH, transports: ['websocket', 'polling'], reconnectionDelayMax: 5000, auth: (cb) => void auth().then(cb, () => cb({ token: '' })) });
    socket = s;
    s.onAny((ev: string, p: unknown) => listeners.get(ev)?.forEach((f) => f(p)));
    s.on('connect', () => {
      wait = 1000;
      upFns.forEach((f) => f());
    });
    // refused by the server, or closed by it: the library stops trying by itself in both cases
    const again = (): void => {
      if (retry || s.active) return;
      retry = setTimeout(() => {
        retry = null;
        if (socket === s) s.connect();
      }, wait);
      wait = Math.min(wait * 2, 15_000);
    };
    s.on('connect_error', again);
    s.on('disconnect', again);
  } catch {
    setTimeout(() => void open(), 5000); // the script itself did not load
  } finally {
    opening = false;
  }
}

/** Listen to events; `up` runs on every (re)connect, to catch up. Returns the way out. */
export function subscribe(handlers: Record<string, Fn>, up?: () => void): () => void {
  users++;
  if (closing) clearTimeout(closing);
  closing = null;
  for (const [ev, f] of Object.entries(handlers)) listeners.set(ev, (listeners.get(ev) ?? new Set()).add(f));
  if (up) upFns.add(up);
  if (up && liveUp()) up();
  void open();
  return () => {
    users--;
    for (const [ev, f] of Object.entries(handlers)) listeners.get(ev)?.delete(f);
    if (up) upFns.delete(up);
    // moving from page to page keeps the connection; logging out (nobody listens any more) ends it
    if (!users) {
      closing = setTimeout(() => {
        if (users) return;
        if (retry) clearTimeout(retry);
        retry = null;
        socket?.disconnect();
        socket = null;
      }, 2000);
    }
  };
}
