import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, type AppStateStatus } from 'react-native';
import type { AuthResponse, MailConfirm, MeResponse, MfaChallenge, Role } from '@fb/shared-types';
import { getWorkRole, setStaffMode, setWorkRole } from '../services/storage';
import { expectOtp } from '../services/otpFill';
import { AuthApi } from '../services/auth';
import { actingRole, api, onUnauthorized, restoreTokens, setActingRole } from '../services/api';
import { connectSocket, disconnectSocket, rejoinSocket } from '../services/socket';
import { deactivateDeviceToken, registerDeviceToken } from '../services/fcm';

type Status = 'loading' | 'authenticated' | 'unauthenticated';

export interface VerifyResult {
  user: MeResponse;
  /** True when the server created the account on this very verify (A3 step 7). */
  isNewUser: boolean;
}

interface AuthContextValue {
  status: Status;
  user: MeResponse | null;
  /**
   * The server created this account on the login that just happened, so there is no address on
   * file yet and the shop should offer to take one.
   *
   * ⚠️ It lives HERE, not in the OTP screen, because the whole navigator is replaced the moment
   * the status flips to 'authenticated' (RootNavigator swaps the guest stack for RoleNavigator).
   * The OTP screen is gone before it could navigate anywhere; this provider is above all of it
   * and survives, so the customer stack can read the flag when it mounts.
   */
  justRegistered: boolean;
  clearJustRegistered: () => void;
  /** A2 send OTP. Throws ApiError on failure — the screen shows `messageHi` directly. */
  sendOtp: (phone: string, purpose?: 'LOGIN' | 'STAFF_LOGIN') => Promise<{ expiresIn: number; resendAfter: number }>;
  verifyOtp: (phone: string, otp: string, name?: string, referralCode?: string, referralSource?: 'LINK' | 'CODE' | 'INSTALL') => Promise<VerifyResult | MfaChallenge>;
  sendMail: (email: string) => Promise<{ expiresIn: number; resendAfter: number }>;
  verifyMail: (email: string, otp: string, referralCode?: string, referralSource?: 'LINK' | 'CODE' | 'INSTALL') => Promise<VerifyResult | MfaChallenge | MailConfirm>;
  /** C315 — the answer to MailConfirm */
  confirmMail: (ticket: string, answer: { otp: string } | { fresh: true }) => Promise<VerifyResult | MfaChallenge>;
  /** Adds a proved number. True when that number already had an account and he is in it now. */
  linkPhone: (phone: string, otp: string) => Promise<boolean>;
  /** C268 — staff with the second lock: the code from the authenticator app. Not logged in until `enter` is called. */
  passLock: (challenge: MfaChallenge, code: string) => Promise<{ backupCodes?: string[]; enter: () => Promise<VerifyResult> }>;
  logout: () => Promise<void>;
  /** C292 — open another of his kinds of work. Throws when the server does not answer or he no longer holds it. */
  workAs: (role: Role) => Promise<void>;
  /** Re-pulls /auth/me — used on resume and after anything that could change role/permissions. */
  refreshMe: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [status, setStatus] = useState<Status>('loading');
  const [user, setUser] = useState<MeResponse | null>(null);
  const [justRegistered, setJustRegistered] = useState(false);
  const bootstrapped = useRef(false);

  const loadMe = useCallback(async (): Promise<boolean> => {
    try {
      const me = await AuthApi.me();
      setUser(me);
      setStatus('authenticated');
      connectSocket();
      void registerDeviceToken();
      return true;
    } catch {
      setUser(null);
      setStatus('unauthenticated');
      disconnectSocket();
      return false;
    }
  }, []);

  useEffect(() => {
    if (bootstrapped.current) return;
    bootstrapped.current = true;
    void (async () => {
      const hadTokens = await restoreTokens();
      setActingRole(await getWorkRole());
      // A5 non-negotiable: role is ALWAYS re-verified against the server on cold start —
      // never trusted from anything cached locally.
      if (hadTokens) await loadMe();
      else setStatus('unauthenticated');
    })();
  }, [loadMe]);

  useEffect(() => {
    // A refresh-token reuse/expiry anywhere in the app funnels through this listener.
    return onUnauthorized((why) => {
      if (why) Alert.alert(why);
      setUser(null);
      setStatus('unauthenticated');
      disconnectSocket();
    });
  }, []);

