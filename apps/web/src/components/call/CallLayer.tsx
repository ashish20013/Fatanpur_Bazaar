'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CallState } from '@fb/shared-types/dist/call/client';
import { errText } from '@/lib/client';
import { CALL_EVENT, takePendingCall, type CallTarget } from '@/lib/call-bus';
import { client, soundBlocked, unblockSound, watchCall } from '@/lib/call-client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { call as nsCall } from '@/lib/i18n/ns/call';
import { buttonClass } from '../ui';

const mmss = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const pathOf = (t: CallTarget): string => ('consultNumber' in t ? `/consultations/${t.consultNumber}/call` : 'conversationId' in t ? `/chats/${t.conversationId}/call` : `/admin/support/users/${t.userId}/call`);

/**
 * v2 P6b, P12b — the call on the screen: a bar at the top (voice) or the whole screen (a doctor's video). Everything that
 * decides anything is in the call engine (lib/call-client.ts); this only shows it and passes on the buttons.
 */
export function CallLayer({ lang }: { lang: Lang }): React.ReactNode {
  const t = pickNs(lang, { call: nsCall }).call;
  const [s, setS] = useState<CallState>(client.state);
  const [, again] = useState(0);
  const remoteVideo = useRef<HTMLVideoElement | null>(null);
  const localVideo = useRef<HTMLVideoElement | null>(null);
  useEffect(
    () =>
      watchCall((x) => {
        setS(x);
        again((n) => n + 1); // "sound blocked" is not part of the state
      }),
    [],
  );
  useEffect(() => {
    const begin = (x: CallTarget): void => void client.start(pathOf(x), 'consultNumber' in x);
    const onStart = (ev: Event): void => {
      if (takePendingCall()) begin((ev as CustomEvent<CallTarget>).detail);
    };
    // a tap that came before this lazy layer mounted
    const queued = takePendingCall();
    if (queued) begin(queued);
    window.addEventListener(CALL_EVENT, onStart);
    return () => window.removeEventListener(CALL_EVENT, onStart);
  }, []);
  const full = s.video && !['idle', 'in', 'over'].includes(s.phase);
  useEffect(() => {
    if (!full) return;
    const put = (el: HTMLVideoElement | null, st: unknown): void => {
      if (el && st && el.srcObject !== st) {
        el.srcObject = st as MediaStream;
        void el.play().catch(() => undefined);
      }
    };
    put(localVideo.current, s.local);
    put(remoteVideo.current, s.remote);
  }, [full, s.local, s.remote]);

  if (s.phase === 'idle') return null;
  const problem = s.problem ? { MIC: t.mic, CAMERA: t.camera, NO_MIC: t.noMic, NO_SUPPORT: t.noSupport }[s.problem] : null;
  const talking = ['connecting', 'live', 'lost'].includes(s.phase);
  const status =
    s.phase === 'starting'
      ? t.starting
      : s.phase === 'connecting'
        ? t.connecting
        : s.phase === 'lost'
          ? t.lost
          : s.phase === 'live'
            ? `${t.connected} · ${t.left(mmss(s.leftSec ?? 0))}`
            : t.limit(s.maxSec);
  const mute = talking ? (
    <button type="button" aria-pressed={s.muted} className={buttonClass('secondary', 'md')} onClick={() => client.setMuted(!s.muted)}>{s.muted ? t.unmute : t.mute}</button>
  ) : null;
  const end = (
    <button type="button" className={`${buttonClass('primary', 'md')} !bg-danger`} onClick={() => client.hangUp('HANGUP')}>{t.hangUp}</button>
  );
  if (full)
    // into <body>: the layer is mounted inside the header, whose stacking order would put the cart bar above the call
    return createPortal(
      <div role="dialog" aria-label={s.peerName} className="fixed inset-0 z-[1000] flex flex-col bg-black text-white">
        <video ref={remoteVideo} autoPlay playsInline className="min-h-0 flex-1 bg-black object-contain" />
        <video ref={localVideo} autoPlay playsInline muted aria-label={t.you} className="absolute right-3 top-[max(12px,env(safe-area-inset-top))] h-36 w-28 rounded-xl border border-white/40 bg-ink object-cover" />
        <div className="flex flex-wrap items-center justify-between gap-3 bg-black/80 px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))]">
          <div className="min-w-0">
            <p className="truncate text-lg font-bold">{s.phase === 'out' ? t.calling(s.peerName) : s.peerName}</p>
            <p role="status" className="text-sm tabular-nums text-white/80">{status}</p>
          </div>
          <div className="flex gap-2">
            {mute}
            {talking ? (
              <button type="button" aria-pressed={s.camOff} className={buttonClass('secondary', 'md')} onClick={() => client.setCameraOff(!s.camOff)}>{s.camOff ? t.camOn : t.camOff}</button>
            ) : null}
            {end}
          </div>
        </div>
      </div>,
      document.body,
    );
  return createPortal(
    <div role="dialog" aria-live="assertive" lang={lang} aria-label={s.phase === 'in' ? t.incoming(s.peerName) : s.phase === 'over' ? t.ended : s.peerName} className={`fixed inset-x-0 top-0 z-[1000] border-b-2 bg-card px-4 pb-3 pt-[max(12px,env(safe-area-inset-top))] text-left text-ink shadow-lg ${s.phase === 'live' ? 'border-em-600' : s.phase === 'lost' ? 'border-au-400' : 'border-line'}`}>
      <div className="mx-auto flex max-w-[640px] flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-40">
          {s.phase === 'over' ? (
            <p className="text-base font-semibold">{problem ?? (s.message ? errText(s.message, lang) : (t.ends[s.reason ?? ''] ?? t.ended))}</p>
          ) : (
            <>
              <p className="truncate text-lg font-bold">{s.phase === 'in' ? (s.video ? t.videoIncoming(s.peerName) : t.incoming(s.peerName)) : s.phase === 'out' ? t.calling(s.peerName) : s.peerName || t.call}</p>
              <p role="status" className={`text-sm tabular-nums ${s.phase === 'live' ? 'font-semibold text-em-700' : 'text-ink-2'}`}>{status}</p>
              {problem ? <p className="text-base font-semibold text-danger">{problem}</p> : null}
            </>
          )}
        </div>
        {s.phase === 'in' ? (
          <div className="flex gap-2">
            <button type="button" className={buttonClass('secondary', 'md')} onClick={() => client.hangUp('REJECTED')}>{t.reject}</button>
            <button type="button" className={buttonClass('primary', 'md')} onClick={() => void client.accept()}>{t.accept}</button>
          </div>
        ) : s.phase === 'over' ? null : (
          <div className="flex flex-wrap gap-2">
            {talking && soundBlocked() ? <button type="button" className={buttonClass('primary', 'md')} onClick={unblockSound}>{t.playSound}</button> : null}
            {mute}
            {end}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
