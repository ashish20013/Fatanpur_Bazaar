import { Platform } from 'react-native';
import { bestFix, type DeviceReading } from '@fb/shared-types';
import { clearWatch, watchPosition } from './geo';
import { api } from './api';

/**
 * A52 / MASTER §11.2 — GPS for a delivery pin on Android (Fused provider via services/geo).
 * Several fresh readings (never a cached one), then the best: valid, fresh, smallest accuracy, newest
 * (shared-types `bestFix`, the same rule the API uses). Above the threshold (500 m) it is ignored completely.
 */
export type PinFix = { ok: true; reading: DeviceReading } | { ok: false; reason: 'DENIED' | 'UNAVAILABLE' | 'TIMEOUT' | 'TOO_INACCURATE' | 'STALE' | 'INVALID' | 'NONE'; accuracyM: number | null };

export function acquireFix(p: { readings: number; timeoutMs: number; maxAgeMs: number; thresholdM: number }): Promise<PinFix> {
  return new Promise((resolve) => {
    const got: DeviceReading[] = [];
    let done = false;
    let soon: ReturnType<typeof setTimeout> | undefined;
    let lastErr: 'DENIED' | 'UNAVAILABLE' | 'TIMEOUT' = 'TIMEOUT';
    let id: number | null = null;
    const finish = (): void => {
      if (done) return;
      done = true;
      if (id !== null) clearWatch(id);
      clearTimeout(timer);
      if (soon) clearTimeout(soon);
      if (!got.length) return resolve({ ok: false, reason: lastErr, accuracyM: null });
      const v = bestFix(got, Date.now(), { maxAgeMs: p.maxAgeMs, thresholdM: p.thresholdM });
      if (v.usable) return resolve({ ok: true, reading: { ...v.reading, accuracyM: Math.round(v.reading.accuracyM) } });
      resolve({ ok: false, reason: v.reason, accuracyM: v.bestAccuracyM });
    };
    const timer = setTimeout(finish, p.timeoutMs);
    id = watchPosition(
      (pos) => {
        const accuracyM = pos.coords.accuracy ?? 99_999;
        got.push({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracyM, at: pos.timestamp || Date.now() });
        if (got.length >= p.readings || accuracyM <= 10) finish();
        // a phone that lies still sends nothing more: with a good reading in hand, wait only a little for a better one
        else if (accuracyM <= 50) soon ??= setTimeout(finish, 4_000);
      },
      (e) => {
        const code = (e as { code?: number }).code;
        lastErr = code === 1 ? 'DENIED' : code === 2 ? 'UNAVAILABLE' : 'TIMEOUT';
        if (code === 1) finish();
      },
      // maximumAge 0: a cached reading is never passed off as fresh; distanceFilter 0: every update counts
      { enableHighAccuracy: true, maximumAge: 0, timeout: p.timeoutMs, distanceFilter: 0 },
    );
  });
}

/** DEVICE_FIX to the server. Returns its id, or null when the server would not use it. */
export async function registerFix(r: DeviceReading, purpose: 'ADDRESS' | 'STORE' | 'OTHER' = 'ADDRESS'): Promise<number | null> {
  try {
    const res = await api.post<{ usable: boolean; fixId?: number }>('/location/fixes', {
      lat: r.lat,
      lng: r.lng,
      accuracyM: r.accuracyM,
      capturedAt: Math.round(r.at),
      platform: Platform.OS === 'ios' ? 'IOS' : Platform.OS === 'android' ? 'ANDROID' : 'WEB',
      purpose,
    });
    return res.usable && res.fixId ? res.fixId : null;
  } catch {
    return null;
  }
}
