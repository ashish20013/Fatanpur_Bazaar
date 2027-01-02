import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules, Platform } from 'react-native';
import { api } from './api';

/**
 * v2 P8c (A43, C151) — the friend's invite code reaching the app, two ways:
 *  1. an invite link opened in the app — https://fatanpurbazaar.com/r/CODE (App Links; needs the app's signing
 *     fingerprint in the panel so the website serves /.well-known/assetlinks.json);
 *  2. an install from that link — Play's Install Referrer carries `ref=CODE`, read once on the first launch.
 * The code waits (30 days, this device only, not secret) until sign-up, where the OTP screen fills it in.
 */
const KEY = 'fb.invite.v1';
const DONE = 'fb.installref.done.v1';
const MAX_AGE_MS = 30 * 86_400_000;
const CODE = /^[A-Z2-9]{6,12}$/;
export type InviteSource = 'LINK' | 'INSTALL';
export type PendingInvite = { code: string; source: InviteSource; at: number };

async function keep(code: string, source: InviteSource): Promise<void> {
  const c = code.toUpperCase();
  if (!CODE.test(c)) return;
  await AsyncStorage.setItem(KEY, JSON.stringify({ code: c, source, at: Date.now() })).catch(() => undefined);
  // the funnel's LINK_OPEN step (the server counts one per address per day)
  await api.post('/referrals/open', { code: c, source: 'APP' }).catch(() => undefined);
}

/** A URL the app was opened with: keeps the code when it is an invite link. */
export async function captureInviteUrl(url: string | null): Promise<boolean> {
  const m = url ? /\/r\/([A-Za-z2-9]{6,12})(?:[/?#]|$)/.exec(url) : null;
  if (!m) return false;
  await keep(m[1]!, 'LINK');
  return true;
}

/** First launch after an install: Play's referrer string, e.g. "utm_source=referral&utm_medium=invite&ref=ABC234". */
export async function captureInstallReferrer(): Promise<void> {
  if (Platform.OS !== 'android') return;
  if (await AsyncStorage.getItem(DONE).catch(() => '1')) return;
  const mod = NativeModules.InstallReferrer as { get?: () => Promise<string | null> } | undefined;
  let ref: string | null = null;
  try {
    ref = mod?.get ? await mod.get() : null;
  } catch {
    ref = null;
  }
  await AsyncStorage.setItem(DONE, '1').catch(() => undefined);
  if (!ref) return;
  let code: string | null = null;
  try {
    code = new URLSearchParams(decodeURIComponent(ref)).get('ref');
  } catch {
    code = /(?:^|&)ref=([A-Za-z2-9]{6,12})/.exec(ref)?.[1] ?? null;
  }
  if (code) await keep(code, 'INSTALL');
}

export async function pendingInvite(): Promise<PendingInvite | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as PendingInvite;
    if (!CODE.test(p.code) || Date.now() - p.at > MAX_AGE_MS) return null;
    return p;
  } catch {
    return null;
  }
}

export async function clearInvite(): Promise<void> {
  await AsyncStorage.removeItem(KEY).catch(() => undefined);
}
