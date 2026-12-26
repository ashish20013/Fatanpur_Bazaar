import { NativeModules } from 'react-native';

/**
 * v2 P12b — the phone's own call sound (CallAudioModule.kt): ringtone, the "it is ringing" tone, call mode (echo off,
 * the right loudness), loudspeaker, screen kept on. Missing in the web harness: then nothing happens.
 */
type Native = { ringtone(): void; ringback(): void; talk(speaker: boolean): void; setSpeaker(on: boolean): void; stop(): void };
export const callAudio = (NativeModules as { CallAudio?: Native }).CallAudio ?? null;
