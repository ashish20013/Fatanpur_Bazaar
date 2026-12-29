import { useEffect, useSyncExternalStore } from 'react';
import { AppState, Linking } from 'react-native';
import { navLink, placeLink, type MapMode } from '@fb/shared-types';
import { CONFIG } from '../config';
import { api } from '../services/api';

/**
 * C253 — which map every screen of the app shows now, the same answer as on the website: Google while its free share lasts,
 * otherwise our own setup, never both. An open map asks again every 45 s. A build without a Google key always shows our own.
 */
let mode: MapMode | null = CONFIG.googleMapsKey ? null : 'OSM';
/** Google's map said nothing on this phone (no Play services, a wrong key): our own for the rest of this run */
let silent = !CONFIG.googleMapsKey;
let asking: Promise<void> | null = null;
let watchers = 0;
let stop: (() => void) | null = null;
const heard = new Set<() => void>();

function set(m: MapMode): void {
  const next = silent ? 'OSM' : m;
  if (next === mode) return;
  mode = next;
  for (const f of heard) f();
}
export function googleSilent(): void {
  silent = true;
  set('OSM');
}
export function askMode(): Promise<void> {
  if (silent) return Promise.resolve();
  asking ??= Promise.race([api.get<{ mode: MapMode }>('/maps/state').then((r) => r.mode), new Promise<null>((r) => setTimeout(() => r(null), 6000))])
    .catch(() => null)
    // no answer: what was right a minute ago stays, and at the very start our own map needs no permission
    .then((m) => set(m ?? mode ?? 'OSM'))
    .finally(() => {
      asking = null;
    });
  return asking;
}

const listen = (f: () => void): (() => void) => {
  heard.add(f);
  return () => heard.delete(f);
};
/** null = not known yet: draw neither map */
export function useMapMode(): MapMode | null {
  const m = useSyncExternalStore(listen, () => mode);
  useEffect(() => {
    if (++watchers === 1) {
      void askMode();
      const timer = setInterval(() => {
        if (AppState.currentState === 'active') void askMode();
      }, 45_000);
      const back = AppState.addEventListener('change', (s) => {
        if (s === 'active') void askMode();
      });
      stop = () => {
        clearInterval(timer);
        back.remove();
      };
    }
    return () => {
      if (--watchers === 0) stop?.();
    };
  }, []);
  return m;
}

/** A question whose answer holds a road: the server must know on which map it will be drawn. */
export async function mapPost<T>(path: string, body: unknown): Promise<T> {
  if (!mode) await askMode();
  return api.post<T>(path, body, mode === 'GOOGLE' ? { 'X-Map': 'google' } : undefined);
}
export async function mapGet<T>(path: string): Promise<T> {
  if (!mode) await askMode();
  return api.get<T>(path, mode === 'GOOGLE' ? { 'X-Map': 'google' } : undefined);
}

type Place = { lat: string | number; lng: string | number };
/** The way there in the phone's own map app, with the exact stored value (§11.7). */
export const openWay = (p: Place): void =>
  void askMode()
    .then(() => Linking.openURL(navLink(mode, p, true)))
    // no map app on the phone: the browser can still show the place
    .catch(() => Linking.openURL(placeLink(mode, p)).catch(() => undefined));
export const openPlace = (p: Place): void => void askMode().then(() => Linking.openURL(placeLink(mode, p)).catch(() => undefined));
