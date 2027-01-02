'use client';

import { useEffect, useSyncExternalStore } from 'react';
import type { MapMode } from '@fb/shared-types';
import { call, type CallOptions } from './client';

/**
 * C253 — which map every screen shows now. The server decides (Google while its free share lasts, otherwise our own setup);
 * an open map asks again every 45 s, so a page that stays open changes too. One answer for the whole page: never both maps.
 */
let mode: MapMode | null = null;
/** Google's script or key does not work in this browser: our own map till the page is loaded again */
let broken = false;
let asking: Promise<void> | null = null;
let watchers = 0;
let timer: ReturnType<typeof setInterval> | undefined;
const heard = new Set<() => void>();

function set(m: MapMode): void {
  const next = broken ? 'OSM' : m;
  if (next === mode) return;
  mode = next;
  for (const f of heard) f();
}
export const mapMode = (): MapMode | null => mode;
export const toOsm = (): void => set('OSM');
export function googleBroken(what: 'KEY' | 'LOAD'): void {
  if (broken) return;
  broken = true;
  set('OSM');
  void call('/maps/fail', { method: 'POST', body: { what } }).catch(() => undefined);
}

export function askMode(): Promise<void> {
  asking ??= Promise.race([call<{ mode: MapMode }>('/maps/state').then((r) => r.mode), new Promise<null>((r) => setTimeout(r, 6000, null))])
    .catch(() => null)
    // no answer: what was right a minute ago stays, and at the very start our own map needs no permission
    .then((m) => set(m ?? mode ?? 'OSM'))
    .finally(() => (asking = null));
  return asking;
}
const again = (): void => {
  if (document.visibilityState === 'visible') void askMode();
};

const listen = (f: () => void): (() => void) => {
  heard.add(f);
  return () => heard.delete(f);
};
/** null = not known yet: draw neither map */
export function useMapMode(): MapMode | null {
  const m = useSyncExternalStore(listen, mapMode, () => null);
  useEffect(() => {
    if (++watchers === 1) {
      void askMode();
      timer = setInterval(again, 45_000);
      document.addEventListener('visibilitychange', again);
    }
    return () => {
      if (--watchers) return;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', again);
    };
  }, []);
  return m;
}

/** A question whose answer holds a road: the server must know on which map it will be drawn. */
export async function mapCall<T>(path: string, opts: CallOptions = {}): Promise<T> {
  if (!mode) await askMode();
  return call<T>(path, mode === 'GOOGLE' ? { ...opts, headers: { 'x-map': 'google' } } : opts);
}
