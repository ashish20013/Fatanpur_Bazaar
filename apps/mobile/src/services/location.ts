import { useSyncExternalStore } from 'react';
import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import { clearWatch, watchPosition, type GeoPosition } from './geo';
import { api } from './api';
import { clearQueuedPings, getQueuedPings, queueLocationPing, type QueuedPing } from './storage';

/**
 * Two small native modules the Android project must add — see android/README.md for the
 * exact Kotlin/Java + manifest snippets. Both are optional at the JS layer: if they are not
 * linked yet (fresh checkout, `react-native init` not run), every call is wrapped so the app
 * degrades to "no persistent notification / assume battery OK" instead of crashing.
 *  - FGLocationService: start/stop a foreground service + its persistent notification
 *    (Android requires this for background location — BUILD_PROMPT §10, LIVE_TRACKING).
 *  - DeviceBattery: reads the OS battery level (RN core ships no battery API).
 */
const { FGLocationService, DeviceBattery } = NativeModules as {
  /**
   * ⚠️ Both methods are promise-returning and take NO arguments — see
   * android/app/src/main/java/com/fatanpurbazaar/app/FGLocationServiceModule.kt. The notification's
   * own title and text live in FGLocationService.kt, in Hindi, where Android needs them.
   *
   * This was declared as `start(title, text)` and called with two strings, which Android refused
   * with "FGLocationService.start got 4 arguments, expected 2" — a red crash screen the moment a
   * rider pressed Accept, which is the single action the whole delivery side depends on. A
   * synchronous try/catch could not have caught it either, because the failure comes back as a
   * rejected promise.
   */
  FGLocationService?: { start: () => Promise<boolean>; stop: () => Promise<boolean> };
  /**
   * ⚠️ The native method is `getLevel` and answers 0–100, or -1 when Android will not say
   * (DeviceBatteryModule.kt). This was declared as `getBatteryLevel`, which does not exist — so
   * the call threw, the catch below swallowed it, and the battery saver never once engaged. A
   * rider on 8% kept getting high-accuracy GPS every 15 seconds until the phone died mid-round.
   */
  DeviceBattery?: { getLevel: () => Promise<number> };
};

const NORMAL_INTERVAL_MS = 15_000;
const LOW_BATTERY_INTERVAL_MS = 30_000;
const LOW_BATTERY_PERCENT = 15; // the native module answers 0–100
const BATTERY_CHECK_MS = 30_000;

export async function requestLocationPermission(why = 'ग्राहक को लाइव लोकेशन दिखाने के लिए यह ज़रूरी है'): Promise<boolean> {
  // Android asks here (own Hindi text). Elsewhere (the browser harness; iOS later) the geolocation call itself
  // asks/fails — and a failure is handled there (map by hand), so do not refuse up front.
  if (Platform.OS !== 'android') return true;
  const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION, {
    title: 'लोकेशन की अनुमति',
    message: why,
    buttonPositive: 'ठीक है',
    buttonNegative: 'मना करें',
  });
  return result === PermissionsAndroid.RESULTS.GRANTED;
}

type State = { on: boolean; blocked: boolean; lowBattery: boolean; here: { lat: number; lng: number } | null };

/**
 * Rider-side half of A19, C246: one GPS watch, however many jobs are on (two orders in the bag, a ride, a medicine parcel).
 * The server says how many jobs need him and who sees the point; the screens only call sync() when a job starts or ends.
 * A foreground service keeps it going while he looks at his own maps app or the phone is in his pocket.
 */
class LocationTrackerImpl {
  private watchId: number | null = null;
  private wanted = false;
  private intervalMs = NORMAL_INTERVAL_MS;
  private highAccuracy = true;
  private batteryTimer: ReturnType<typeof setInterval> | null = null;
  private flushing = false;
  private syncing: Promise<void> | null = null;
  private state: State = { on: false, blocked: false, lowBattery: false, here: null };
  private readonly listeners = new Set<() => void>();

