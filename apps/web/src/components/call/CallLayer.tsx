'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { CallRing, CallSession } from '@fb/shared-types';
import { CallPeer, type PeerSignal, type RtcImpl } from '@fb/shared-types/dist/call/peer';
import { call as api, errText } from '@/lib/client';
import { CALL_EVENT, type CallTarget } from '@/lib/call-bus';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { call as nsCall } from '@/lib/i18n/ns/call';
import { useLive } from '@/lib/use-live';
import { buttonClass } from '../ui';

type Phase =
  | { k: 'idle' }
  | { k: 'out'; s: CallSession }
  | { k: 'in'; r: CallRing }
  | { k: 'live'; s: CallSession; endsAt: number | null }
  | { k: 'over'; text: string };

type Sig = { callId: string; type: 'offer' | 'answer' | 'ice'; data: Record<string, unknown> };

const mmss = (ms: number): string => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/**
 * v2 P6b — in-app voice call on the website (owner 19 Dec): audio only, nobody's number, the server ends it at the
 * limit (2 min). Rings come over the socket; SDP/ICE go through the API to the other person only. A bar pinned to the
 * top of the screen, above everything — nothing on the page moves.
 */
export function CallLayer({ lang }: { lang: Lang }): React.ReactNode {
  const t = pickNs(lang, { call: nsCall }).call;
  const [phase, setPhase] = useState<Phase>({ k: 'idle' });
  const [now, setNow] = useState(Date.now());
  const [muted, setMuted] = useState(false);
  const peer = useRef<CallPeer | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const callId = useRef<string | null>(null);
  const answering = useRef<string | null>(null); // the call I picked up (a TAKEN for it is not for me)
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const cleanup = useCallback((): void => {
    peer.current?.close();
    peer.current = null;
    callId.current = null;
    setMuted(false);
  }, []);

  const over = useCallback(
    (reason: string): void => {
      cleanup();
      setPhase({ k: 'over', text: t.ends[reason] ?? t.ended });
      setTimeout(() => setPhase((p) => (p.k === 'over' ? { k: 'idle' } : p)), 4000);
    },
    [cleanup, t],
  );

  const send = useCallback((type: Sig['type'], data: Record<string, unknown>): void => {
    if (!callId.current) return;
    void api(`/calls/${callId.current}/signal`, { method: 'POST', body: { type, data } }).catch(() => undefined);
  }, []);

  const hangUp = useCallback(
    (reason: 'HANGUP' | 'REJECTED' | 'FAILED' = 'HANGUP'): void => {
      const id = callId.current;
      if (id) void api(`/calls/${id}/end`, { method: 'POST', body: { reason } }).catch(() => undefined);
      over(reason === 'REJECTED' ? 'REJECTED' : reason === 'FAILED' ? 'FAILED' : 'HANGUP');
    },
    [over],
  );

  /** Microphone + peer connection (shared call kit); the remote voice goes to a hidden <audio>. Audio only here. */
  const prepare = useCallback(
    async (sess: { ice: CallSession['ice'] }): Promise<CallPeer> => {
      if (typeof RTCPeerConnection === 'undefined' || !navigator.mediaDevices?.getUserMedia) throw new Error('nosupport');
      const rtc = { RTCPeerConnection, getUserMedia: (c: MediaStreamConstraints) => navigator.mediaDevices.getUserMedia(c) } as unknown as RtcImpl;
      const p = new CallPeer({
        rtc,
        ice: sess.ice,
        video: false,
        onSignal: (x: PeerSignal) => send(x.type, x.data),
        onRemoteStream: (st) => {
          if (audio.current) {
            audio.current.srcObject = st as unknown as MediaStream;
            void audio.current.play().catch(() => undefined);
          }
        },
        onState: (st) => {
          if (st === 'failed') hangUp('FAILED');
        },
      });
      peer.current = p;
      await p.open();
      return p;
    },
    [send, hangUp],
  );

  const failText = (e: unknown): string => (e instanceof Error && e.message === 'nosupport' ? t.noSupport : e instanceof DOMException ? t.mic : errText(e, lang));

  // ── outgoing ──
  useEffect(() => {
    const onStart = (ev: Event): void => {
      if (phaseRef.current.k !== 'idle' && phaseRef.current.k !== 'over') return;
      const target = (ev as CustomEvent<CallTarget>).detail;
      const path = 'conversationId' in target ? `/chats/${target.conversationId}/call` : `/admin/support/users/${target.userId}/call`;
      void (async () => {
        try {
          const s = await api<CallSession>(path, { method: 'POST', body: {} });
          callId.current = s.callId;
          setPhase({ k: 'out', s });
          await prepare(s);
        } catch (e) {
          if (callId.current) hangUp('FAILED');
          cleanup();
          setPhase({ k: 'over', text: failText(e) });
        }
      })();
    };
    window.addEventListener(CALL_EVENT, onStart);
    return () => window.removeEventListener(CALL_EVENT, onStart);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prepare, hangUp, cleanup]);

  useLive(
    {
      'call.ring': (p) => {
        const r = p as CallRing;
        if (phaseRef.current.k !== 'idle' && phaseRef.current.k !== 'over') return; // busy — the ring times out by itself
        callId.current = r.callId;
        setPhase({ k: 'in', r });
      },
      'call.answer': (p) => {
        const e = p as { callId: string; endsAt: string };
        const cur = phaseRef.current;
        if (cur.k !== 'out' || e.callId !== callId.current) return;
        setPhase({ k: 'live', s: cur.s, endsAt: Date.parse(e.endsAt) });
        void peer.current?.offer().catch(() => hangUp('FAILED'));
      },
      'call.signal': (p) => {
        const x = p as Sig;
        if (x.callId !== callId.current || !peer.current) return;
        void peer.current.handle({ type: x.type, data: x.data }).catch(() => hangUp('FAILED'));
      },
      'call.end': (p) => {
        const e = p as { callId: string; reason: string };
        if (e.callId !== callId.current) return;
        if (e.reason === 'TAKEN' && answering.current === callId.current) return; // we are the one who picked up
        over(e.reason);
      },
    },
    () => undefined,
    60_000,
  );

  // countdown
  useEffect(() => {
    if (phase.k !== 'live' && phase.k !== 'out' && phase.k !== 'in') return;
    const i = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(i);
  }, [phase.k]);
  // backup: the server cuts at the limit; if its message is lost, the page still stops
  useEffect(() => {
    if (phase.k === 'live' && phase.endsAt && now > phase.endsAt + 3000) over('MAX');
  }, [phase, now, over]);

  const accept = (): void => {
    const cur = phaseRef.current;
    if (cur.k !== 'in') return;
    answering.current = cur.r.callId;
    void (async () => {
      try {
        const s = await api<CallSession>(`/calls/${cur.r.callId}/answer`, { method: 'POST', body: {} });
        await prepare(s);
        setPhase({ k: 'live', s, endsAt: s.endsAt ? Date.parse(s.endsAt) : null });
      } catch (e) {
        hangUp('FAILED');
        setPhase({ k: 'over', text: failText(e) });
      }
    })();
  };

  const toggleMute = (): void => {
    const m = !muted;
    peer.current?.setMuted(m);
    setMuted(m);
  };

  useEffect(() => () => cleanup(), [cleanup]);

  if (phase.k === 'idle') return <audio ref={audio} autoPlay hidden />;
  const name = phase.k === 'in' ? phase.r.fromName : phase.k === 'over' ? '' : phase.s.peerName;
  return (
    <>
      <audio ref={audio} autoPlay hidden />
      <div role="dialog" aria-live="assertive" aria-label={phase.k === 'in' ? t.incoming(name) : t.ended} className="fixed inset-x-0 top-0 z-[100] border-b border-line bg-card px-4 text-left text-ink pb-3 pt-[max(12px,env(safe-area-inset-top))] shadow-lg">
        <div className="mx-auto flex max-w-[560px] flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            {phase.k === 'over' ? (
              <p className="text-base font-semibold">{phase.text}</p>
            ) : (
              <>
                <p className="truncate text-lg font-bold">{phase.k === 'in' ? t.incoming(name) : phase.k === 'out' ? t.calling(name) : name}</p>
                <p className="text-sm tabular-nums text-ink-2">
                  {phase.k === 'live' ? (phase.endsAt ? t.left(mmss(phase.endsAt - now)) : t.connecting) : t.limit(phase.k === 'in' ? phase.r.maxSec : phase.s.maxSec)}
                </p>
              </>
            )}
          </div>
          {phase.k === 'in' ? (
            <div className="flex gap-2">
              <button type="button" className={buttonClass('secondary', 'md')} onClick={() => hangUp('REJECTED')}>{t.reject}</button>
              <button type="button" className={buttonClass('primary', 'md')} onClick={accept}>{t.accept}</button>
            </div>
          ) : phase.k === 'out' || phase.k === 'live' ? (
            <div className="flex gap-2">
              {phase.k === 'live' ? (
                <button type="button" aria-pressed={muted} className={buttonClass('secondary', 'md')} onClick={toggleMute}>{muted ? t.unmute : t.mute}</button>
              ) : null}
              <button type="button" className={`${buttonClass('primary', 'md')} !bg-danger`} onClick={() => hangUp('HANGUP')}>{t.hangUp}</button>
            </div>
          ) : null}
        </div>
      </div>
    </>
  );
}
