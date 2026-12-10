import Geolocation, { type GeolocationOptions, type GeolocationResponse } from '@react-native-community/geolocation';

/**
 * The one place the app talks to the phone's GPS (MASTER §11.2).
 *
 * React Native 0.82+ runs only on the New Architecture, and the old `react-native-geolocation-service`
 * never moved to it (no release since 2022). `@react-native-community/geolocation` is a TurboModule and
 * on Android can use Google's Fused provider — the same source the old library used — so readings
 * behave as before: accuracy in metres, a timestamp, and nothing cached passed off as fresh.
 *
 * Every screen imports from here instead of the library, so a later swap touches one file.
 */

export type GeoPosition = GeolocationResponse;
export type GeoOptions = GeolocationOptions;

let configured = false;
function configure(): void {
  if (configured) return;
  configured = true;
  Geolocation.setRNConfiguration({
    // Screens ask for permission themselves, with their own Hindi explanation (PermissionsAndroid).
    skipPermissionRequests: true,
    authorizationLevel: 'whenInUse',
    // Google Play services' Fused provider; falls back to Android's own if Play services is missing.
    locationProvider: 'playServices',
  });
}

export function getCurrentPosition(
  ok: (pos: GeoPosition) => void,
  fail: (err: unknown) => void,
  options: GeoOptions,
): void {
  configure();
  Geolocation.getCurrentPosition(ok, fail, options);
}

export function watchPosition(ok: (pos: GeoPosition) => void, fail: (err: unknown) => void, options: GeoOptions): number {
  configure();
  return Geolocation.watchPosition(ok, fail, options);
}

export function clearWatch(id: number): void {
  Geolocation.clearWatch(id);
}
