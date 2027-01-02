// @react-native-firebase/messaging stand-in (modular API): real push does not exist in a browser;
// a flow can hand the app one: window.__fbPush('fg' | 'open', { notification?, data? }).
type Messaging = { readonly harness: true };
const instance: Messaging = { harness: true };
export const AuthorizationStatus = { NOT_DETERMINED: -1, DENIED: 0, AUTHORIZED: 1, PROVISIONAL: 2 };
export const getMessaging = (): Messaging => instance;
export const getToken = async (_m: Messaging): Promise<string> => 'web-harness-no-fcm';
export const hasPermission = async (_m: Messaging): Promise<number> => AuthorizationStatus.DENIED;
export const requestPermission = async (_m: Messaging): Promise<number> => {
  (globalThis as unknown as { __FB_PHONE__?: { calls: unknown[][] } }).__FB_PHONE__?.calls.push(['requestPermission']);
  return AuthorizationStatus.DENIED;
};
type Cb = (msg: unknown) => void;
const subs: Record<'fg' | 'open', Set<Cb>> = { fg: new Set(), open: new Set() };
const on = (k: 'fg' | 'open', cb: Cb): (() => void) => {
  subs[k].add(cb);
  return () => subs[k].delete(cb);
};
(globalThis as unknown as { __fbPush: (k: 'fg' | 'open', msg: unknown) => void }).__fbPush = (k, msg) => subs[k].forEach((f) => f(msg));
export const onMessage = (_m: Messaging, cb: Cb): (() => void) => on('fg', cb);
export const onNotificationOpenedApp = (_m: Messaging, cb: Cb): (() => void) => on('open', cb);
export const getInitialNotification = async (_m: Messaging): Promise<null> => null;
export const onTokenRefresh = (_m: Messaging, _cb: unknown): (() => void) => () => undefined;
export const setBackgroundMessageHandler = (_m: Messaging, _cb: unknown): void => undefined;
export const getApp = (): object => ({});