  readonly snapshot = (): State => this.state;
  readonly subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  };
  private set(x: Partial<State>): void {
    this.state = { ...this.state, ...x };
    this.listeners.forEach((cb) => cb());
  }

  /** Asks the server whether any job of his is on, and starts or stops accordingly. Never throws: a job must not fail over a map. */
  sync(): Promise<void> {
    this.syncing ??= this.look().finally(() => {
      this.syncing = null;
    });
    return this.syncing;
  }
  private async look(): Promise<void> {
    const r = await api.get<{ active: number }>('/rider/position').catch(() => null);
    if (!r) return; // no network: whatever runs, runs on
    if (r.active > 0) await this.start();
    else await this.stop();
  }

  private async start(): Promise<void> {
    if (this.watchId !== null) return;
    this.wanted = true;
    if (!(await requestLocationPermission().catch(() => false))) return this.set({ blocked: true });
    if (!this.wanted) return;
    // Native module missing in this build, or the service refused to start → location still
    // works, just without the persistent notification. Never let it take down the screen.
    await FGLocationService?.start().catch(() => undefined);
    await this.checkBattery();
    this.beginWatch();
    this.set({ on: true, blocked: false });
    this.batteryTimer = setInterval(() => void this.checkBattery(), BATTERY_CHECK_MS);
    void this.flushQueue();
  }

  /** Clears the watch AND the service. Also called on logout. */
  async stop(): Promise<void> {
    this.wanted = false;
    if (this.watchId !== null) clearWatch(this.watchId);
    this.watchId = null;
    if (this.batteryTimer) clearInterval(this.batteryTimer);
    this.batteryTimer = null;
    if (this.state.on || this.state.blocked) this.set({ on: false, blocked: false, here: null });
    await FGLocationService?.stop().catch(() => undefined);
  }

  private beginWatch(): void {
    this.watchId = watchPosition(
      (pos) => void this.handlePosition(pos),
      () => undefined, // transient GPS errors are common in rural coverage — the next tick retries
      { enableHighAccuracy: this.highAccuracy, distanceFilter: 0, interval: this.intervalMs, fastestInterval: this.intervalMs },
    );
  }

  private async checkBattery(): Promise<void> {
    let level: number | null = null;
    try {
      const raw = await DeviceBattery?.getLevel();
      // -1 means Android did not answer; that is "unknown", not "empty".
      level = raw === undefined || raw < 0 ? null : raw;
    } catch {
      level = null; // module not linked — assume fine rather than needlessly degrading accuracy
    }
    const nowLow = level !== null && level < LOW_BATTERY_PERCENT;
    if (nowLow === this.state.lowBattery) return;
    this.intervalMs = nowLow ? LOW_BATTERY_INTERVAL_MS : NORMAL_INTERVAL_MS;
    this.highAccuracy = !nowLow;
    this.set({ lowBattery: nowLow });
    if (this.watchId !== null) {
      clearWatch(this.watchId);
      this.beginWatch();
    }
  }

  private async handlePosition(pos: GeoPosition): Promise<void> {
    if (!this.wanted) return;
    const p: QueuedPing = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy ?? undefined, speed: pos.coords.speed ?? undefined, ts: Date.now() };
    this.set({ here: { lat: p.lat, lng: p.lng } });
    try {
      const r = await api.post<{ active: number }>('/rider/position', p);
      if (r.active === 0) await this.stop(); // the last job ended on another screen, or was taken from him
      else void this.flushQueue(); // a previously-queued point can now go out too
    } catch {
      await queueLocationPing(p); // for the record of the trip; an old point is never shown as live
    }
  }

  private async flushQueue(): Promise<void> {
    if (this.flushing) return;
    this.flushing = true;
    try {
      const queued = await getQueuedPings();
      if (!queued.length) return;
      for (const p of queued) await api.post('/rider/position', p);
      await clearQueuedPings();
    } catch {
      // still offline — the remaining queue (capped at 20 by queueLocationPing) is retried with the next point
    } finally {
      this.flushing = false;
    }
  }
}

export const LocationTracker = new LocationTrackerImpl();
export const useTracker = (): State => useSyncExternalStore(LocationTracker.subscribe, LocationTracker.snapshot);
