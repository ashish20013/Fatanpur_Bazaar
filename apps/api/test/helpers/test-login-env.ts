/**
 * Imported FIRST by test-login.spec.ts so these exist before src/config/env.ts validates at import.
 * The test app's origins are localhost, which env.ts accepts as a staging/local host.
 */
export const TEST_LOGIN = { phones: ['6000000101', '6000000102'], otp: '48261937' } as const;
process.env.TEST_LOGIN_PHONES = TEST_LOGIN.phones.join(',');
process.env.TEST_LOGIN_OTP = TEST_LOGIN.otp;
process.env.TEST_LOGIN_UNTIL = '2099-12-31';
