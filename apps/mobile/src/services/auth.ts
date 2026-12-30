import type { AuthResponse, MeResponse, MfaChallenge, MfaSetup, OtpSendResponse, Role } from '@fb/shared-types';
import { api, setTokens } from './api';
import { getOrCreateDeviceId } from './storage';
import { deactivateDeviceToken } from './fcm';

async function keepSession(res: AuthResponse): Promise<void> {
  await setTokens({ accessToken: res.accessToken, refreshToken: res.refreshToken ?? '' });
  // A11 — what he put in the bag before logging in stays in it
  await api.post('/cart/merge', {}).catch(() => undefined);
}

/** A server from before C292 names only the one role. */
const withRoles = <U extends { role: Role; roles?: Role[] }>(u: U): U & { roles: Role[] } => ({ ...u, roles: u.roles?.length ? u.roles : [u.role] });

/** Thin wrapper over /auth/* — matches apps/api/src/modules/auth/auth.controller.ts exactly. */
export const AuthApi = {
  sendOtp(phone: string, purpose: 'LOGIN' | 'STAFF_LOGIN' = 'LOGIN'): Promise<OtpSendResponse> {
    return api.post<OtpSendResponse>('/auth/otp/send', { phone, purpose });
  },

  async verifyOtp(phone: string, otp: string, name?: string, referralCode?: string, referralSource?: 'LINK' | 'CODE' | 'INSTALL'): Promise<AuthResponse | MfaChallenge> {
    const deviceId = await getOrCreateDeviceId();
    const res = await api.post<AuthResponse | MfaChallenge>('/auth/otp/verify', {
      phone,
      otp,
      name: name || undefined,
      referralCode: referralCode || undefined,
      referralSource: referralCode ? referralSource : undefined,
      deviceId,
      platform: 'ANDROID',
    });
    if ('mfa' in res) return res;
    await keepSession(res);
    return { ...res, user: withRoles(res.user) };
  },

  /** C268 — second step of a staff login; `confirm` when the lock is being set up in the same breath. */
  async passLock(ticket: string, code: string, confirm: boolean): Promise<AuthResponse & { backupCodes?: string[] }> {
    const deviceId = await getOrCreateDeviceId();
    const res = await api.post<AuthResponse & { backupCodes?: string[] }>(confirm ? '/auth/mfa/setup/confirm' : '/auth/mfa/verify', { ticket, code, deviceId, platform: 'ANDROID' });
    await keepSession(res);
    return { ...res, user: withRoles(res.user) };
  },
  lockSetup(ticket: string): Promise<MfaSetup> {
    return api.post<MfaSetup>('/auth/mfa/setup', { ticket });
  },

  async me(): Promise<MeResponse> {
    return withRoles(await api.get<MeResponse>('/auth/me'));
  },

  /** Deactivates this device's FCM token first — a stale token would otherwise keep buzzing. */
  async logout(refreshToken?: string): Promise<void> {
    await deactivateDeviceToken().catch(() => undefined);
    await api.post('/auth/logout', { refreshToken }).catch(() => undefined); // logout must not get "stuck" on a flaky network
    await setTokens(null);
  },
};
