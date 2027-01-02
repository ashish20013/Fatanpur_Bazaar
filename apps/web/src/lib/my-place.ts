'use client';

import { useEffect, useState } from 'react';

export type MyPlace = { lat: number; lng: number; accuracy: number; ts: number };
/** A job was just taken or finished on this page: RiderBeacon asks at once instead of at its next turn. */
export const JOB_CHANGED = 'fb:rider-job';
export const jobChanged = (): void => void window.dispatchEvent(new Event(JOB_CHANGED));

type Heard = (p: MyPlace | null) => void;

const heard = new Set<Heard>();
let watch: number | null = null;
let last: MyPlace | null = null;

/** One GPS watch for the whole page, however many parts of it want to know. Runs only while somebody listens. */
export function onMyPlace(cb: Heard): () => void {
  if (!('geolocation' in navigator)) {
    cb(null);
    return () => undefined;
  }
  heard.add(cb);
  if (last && Date.now() - last.ts < 60_000) cb(last);
  watch ??= navigator.geolocation.watchPosition(
    (p) => {
      last = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, ts: Math.round(p.timestamp) };
      for (const h of heard) h(last);
    },
    () => {
      for (const h of heard) h(null);
    },
    { enableHighAccuracy: true, maximumAge: 5_000, timeout: 30_000 },
  );
  return () => {
    heard.delete(cb);
    if (heard.size || watch === null) return;
    navigator.geolocation.clearWatch(watch);
    watch = null;
  };
}

/** The rider's own position for his map; nothing is sent from here. */
export function useMyPlace(on: boolean): MyPlace | null {
  const [p, setP] = useState<MyPlace | null>(null);
  useEffect(() => (on ? onMyPlace((x) => x && setP(x)) : undefined), [on]);
  return on ? p : null;
}
