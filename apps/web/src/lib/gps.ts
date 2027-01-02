import { call, type GeoFix } from './client';

/**
 * A52 / MASTER §11.2 — GPS for a delivery pin. watchPosition (high accuracy, never cached) for up to `readings`
 * fresh readings or `timeoutMs`, then the best one: valid, fresh, smallest accuracy radius, newest.
 * Above `thresholdM` (500 m) the reading is IGNORED completely — not even a suggestion (§11.4).
 * Same rule as shared-types `bestFix` (kept local so the home bundle does not pull shared-types).
 */
export interface FixPolicyClient {
  readings: number;
  timeoutMs: number;
  maxAgeMs: number;
  thresholdM: number;
}
export type AcquireResult =
  | { ok: true; fix: GeoFix & { at: number } }
  | { ok: false; reason: 'UNSUPPORTED' | 'DENIED' | 'UNAVAILABLE' | 'TIMEOUT' | 'TOO_INACCURATE' | 'STALE'; accuracyM: number | null };

export function acquireFix(p: FixPolicyClient): Promise<AcquireResult> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return Promise.resolve({ ok: false, reason: 'UNSUPPORTED', accuracyM: null });
  return new Promise((resolve) => {
    const got: { lat: number; lng: number; accuracyM: number; at: number }[] = [];
    let done = false;
    let soon: ReturnType<typeof setTimeout> | undefined;
    let lastErr: 'DENIED' | 'UNAVAILABLE' | 'TIMEOUT' = 'TIMEOUT';
    const finish = (): void => {
      if (done) return;
      done = true;
      navigator.geolocation.clearWatch(id);
      clearTimeout(timer);
      if (soon) clearTimeout(soon);
      const now = Date.now();
      const ok = got.filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lng) && r.accuracyM >= 0 && r.at <= now + 60_000);
      if (!ok.length) return resolve({ ok: false, reason: lastErr, accuracyM: null });
      const fresh = ok.filter((r) => now - r.at <= p.maxAgeMs);
      if (!fresh.length) return resolve({ ok: false, reason: 'STALE', accuracyM: null });
      const best = [...fresh].sort((a, b) => a.accuracyM - b.accuracyM || b.at - a.at)[0];
      if (best.accuracyM > p.thresholdM) return resolve({ ok: false, reason: 'TOO_INACCURATE', accuracyM: Math.round(best.accuracyM) });
      resolve({ ok: true, fix: { lat: best.lat, lng: best.lng, accuracyM: Math.round(best.accuracyM), at: best.at } });
    };
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        got.push({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracyM: pos.coords.accuracy ?? 99_999, at: pos.timestamp || Date.now() });
        // enough readings, or one already very good → stop early (saves battery and the customer's time)
        if (got.length >= p.readings || (pos.coords.accuracy ?? 99_999) <= 10) finish();
        // a phone or laptop that lies still sends nothing more: with a good reading in hand, wait only a little for a better one
        else if ((pos.coords.accuracy ?? 99_999) <= 50) soon ??= setTimeout(finish, 4_000);
      },
      (e) => {
        lastErr = e.code === 1 ? 'DENIED' : e.code === 2 ? 'UNAVAILABLE' : 'TIMEOUT';
        if (e.code === 1) finish();
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: p.timeoutMs },
    );
    const timer = setTimeout(finish, p.timeoutMs);
  });
}

/** Send the chosen reading to the server (DEVICE_FIX). Returns its id, or null when the server would not use it. */
export async function registerFix(f: GeoFix & { at: number }, purpose: 'ADDRESS' | 'STORE' | 'OTHER' = 'ADDRESS'): Promise<number | null> {
  try {
    const r = await call<{ usable: boolean; fixId?: number }>('/location/fixes', { method: 'POST', body: { lat: f.lat, lng: f.lng, accuracyM: f.accuracyM, capturedAt: Math.round(f.at), platform: 'WEB', purpose } });
    return r.usable && r.fixId ? r.fixId : null;
  } catch {
    return null;
  }
}
