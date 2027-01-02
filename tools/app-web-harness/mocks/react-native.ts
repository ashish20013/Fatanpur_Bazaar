// react-native for the browser harness = react-native-web + small stand-ins for Android-only APIs.
export * from 'react-native-web/dist/index.js';
import { createElement, useEffect, useRef, type ReactElement } from 'react';
import { DeviceEventEmitter, NativeModules as WebNativeModules, View } from 'react-native-web/dist/index.js';
// The phone's speech recognition: a flow sets globalThis.__FB_SPEECH__ to the words, or to { code } for a problem.
type Phone = { status: Record<string, unknown>; launch: unknown; calls: unknown[][] };
/** C258 — the phone's own ringing: a flow sets what the phone allows and what was tapped, and reads what the app asked for. */
const phone = (): Phone => ((globalThis as { __FB_PHONE__?: Phone }).__FB_PHONE__ ??= { status: { allowed: true, calls: true, orders: true, fullScreen: true, battery: true, silent: false, maker: 'Google', android: 34 }, launch: null, calls: [] });
const asked = (name: string) => async (...a: unknown[]): Promise<boolean> => {
  phone().calls.push([name, ...a]);
  return true;
};
export const NativeModules = {
  ...WebNativeModules,
  OrderAlert: {
    ...Object.fromEntries(['createChannels', 'openSettings', 'showIncoming', 'showCall', 'endCall', 'cancel', 'cancelOne', 'testHere', 'startRinging', 'stopRinging'].map((n) => [n, asked(n)])),
    status: async (): Promise<unknown> => phone().status,
    takeLaunch: async (): Promise<unknown> => {
      const l = phone().launch;
      phone().launch = null;
      return l;
    },
  },
  // C304 — __FB_COPIED__ = { at, text }: what was copied on the phone; an SMS is played with DeviceEventEmitter 'otp.sms'
  FbOtp: {
    listen: async (): Promise<boolean> => true,
    stop: (): void => undefined,
    copiedSince: async (since: number): Promise<string | null> => {
      const c = (globalThis as { __FB_COPIED__?: { at: number; text: string } }).__FB_COPIED__;
      return c && c.at > since ? c.text : null;
    },
  },
  // v2 P11c — what the app says is kept in __FB_SAID__; __FB_VOICE__ = 'NONE' plays a phone without a Hindi voice
  FbVoice: {
    say: async (text: string): Promise<string> => {
      const g = globalThis as { __FB_SAID__?: string[]; __FB_VOICE__?: string };
      (g.__FB_SAID__ ??= []).push(text);
      if (g.__FB_VOICE__) return g.__FB_VOICE__;
      await new Promise((r) => setTimeout(r, 300));
      return 'DONE';
    },
    stop: (): void => undefined,
  },
  // v2 P11e — __FB_READ__ = lines with boxes, or { code: 'WAIT' }; unset = nothing readable
  FbReader: {
    read: async (): Promise<unknown> => {
      const v = (globalThis as { __FB_READ__?: unknown }).__FB_READ__ ?? [];
      if (!Array.isArray(v)) throw v;
      return v;
    },
  },
  FbSpeech: {
    available: async (): Promise<boolean> => (globalThis as { __FB_SPEECH__?: unknown }).__FB_SPEECH__ !== undefined,
    start: async (): Promise<string> => {
      await new Promise((r) => setTimeout(r, 400)); // nobody answers in no time; the "speak now" text must be there to see
      const s = (globalThis as { __FB_SPEECH__?: string | { code: string } }).__FB_SPEECH__;
      await new Promise((r) => setTimeout(r, 400));
      if (typeof s === 'string') return s;
      throw s;
    },
    stop: (): void => undefined,
    cancel: (): void => undefined,
  },
};
(globalThis as unknown as { __fbSms: (text: string) => void }).__fbSms = (text) => DeviceEventEmitter.emit('otp.sms', text);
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
// react-native-web's Alert.alert does nothing — confirmations would silently never run. Stand-in:
// a browser confirm(); OK presses the last (destructive) button, Cancel the "cancel" one.
type AlertButton = { text?: string; style?: string; onPress?: () => void };
export const Alert = {
  alert: (title: string, message?: string, buttons?: AlertButton[]): void => {
    if (!buttons || buttons.length === 0) return void window.alert([title, message].filter(Boolean).join('\n'));
    const ok = window.confirm([title, message].filter(Boolean).join('\n'));
    const pick = ok ? buttons[buttons.length - 1] : buttons.find((b) => b.style === 'cancel');
    pick?.onPress?.();
  },
};
// C310 — a browser has no pull-to-refresh: __fbPull() does it on the page that is seen; false = that page has none (or it sleeps).
type PullProps = { enabled?: boolean; refreshing: boolean; onRefresh?: () => void; colors?: unknown };
const pulls = new Set<{ box: { current: HTMLElement | null }; props: PullProps }>();
export function RefreshControl({ enabled, refreshing, onRefresh, colors: _c, ...rest }: PullProps): ReactElement {
  const box = useRef<HTMLElement | null>(null);
  const me = useRef({ box, props: { enabled, refreshing, onRefresh } });
  me.current.props = { enabled, refreshing, onRefresh };
  useEffect(() => {
    const m = me.current;
    pulls.add(m);
    return () => void pulls.delete(m);
  }, []);
  return createElement(View, { ...rest, ref: box } as never);
}
const seen = (): PullProps | undefined =>
  [...pulls].filter(({ box: { current: el }, props }) => {
    const r = el?.getBoundingClientRect();
    return props.enabled !== false && r && r.height > 0 && el!.contains(document.elementFromPoint(r.x + r.width / 2, Math.min(r.y + r.height / 2, innerHeight - 90)));
  })[0]?.props;
Object.assign(globalThis, { __fbPull: (): boolean => { const p = seen(); p?.onRefresh?.(); return Boolean(p); }, __fbPulling: (): boolean => Boolean(seen()?.refreshing) });
