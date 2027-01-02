'use client';

import { useEffect, useRef } from 'react';
import { liveUp, subscribe } from './live-socket';

/**
 * Live server events over the page's socket (rooms are joined by the SERVER; the browser only listens), with polling
 * while the socket is not connected. The token comes from the BFF and is never stored in the page.
 */
export function useLive(handlers: Record<string, (payload: unknown) => void>, poll: () => void, pollMs = 15_000): void {
  const ref = useRef(handlers);
  ref.current = handlers;
  const pollRef = useRef(poll);
  pollRef.current = poll;
  useEffect(() => {
    const off = subscribe(Object.fromEntries(Object.keys(ref.current).map((ev) => [ev, (p: unknown) => ref.current[ev]?.(p)])), () => pollRef.current());
    const timer = setInterval(() => {
      if (!liveUp() && document.visibilityState === 'visible') pollRef.current();
    }, pollMs);
    return () => {
      off();
      clearInterval(timer);
    };
  }, [pollMs]);
}
