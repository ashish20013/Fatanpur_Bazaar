import { AppState, DeviceEventEmitter, PermissionsAndroid, Platform, Vibration } from 'react-native';
import { mediaDevices, RTCPeerConnection } from 'react-native-webrtc';
import { CallClient, type CallPhase, type CallState } from '@fb/shared-types/dist/call/client';
import type { RtcImpl } from '@fb/shared-types/dist/call/peer';
import { api, ApiError } from './api';
import { callAudio } from './callAudio';
import { isTest, phone, quietly } from './phoneAlerts';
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

/** The push says how long; without one (no push set up) this is close enough, the end of the call stops it anyway. */
const RING_SEC = 45;
/** C258 — with the app in front it rings by itself; behind another app or a locked screen only Android's own call entry can. */
function ringHere(s: CallState): void {
  if (AppState.currentState === 'active') {
    quietly(phone?.endCall());
    callAudio?.ringtone();
    Vibration.vibrate([0, 800, 600], true);
  } else {
    callAudio?.stop();
    Vibration.cancel();
    if (s.callId) quietly(phone?.showCall(s.callId, s.peerName, s.video ? 'वीडियो कॉल आ रही है' : 'कॉल आ रही है', RING_SEC));
  }
}

/** "Answer" pressed on the lock screen: the call is picked up as soon as this app knows of it. */
let wanted: { callId: string; at: number } | null = null;
export function launchedForCall(callId: string, answer: boolean): void {
  if (isTest(callId)) return quietly(phone?.endCall());
  if (answer) wanted = { callId, at: Date.now() };
  pickUp();
  callClient.resync();
}
function pickUp(): void {
  const s = callClient.state;
  if (!wanted || s.phase !== 'in' || s.callId !== wanted.callId) return;
  const late = Date.now() - wanted.at > RING_SEC * 1000;
  wanted = null;
  if (!late) void callClient.accept();
}

function sound(s: CallState): void {
  if (s.phase === before) return;
  const was = before;
  before = s.phase;
  if (was === 'in') {
    Vibration.cancel();
    quietly(phone?.endCall());
  }
  if (s.phase === 'in') ringHere(s);
  else if (s.phase === 'out') callAudio?.ringback();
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
    // not from inside the engine's own step
    if (s.phase === 'in' && wanted) setTimeout(pickUp, 0);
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
    if (callClient.state.phase === 'in') ringHere(callClient.state);
    if (x === 'active') callClient.resync();
  });
  // "decline" on an entry this app made itself (one from a push tells the server without us)
  const no = DeviceEventEmitter.addListener('fbCallDeclined', (id: string) => {
    if (callClient.state.callId === id && callClient.state.phase === 'in') callClient.hangUp('REJECTED');
  });
  callClient.resync();
  f(callClient.state);
  return () => {
    offs.forEach((off) => off());
    app.remove();
    no.remove();
    callClient.leave();
    subs.delete(f);
  };
}
