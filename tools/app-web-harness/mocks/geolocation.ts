// @react-native-community/geolocation stand-in: a fixed point near Fatanpur (or "no GPS" when the test sets it).
type Pos = { coords: { latitude: number; longitude: number; accuracy: number; altitude: null; heading: null; speed: null }; timestamp: number };
const w = globalThis as unknown as { __FB_GPS__?: { lat: number; lng: number; accuracy: number } | null };
function fix(): Pos | null {
  const g = w.__FB_GPS__ === undefined ? { lat: 25.742, lng: 81.954, accuracy: 30 } : w.__FB_GPS__;
  return g ? { coords: { latitude: g.lat, longitude: g.lng, accuracy: g.accuracy, altitude: null, heading: null, speed: null }, timestamp: Date.now() } : null;
}
export type GeoPosition = Pos;
export type GeolocationResponse = Pos;
export type GeolocationOptions = Record<string, unknown>;
let last = 0;
const gone = new Set<number>();
const Geolocation = {
  getCurrentPosition(ok: (p: Pos) => void, err?: (e: { code: number; message: string }) => void): void {
    const p = fix();
    setTimeout(() => (p ? ok(p) : err?.({ code: 2, message: 'no gps' })), 50);
  },
  // like a phone: a few readings in a row (the pin flow takes the best of several, A52), then again and again for a rider on the move
  watchPosition(ok: (p: Pos) => void, err?: (e: { code: number; message: string }) => void, o: GeolocationOptions = {}): number {
    const id = ++last;
    const send = (): void => {
      if (gone.has(id)) return;
      const p = fix();
      if (p) ok(p);
      else err?.({ code: 2, message: 'no gps' });
    };
    for (const ms of [50, 150, 250]) setTimeout(send, ms);
    if (o.interval) setInterval(send, 2_000);
    return id;
  },
  clearWatch(id: number): void {
    gone.add(id);
  },
  stopObserving(): void {},
  requestAuthorization(ok?: () => void): void {
    ok?.();
  },
  setRNConfiguration(): void {},
};
export default Geolocation;
