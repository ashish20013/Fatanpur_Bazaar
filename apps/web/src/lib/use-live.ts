'use client';

import { useEffect, useRef } from 'react';
import { PUBLIC_API_URL, SOCKET_PATH } from './env';

/**
 * Live server events over the socket (rooms are joined by the SERVER; the browser only listens), with polling as the
 * fallback when the socket cannot connect. The token comes from the BFF and is never stored in the page.
 */
export function useLive(handlers: Record<string, (payload: unknown) => void>, poll: () => void, pollMs = 15_000): void {
  const ref = useRef(handlers);
  ref.current = handlers;
  const pollRef = useRef(poll);
  pollRef.current = poll;
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setInterval> | null = null;
    let socket: { disconnect: () => void } | null = null;
    const startPolling = (): void => {
      if (timer || stopped) return;
      timer = setInterval(() => {
        if (document.visibilityState === 'visible') pollRef.current();
      }, pollMs);
    };
    void (async () => {
      try {
        const { token } = await fetch('/api/socket-token', { credentials: 'same-origin' })
          .then((r) => r.json())
          .then((j: { data?: { token: string } }) => j.data ?? { token: '' });
        if (!token || stopped) return startPolling();
        const { io } = await import('socket.io-client');
        if (stopped) return;
        const s = io(PUBLIC_API_URL, { path: SOCKET_PATH, transports: ['websocket', 'polling'], auth: { token }, reconnectionAttempts: 5 });
        socket = s;
        for (const ev of Object.keys(ref.current)) s.on(ev, (p: unknown) => ref.current[ev]?.(p));
        s.on('connect_error', startPolling);
        s.on('connect', () => pollRef.current()); // catch up after a reconnect
      } catch {
        startPolling();
      }
    })();
    return () => {
      stopped = true;
      if (timer) clearInterval(timer);
      socket?.disconnect();
    };
  }, [pollMs]);
}
