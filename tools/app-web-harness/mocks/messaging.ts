// @react-native-firebase/messaging stand-in: push is not tested in the browser harness.
const api = {
  getToken: async (): Promise<string> => 'web-harness-no-fcm',
  hasPermission: async (): Promise<number> => 0,
  requestPermission: async (): Promise<number> => 0,
  onMessage: (): (() => void) => () => undefined,
  onTokenRefresh: (): (() => void) => () => undefined,
  setBackgroundMessageHandler: (): void => undefined,
};
export default function messaging(): typeof api {
  return api;
}
export const AuthorizationStatus = { NOT_DETERMINED: -1, DENIED: 0, AUTHORIZED: 1, PROVISIONAL: 2 };
