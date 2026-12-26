'use client';

import { CallClient, type CallState } from '@fb/shared-types/dist/call/client';
import type { RtcImpl } from '@fb/shared-types/dist/call/peer';
import { call, ClientError } from './client';
import { subscribe } from './live-socket';
import { ring } from './ring-tone';

/**
 * v2 P12b (C173) — the page's one call. It lives outside React on purpose: opening another page inside the site, or a part
 * of the screen being drawn again, must not cut somebody's call.
 */
const subs = new Set<(s: CallState) => void>();
/** the voice of the other side; an element of its own that no screen can remove */
let speaker: HTMLAudioElement | null = null;
let blocked = false;
let title: string | null = null;

function play(s: CallState): void {
  if (s.video || !s.remote) {
    if (speaker?.srcObject) speaker.srcObject = null;
    blocked = false;
    return;
  }
  if (!speaker) {
    speaker = document.createElement('audio');
    speaker.autoplay = true;
    speaker.hidden = true;
    speaker.setAttribute('playsinline', '');
    document.body.append(speaker);
  }
  const st = s.remote as unknown as MediaStream;
  if (speaker.srcObject === st) return;
  speaker.srcObject = st;
  speaker.play().then(
    () => (blocked = false),
    () => {
      blocked = true;
      tell();
    },
  );
}

/** The browser may refuse to play sound before the person touches the page: then a button says so. */
export const soundBlocked = (): boolean => blocked;
export function unblockSound(): void {
  void speaker?.play().then(() => {
    blocked = false;
    tell();
  }, () => undefined);
}

const tell = (): void => subs.forEach((f) => f(client.state));

export const client = new CallClient({
  rtc: () => (typeof RTCPeerConnection === 'undefined' || !navigator.mediaDevices?.getUserMedia ? null : ({ RTCPeerConnection, getUserMedia: (c: MediaStreamConstraints) => navigator.mediaDevices.getUserMedia(c) } as unknown as RtcImpl)),
  post: (path, body) => call(path, { method: 'POST', body }),
  get: (path) => call(path),
  device: crypto.randomUUID(),
  now: () => performance.now(),
  isFinal: (e) => e instanceof ClientError && e.status >= 400 && e.status < 500 && e.status !== 429,
  onChange: (s) => {
    play(s);
    ring(s.phase === 'in' ? 'in' : s.phase === 'out' ? 'out' : null);
    if (s.phase === 'in' && title === null) {
      title = document.title;
      document.title = `📞 ${s.peerName}`;
    } else if (s.phase !== 'in' && title !== null) {
      document.title = title;
      title = null;
    }
    tell();
  },
});

let off: (() => void) | null = null;
let screens = 0;
const listen = (): void => {
  off ??= subscribe(Object.fromEntries(['call.ring', 'call.answer', 'call.signal', 'call.end'].map((ev) => [ev, (p: unknown) => client.event(ev, p)])), () => client.resync());
};
/** The listener stays while a call bar is on some screen, and to the end of a call that is going on. */
const drop = (): void => {
  if (screens || !['idle', 'over'].includes(client.state.phase)) return;
  off?.();
  off = null;
};

export function watchCall(f: (s: CallState) => void): () => void {
  screens++;
  subs.add(f);
  listen();
  f(client.state);
  return () => {
    screens--;
    subs.delete(f);
    setTimeout(drop, 1000);
  };
}

if (typeof window !== 'undefined') {
  // closing the tab or a full reload: tell the other side now, not after a timeout
  window.addEventListener('pagehide', () => {
    const { callId, phase } = client.state;
    if (!callId || phase === 'in' || phase === 'over') return;
    void fetch(`/api/bff/calls/${callId}/end`, { method: 'POST', keepalive: true, credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-requested-with': 'fb-web' }, body: JSON.stringify({ reason: 'HANGUP' }) });
  });
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && off && client.resync());
  window.addEventListener('online', () => off && client.resync());
}
