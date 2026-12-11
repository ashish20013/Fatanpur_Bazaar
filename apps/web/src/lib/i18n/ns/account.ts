import type { Widen } from '../widen';

const hi = {
  title: 'मेरा खाता',
  profile: 'प्रोफ़ाइल',
  addresses: 'मेरे पते',
  wallet: 'वॉलेट',
  prescriptions: 'पर्चियाँ',
  notifications: 'सूचनाएं',
  referral: 'दोस्तों को बुलाएं',
  referralCode: 'आपका रेफरल कोड',
  balance: 'वॉलेट में',
  sessions: 'लॉगिन डिवाइस',
};

const en: Widen<typeof hi> = {
  title: 'My account',
  profile: 'Profile',
  addresses: 'My addresses',
  wallet: 'Wallet',
  prescriptions: 'Prescriptions',
  notifications: 'Notifications',
  referral: 'Invite friends',
  referralCode: 'Your referral code',
  balance: 'Wallet balance',
  sessions: 'Logged-in devices',
};

export const account = { hi, en };
