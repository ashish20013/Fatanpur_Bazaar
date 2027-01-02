import { DeviceEventEmitter, NativeModules, PermissionsAndroid, Platform } from 'react-native';

/** v2 P11b — the phone's own speech recognition (android SpeechModule.kt). The app never records or keeps the sound. */
interface Native {
  available: () => Promise<boolean>;
  start: (language: string) => Promise<string>;
  stop: () => void;
  cancel: () => void;
}
const native = NativeModules.FbSpeech as Native | undefined;

export type SpeechProblem = 'UNSUPPORTED' | 'DENIED' | 'NOTHING';

/** Resolves to the words, or throws a SpeechProblem. An older build without the module says UNSUPPORTED. */
export async function listen(lang: 'hi' | 'en', onPartial: (t: string) => void): Promise<string> {
  const problem = (p: SpeechProblem): never => {
    throw p;
  };
  if (!native || !(await native.available().catch(() => false))) return problem('UNSUPPORTED');
  if (Platform.OS === 'android' && (await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)) !== PermissionsAndroid.RESULTS.GRANTED) return problem('DENIED');
  const sub = DeviceEventEmitter.addListener('fbSpeechPartial', (t: unknown) => onPartial(String(t ?? '')));
  try {
    return await native.start(lang === 'en' ? 'en-IN' : 'hi-IN');
  } catch (e) {
    const code = (e as { code?: string }).code;
    return problem(code === 'DENIED' || code === 'UNSUPPORTED' ? code : 'NOTHING');
  } finally {
    sub.remove();
  }
}
export const stopListening = (): void => native?.stop();
export const cancelListening = (): void => native?.cancel();
