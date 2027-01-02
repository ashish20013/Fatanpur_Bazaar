import { z } from 'zod';
import { emailField } from '../mail/mail.controller';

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
const deviceFields = { deviceId: z.string().max(64).optional(), platform: z.enum(['WEB', 'ANDROID', 'IOS']).default('WEB') };
const newCustomerFields = {
  name: z.string().trim().min(1).max(100).optional(),
  referralCode: z.string().trim().toUpperCase().regex(/^[A-Z2-9]{6,12}$/).optional(),
  /** v2 P8b — how the code arrived: an invite link (`/r/CODE`) or typed by hand */
  referralSource: z.enum(['LINK', 'CODE', 'INSTALL']).optional(),
};
export const OtpVerifySchema = z.object({
  phone,
  /*
   * Six for every customer; up to eight so the Google Play review code can be longer than a real
   * OTP (config/env.ts). Widening the accepted LENGTH weakens nothing on its own — the code is
   * still compared with bcrypt against the one row we issued, and a seven- or eight-digit entry
   * from an ordinary customer simply fails that compare like any other wrong code.
   */
  otp: z.string().trim().regex(/^\d{6,8}$/, 'OTP 6 अंकों का होता है'),
  ...newCustomerFields,
  ...deviceFields,
});
export type OtpVerifyDto = z.infer<typeof OtpVerifySchema>;

// ── C305: login by email, and joining a number and an email in one account ──
const mailCode = z.string().trim().regex(/^\d{6}$/, 'कोड 6 अंकों का होता है');
export const MailSendSchema = z.object({ email: emailField });
/** `canConfirm`: this client knows the MailConfirm answer; older apps never get it */
export const MailVerifySchema = z.object({ email: emailField, otp: mailCode, canConfirm: z.boolean().optional(), ...newCustomerFields, ...deviceFields });
export type MailVerifyDto = z.infer<typeof MailVerifySchema>;
export const LinkMailSchema = z.object({ email: emailField, otp: mailCode });
export const LinkPhoneSendSchema = z.object({ phone });
export const LinkPhoneSchema = z.object({ phone, otp: z.string().trim().regex(/^\d{6,8}$/, 'OTP 6 अंकों का होता है'), ...deviceFields });

/** Six digits from the app, or a paper code (ABCDE-FGHJK). */
const mfaCode = z.string().trim().min(6).max(16);
const ticket = z.string().min(20).max(400);
export const MfaTicketSchema = z.object({ ticket });
export const MfaLoginSchema = z.object({ ticket, code: mfaCode, ...deviceFields });
export const MfaCodeSchema = z.object({ code: mfaCode });

export const RefreshSchema = z.object({
  refreshToken: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  deviceId: z.string().max(64).optional(),
});
/** the number's code, or `fresh`: that number is not his, he wants an account of his own */
export const MailConfirmSchema = z.union([z.object({ ticket: z.string().min(20).max(600), otp: z.string().trim().regex(/^\d{6,8}$/), ...deviceFields }), z.object({ ticket: z.string().min(20).max(600), fresh: z.literal(true), ...newCustomerFields, ...deviceFields })]);
