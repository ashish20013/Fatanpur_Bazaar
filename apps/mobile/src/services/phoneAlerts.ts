import { NativeModules } from 'react-native';

/** What on this phone can keep it from ringing (OrderAlertModule.status). */
export interface PhoneStatus {
  /** notifications of the app at all */
  allowed: boolean;
  calls: boolean;
  orders: boolean;
  /** may open over the lock screen (Android 14+ asks for it separately) */
  fullScreen: boolean;
  /** left out of battery saving */
  battery: boolean;
  /** the ring volume is at zero, or the phone is on vibrate / silent */
  silent: boolean;
  maker: string;
  android: number;
}
export type SettingsPage = 'notifications' | 'calls' | 'orders' | 'fullScreen' | 'battery' | 'silent' | 'app';

/** SHOW = Android opened the app over the lock screen by itself; the others are buttons he pressed. */
export interface Launch {
  action: 'SHOW' | 'OPEN' | 'ACCEPT' | 'ANSWER';
  callId: string | null;
  tag: string | null;
  title: string | null;
  body: string | null;
  /** the push's own fields, JSON */
  data: string | null;
}

/** PhoneAlerts.kt — the ringing that works without JavaScript. Missing in an older build. */
export const phone = NativeModules.OrderAlert as
  | {
      createChannels: () => Promise<boolean>;
      status: () => Promise<PhoneStatus>;
      openSettings: (page: SettingsPage) => Promise<boolean>;
      takeLaunch: () => Promise<Launch | null>;
      showIncoming: (p: { tag: string; title: string; body: string; ringSec: number; sound: boolean; takeable: boolean; data: string }) => Promise<boolean>;
      showCall: (id: string, name: string, body: string, ringSec: number) => Promise<boolean>;
      endCall: () => Promise<boolean>;
      cancel: () => Promise<boolean>;
      cancelOne: (tag: string) => Promise<boolean>;
      testHere: (what: 'ORDER' | 'CALL', delaySec: number) => Promise<boolean>;
      startRinging: (loop: boolean, vibrate: boolean) => Promise<boolean>;
      stopRinging: () => Promise<boolean>;
    }
  | undefined;

/** A native call whose failure must never reach the screen it helps. */
export const quietly = (p: Promise<unknown> | undefined): void => void p?.catch(() => undefined);

/** a ring that he set off himself on the "सूचना और घंटी" page */
export const isTest = (id: unknown): boolean => typeof id === 'string' && id.startsWith('test-');

type Open = () => void;
let opener: Open | null = null;
/** The page is one sheet over the whole app, so every role's menu can open it. */
export const openRingSetup = (): void => opener?.();
export function onRingSetup(f: Open): () => void {
  opener = f;
  return () => {
    if (opener === f) opener = null;
  };
}
