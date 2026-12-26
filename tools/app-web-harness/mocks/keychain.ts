// Browser stand-in for react-native-keychain: in-memory only (tests start logged out every run).
let store: { username: string; password: string } | null = null;
export const ACCESSIBLE = { WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'x', AFTER_FIRST_UNLOCK: 'y' };
export const SECURITY_LEVEL = { ANY: 'any' };
export async function setGenericPassword(username: string, password: string): Promise<boolean> {
  store = { username, password };
  return true;
}
export async function getGenericPassword(): Promise<false | { username: string; password: string }> {
  return store ?? false;
}
export async function resetGenericPassword(): Promise<boolean> {
  store = null;
  return true;
}