  // v2 P6a-2 — "online" while the app is open: the socket says so, and a small ping every 45 s covers the
  // moments the socket cannot connect (weak network). Stops in the background and when logged out.
  useEffect(() => {
    if (status !== 'authenticated') return;
    const ping = (): void => {
      if (AppState.currentState === 'active') void api.post('/presence/ping', {}).catch(() => undefined);
    };
    ping();
    const timer = setInterval(ping, 45_000);
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') ping();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [status]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next: AppStateStatus) => {
      if (next === 'active' && status === 'authenticated') void loadMe();
    });
    return () => sub.remove();
  }, [status, loadMe]);

  const sendOtp = useCallback(async (phone: string, purpose: 'LOGIN' | 'STAFF_LOGIN' = 'LOGIN') => {
    await expectOtp();
    return AuthApi.sendOtp(phone, purpose);
  }, []);

  const enter = useCallback(async (res: AuthResponse): Promise<VerifyResult> => {
    // Provisional: everything /auth/me adds is either cosmetic (referral code) or permission
    // data that only staff screens read, and those re-read it on mount.
    const provisional: MeResponse = {
      ...res.user,
      permissions: [],
      referralCode: null,
      phoneVerified: Boolean(res.user.phone),
      email: null,
      isGlobalAdmin: false,
    };
    setUser(provisional);
    setStatus('authenticated');
    connectSocket();
    void registerDeviceToken();

    // Best-effort, in this order: the real profile, then the guest cart merge. Neither may throw.
    setJustRegistered(res.isNewUser);
    const me = await AuthApi.me().catch(() => null);
    if (me) setUser(me);
    return { user: me ?? provisional, isNewUser: res.isNewUser };
  }, []);

  /**
   * OTP → session. Returns the signed-in user, and `isNewUser` so the screen can send a
   * first-time customer to fill in their address instead of dropping them on the shop.
   *
   * ⚠️ THE ONE RULE HERE: once `/auth/otp/verify` succeeds the person IS logged in — the OTP row
   * is consumed and cannot be used again. So nothing after that point may be allowed to throw.
   *
   * It used to `await AuthApi.me()` straight afterwards and let a failure reject the whole call.
   * On a slow 3G moment that left the customer staring at the OTP screen with an error, their
   * code already spent: pressing the button again answered "OTP गलत है। 0 कोशिश बची हैं।", and the
   * only way out was to wait out the 60-second resend or kill the app (after which they were, of
   * course, already logged in). That is the "after entering the OTP nothing happens" bug.
   *
   * Now the verify response itself puts us in the authenticated state — the role in it comes from
   * the same server as /auth/me, so it is no less trustworthy — and the fuller profile is fetched
   * afterwards, best-effort. If that fetch fails the person is in the shop with a provisional
   * profile and the next resume refreshes it.
   */
  const verifyOtp = useCallback(async (phone: string, otp: string, name?: string, referralCode?: string, referralSource?: 'LINK' | 'CODE' | 'INSTALL'): Promise<VerifyResult | MfaChallenge> => {
    const res = await AuthApi.verifyOtp(phone, otp, name, referralCode, referralSource);
    return 'mfa' in res ? res : enter(res);
  }, [enter]);

  const sendMail = useCallback(async (email: string) => {
    await expectOtp(); // for the code copied in the mail app
    return AuthApi.sendMail(email);
  }, []);
  const verifyMail = useCallback(async (email: string, otp: string, referralCode?: string, referralSource?: 'LINK' | 'CODE' | 'INSTALL'): Promise<VerifyResult | MfaChallenge | MailConfirm> => {
    const res = await AuthApi.verifyMail(email, otp, referralCode, referralSource);
    return 'mfa' in res || 'confirm' in res ? res : enter(res);
  }, [enter]);
  const confirmMail = useCallback(async (ticket: string, answer: { otp: string } | { fresh: true }): Promise<VerifyResult | MfaChallenge> => {
    const res = await AuthApi.confirmMail(ticket, answer);
    return 'mfa' in res ? res : enter(res);
  }, [enter]);
  const linkPhone = useCallback(async (phone: string, otp: string): Promise<boolean> => {
    const res = await AuthApi.linkPhone(phone, otp);
    if (res.switched) {
      disconnectSocket();
      await enter({ ...res, isNewUser: false });
    } else await loadMe();
    return res.switched;
  }, [enter, loadMe]);

  const passLock = useCallback(async (challenge: MfaChallenge, code: string) => {
    const res = await AuthApi.passLock(challenge.ticket, code, challenge.mfa === 'SETUP');
    return { backupCodes: res.backupCodes, enter: () => enter(res) };
  }, [enter]);
  const workAs = useCallback(async (role: Role) => {
    const before = actingRole();
    setActingRole(role);
    let me: MeResponse;
    try {
      me = await AuthApi.me();
    } catch (e) {
      setActingRole(before);
      throw e;
    }
    // taken from him meanwhile: the server answers with his main role, and that is where he goes
    await setWorkRole(me.role);
    await setStaffMode('staff');
    setActingRole(me.role);
    setUser(me);
    rejoinSocket();
  }, []);

  const logout = useCallback(async () => {
    // first, while the session still counts: this phone must not ring for him any more
    await deactivateDeviceToken().catch(() => undefined);
    await AuthApi.logout();
    setUser(null);
    setStatus('unauthenticated');
    setJustRegistered(false);
    disconnectSocket();
    // ⚠️ Forget which side of the app was in use. The shop's phone is shared — a rider logging
    // in after the owner must not be dropped into whatever the owner last had open.
    await setStaffMode(null);
    await setWorkRole(null);
    setActingRole(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      justRegistered,
      clearJustRegistered: () => setJustRegistered(false),
      sendOtp,
      verifyOtp,
      sendMail,
      verifyMail,
      confirmMail,
      linkPhone,
      passLock,
      logout,
      workAs,
      refreshMe: () => loadMe().then(() => undefined),
    }),
    [status, user, justRegistered, sendOtp, verifyOtp, sendMail, verifyMail, confirmMail, linkPhone, passLock, logout, workAs, loadMe],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
