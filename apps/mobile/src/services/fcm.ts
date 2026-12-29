import {
  getInitialNotification,
  onNotificationOpenedApp,
  AuthorizationStatus,
  getMessaging,
  getToken,
  hasPermission,
  onMessage,
  onTokenRefresh,
  requestPermission,
} from '@react-native-firebase/messaging';
import { Platform } from 'react-native';
import { api } from './api';
import { getOrCreateDeviceId, markNotificationAsked, shouldAskNotificationPermission } from './storage';

let lastKnownToken: string | null = null;
let unsubscribeRefresh: (() => void) | null = null;

let asking = false;
/**
 * A25, C258 — from Android 13 nothing is shown until he says yes to the phone's own question. Asked when it means something
 * to him: a partner or staff member in his panel, a customer once he has an order, a ride or a visit to wait for. Android
 * shows the question twice at most; after that only the settings page helps (screen "सूचना और घंटी").
 * @param again he pressed the button himself
 */
export async function askForNotifications(again = false): Promise<boolean> {
  if (Platform.OS !== 'android' || asking) return false;
  asking = true;
  try {
    if (!(await hasNotificationPermission())) {
      if (!again && !(await shouldAskNotificationPermission())) return false;
      await markNotificationAsked();
      const status = await requestPermission(getMessaging());
      if (status !== AuthorizationStatus.AUTHORIZED && status !== AuthorizationStatus.PROVISIONAL) return false;
    }
    await registerDeviceToken();
    return true;
  } catch {
    return false;
  } finally {
    asking = false;
  }
}

export async function hasNotificationPermission(): Promise<boolean> {
  const status = await hasPermission(getMessaging());
  return status === AuthorizationStatus.AUTHORIZED || status === AuthorizationStatus.PROVISIONAL;
}

/** Registers the current FCM token with the backend and keeps it fresh (POST /notifications/device-token). */
export async function registerDeviceToken(): Promise<void> {
  if (Platform.OS !== 'android') return; // this app only ships Android per §10
  try {
    const granted = await hasNotificationPermission();
    if (!granted) return;
    const token = await getToken(getMessaging());
    lastKnownToken = token;
    const deviceId = await getOrCreateDeviceId();
    await api.post('/notifications/device-token', { token, platform: 'ANDROID', deviceId });
    if (!unsubscribeRefresh) {
      unsubscribeRefresh = onTokenRefresh(getMessaging(), async (next) => {
        lastKnownToken = next;
        await api.post('/notifications/device-token', { token: next, platform: 'ANDROID', deviceId }).catch(() => undefined);
      });
    }
  } catch {
    // Push is a nice-to-have, never a hard requirement — the app must keep working without it.
  }
}

/** Called on logout so a stale token does not keep receiving another user's pushes. */
export async function deactivateDeviceToken(): Promise<void> {
  try {
    const token = lastKnownToken ?? (await getToken(getMessaging()).catch(() => null));
    if (token) await api.post('/notifications/device-token/deactivate', { token });
  } finally {
    lastKnownToken = null;
    if (unsubscribeRefresh) {
      unsubscribeRefresh();
      unsubscribeRefresh = null;
    }
  }
}

/** The server sends the website path as data.link. */
const linkOf = (data?: Record<string, unknown>): string | undefined => (typeof data?.link === 'string' ? data.link : undefined);

/** A tap on a push while the app was in the background, or the tap that started the app. */
export function onPushOpened(cb: (link: string) => void): () => void {
  const go = (msg: { data?: Record<string, unknown> } | null): void => {
    const link = linkOf(msg?.data);
    if (link) cb(link);
  };
  void getInitialNotification(getMessaging()).then(go).catch(() => undefined);
  return onNotificationOpenedApp(getMessaging(), go);
}

export interface ForegroundPush {
  title: string;
  body: string;
  link?: string;
  data: Record<string, unknown>;
}
/** The app is open: Android shows nothing. What must ring carries its words in `data` (C258), the rest in `notification`. */
export function onForegroundMessage(cb: (p: ForegroundPush) => void): () => void {
  return onMessage(getMessaging(), async (msg) => {
    const data = msg.data ?? {};
    const text = (k: string): string => (typeof data[k] === 'string' ? data[k] : '');
    cb({ title: msg.notification?.title ?? text('title'), body: msg.notification?.body ?? text('body'), link: linkOf(data), data });
  });
}
