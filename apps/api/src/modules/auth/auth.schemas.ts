import { z } from 'zod';

const phone = z.string().trim().regex(/^[6-9]\d{9}$/, 'मोबाइल नंबर 10 अंकों का होना चाहिए');

export const OtpSendSchema = z.object({
  phone,
  purpose: z.enum(['LOGIN', 'STAFF_LOGIN']).default('LOGIN'),
});
export type OtpSendDto = z.infer<typeof OtpSendSchema>;

/**
 * ⚠️ There is deliberately NO `role` field. z.object() strips unknown keys, so
 * { role: 'ADMIN' } never reaches the service (ROLE_PERMISSION_MATRIX §0, layer 2).
 */
export const OtpVerifySchema = z.object({
  phone,
  /*
   * Six for every customer; up to eight so the Google Play review code can be longer than a real
   * OTP (config/env.ts). Widening the accepted LENGTH weakens nothing on its own — the code is
   * still compared with bcrypt against the one row we issued, and a seven- or eight-digit entry
   * from an ordinary customer simply fails that compare like any other wrong code.
   */
  otp: z.string().trim().regex(/^\d{6,8}$/, 'OTP 6 अंकों का होता है'),
  name: z.string().trim().min(1).max(100).optional(),
  referralCode: z.string().trim().toUpperCase().regex(/^[A-Z2-9]{6,12}$/).optional(),
  /** v2 P8b — how the code arrived: an invite link (`/r/CODE`) or typed by hand */
  referralSource: z.enum(['LINK', 'CODE', 'INSTALL']).optional(),
  deviceId: z.string().max(64).optional(),
  platform: z.enum(['WEB', 'ANDROID', 'IOS']).default('WEB'),
});
export type OtpVerifyDto = z.infer<typeof OtpVerifySchema>;

/** Six digits from the app, or a paper code (ABCDE-FGHJK). */
const mfaCode = z.string().trim().min(6).max(16);
const ticket = z.string().min(20).max(400);
const device = { deviceId: z.string().max(64).optional(), platform: z.enum(['WEB', 'ANDROID', 'IOS']).default('WEB') };
export const MfaTicketSchema = z.object({ ticket });
export const MfaLoginSchema = z.object({ ticket, code: mfaCode, ...device });
export const MfaCodeSchema = z.object({ code: mfaCode });

export const RefreshSchema = z.object({
  refreshToken: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  deviceId: z.string().max(64).optional(),
});
