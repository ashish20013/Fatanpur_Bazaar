// react-native for the browser harness = react-native-web + small stand-ins for Android-only APIs.
export * from 'react-native-web/dist/index.js';
export const PermissionsAndroid = {
  PERMISSIONS: new Proxy({}, { get: (_t, k) => `android.permission.${String(k)}` }) as Record<string, string>,
  RESULTS: { GRANTED: 'granted', DENIED: 'denied', NEVER_ASK_AGAIN: 'never_ask_again' },
  request: async (): Promise<string> => 'granted',
  requestMultiple: async (perms: string[]): Promise<Record<string, string>> => Object.fromEntries(perms.map((p) => [p, 'granted'])),
  check: async (): Promise<boolean> => true,
};
export const ToastAndroid = { SHORT: 0, LONG: 1, show: (m: string): void => console.log('[toast]', m) };
export const BackHandler = { addEventListener: () => ({ remove: (): void => undefined }), removeEventListener: (): void => undefined, exitApp: (): void => undefined };
export type { GestureResponderEvent, KeyboardTypeOptions, StyleProp, ViewStyle, TextStyle, ImageStyle, ListRenderItem, LayoutChangeEvent } from 'react-native-web';
