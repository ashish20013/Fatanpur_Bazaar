import { AppState, PermissionsAndroid, Platform, Vibration } from 'react-native';
import { mediaDevices, RTCPeerConnection } from 'react-native-webrtc';
import { CallClient, type CallPhase, type CallState } from '@fb/shared-types/dist/call/client';
import type { RtcImpl } from '@fb/shared-types/dist/call/peer';
import { api, ApiError } from './api';
import { callAudio } from './callAudio';
import { onAlert } from './socket';

async function permit(video: boolean): Promise<void> {
  if (Platform.OS !== 'android') return;
  const P = PermissionsAndroid.PERMISSIONS;
  const r = await PermissionsAndroid.requestMultiple(video ? [P.RECORD_AUDIO, P.CAMERA] : [P.RECORD_AUDIO]);
  if (!Object.values(r).every((x) => x === PermissionsAndroid.RESULTS.GRANTED)) throw new Error(video ? 'camera' : 'mic');
}

const subs = new Set<(s: CallState) => void>();
/** Loudspeaker from the start: the phone is in the hand, the person looks at the screen. */
let speaker = true;
let before: CallPhase = 'idle';
const TALK: readonly CallPhase[] = ['connecting', 'live', 'lost'];

function sound(s: CallState): void {
  if (s.phase === before) return;
  const was = before;
  before = s.phase;
  if (was === 'in') Vibration.cancel();
  if (s.phase === 'in') {
    callAudio?.ringtone();
    Vibration.vibrate([0, 800, 600], true);
  } else if (s.phase === 'out') callAudio?.ringback();
  else if (TALK.includes(s.phase)) {
    if (!TALK.includes(was)) callAudio?.talk(speaker);
  } else {
    callAudio?.stop();
    speaker = true;
  }
}

/** v2 P12b (C173) — the phone's one call: the same engine as the website, outside the screens. */
export const callClient = new CallClient({
  rtc: () => ({ RTCPeerConnection, getUserMedia: (c: unknown) => mediaDevices.getUserMedia(c as never) }) as unknown as RtcImpl,
  post: (path, body) => api.post(path, body),
  get: (path) => api.get(path),
  device: `app-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`,
  now: () => performance.now(),
  permit,
  isFinal: (e) => e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429,
  onChange: (s) => {
    sound(s);
    subs.forEach((f) => f(s));
  },
});

export const speakerOn = (): boolean => speaker;
export function setSpeaker(on: boolean): void {
  speaker = on;
  callAudio?.setSpeaker(on);
  subs.forEach((f) => f(callClient.state));
}

/** Listen while logged in; the way out ends a running call (logout). */
export function watchCall(f: (s: CallState) => void): () => void {
  subs.add(f);
  const offs = ['call.ring', 'call.answer', 'call.signal', 'call.end'].map((ev) => onAlert(ev, (p) => callClient.event(ev, p)));
  offs.push(onAlert('connect', () => callClient.resync()));
  const app = AppState.addEventListener('change', (x) => {
    if (x === 'active') callClient.resync();
  });
  callClient.resync();
  f(callClient.state);
  return () => {
    offs.forEach((off) => off());
    app.remove();
    callClient.leave();
    subs.delete(f);
  };
}
