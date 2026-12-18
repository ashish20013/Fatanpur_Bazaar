'use client';

import { useEffect } from 'react';

/**
 * v2 P6a-2 — "online" = logged in and a page is open (owner 19 Dec). A 0-byte POST every 45 s while the tab is
 * visible; stops on 401. Nothing else is sent.
 */
export function PresencePing(): null {
  useEffect(() => {
    let stop = false;
    const ping = (): void => {
      if (stop || document.visibilityState !== 'visible') return;
      void fetch('/api/bff/presence/ping', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-requested-with': 'fb-web' }, body: '{}' })
        .then((r) => {
          if (r.status === 401 || r.status === 403) stop = true;
        })
        .catch(() => undefined);
    };
    ping();
    const t = setInterval(ping, 45_000);
    const vis = (): void => ping();
    document.addEventListener('visibilitychange', vis);
    return () => {
      stop = true;
      clearInterval(t);
      document.removeEventListener('visibilitychange', vis);
    };
  }, []);
  return null;
}
