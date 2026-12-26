import { NativeModules } from 'react-native';
import type { Spoken } from '@fb/shared-types';

/** v2 P11c — the phone's own voice (android VoiceModule.kt). An older build without the module just stays silent. */
interface Native {
  say: (text: string, language: string) => Promise<Spoken>;
  stop: () => void;
}
const native = NativeModules.FbVoice as Native | undefined;

export async function say(text: string, lang: 'hi' | 'en'): Promise<Spoken> {
  if (!native) return 'NONE';
  // some engines never say they are done
  return Promise.race([native.say(text, lang === 'en' ? 'en-IN' : 'hi-IN').catch(() => 'NONE' as const), new Promise<Spoken>((r) => setTimeout(() => r('NONE'), 10_000 + text.length * 200))]);
}
export const hush = (): void => native?.stop();
