// @react-native-firebase/messaging stand-in (modular API): push is not tested in the browser harness.
type Messaging = { readonly harness: true };
const instance: Messaging = { harness: true };
export const AuthorizationStatus = { NOT_DETERMINED: -1, DENIED: 0, AUTHORIZED: 1, PROVISIONAL: 2 };
export const getMessaging = (): Messaging => instance;
export const getToken = async (_m: Messaging): Promise<string> => 'web-harness-no-fcm';
export const hasPermission = async (_m: Messaging): Promise<number> => AuthorizationStatus.DENIED;
export const requestPermission = async (_m: Messaging): Promise<number> => AuthorizationStatus.DENIED;
export const onMessage = (_m: Messaging, _cb: unknown): (() => void) => () => undefined;
export const onTokenRefresh = (_m: Messaging, _cb: unknown): (() => void) => () => undefined;
export const setBackgroundMessageHandler = (_m: Messaging, _cb: unknown): void => undefined;
export const getApp = (): object => ({});
