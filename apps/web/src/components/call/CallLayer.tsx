'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { CallRing, CallSession } from '@fb/shared-types';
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
  const pc = useRef<RTCPeerConnection | null>(null);
  const mic = useRef<MediaStream | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const callId = useRef<string | null>(null);
  const pending = useRef<RTCIceCandidateInit[]>([]);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const cleanup = useCallback((): void => {
    pc.current?.close();
    pc.current = null;
    mic.current?.getTracks().forEach((x) => x.stop());
    mic.current = null;
    pending.current = [];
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

  /** Microphone + peer connection; the remote voice goes to a hidden <audio>. */
  const prepare = useCallback(
    async (s: { ice: CallSession['ice'] }): Promise<RTCPeerConnection> => {
      if (typeof RTCPeerConnection === 'undefined' || !navigator.mediaDevices?.getUserMedia) throw new Error('nosupport');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
      mic.current = stream;
      const conn = new RTCPeerConnection({ iceServers: s.ice });
      stream.getTracks().forEach((tr) => conn.addTrack(tr, stream));
      conn.ontrack = (e) => {
        if (audio.current) {
          audio.current.srcObject = e.streams[0] ?? null;
          void audio.current.play().catch(() => undefined);
        }
      };
      conn.onicecandidate = (e) => {
        if (e.candidate) send('ice', e.candidate.toJSON() as Record<string, unknown>);
      };
      conn.onconnectionstatechange = () => {
        if (conn.connectionState === 'failed') hangUp('FAILED');
      };
      pc.current = conn;
      return conn;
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

  const addIce = async (c: RTCIceCandidateInit): Promise<void> => {
    if (pc.current?.remoteDescription) await pc.current.addIceCandidate(c).catch(() => undefined);
    else pending.current.push(c);
  };
  const flushIce = async (): Promise<void> => {
    for (const c of pending.current.splice(0)) await pc.current?.addIceCandidate(c).catch(() => undefined);
  };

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
        void (async () => {
          const conn = pc.current;
          if (!conn) return;
          const offer = await conn.createOffer();
          await conn.setLocalDescription(offer);
          send('offer', { type: offer.type, sdp: offer.sdp ?? '' });
        })();
      },
      'call.signal': (p) => {
        const s = p as Sig;
        if (s.callId !== callId.current || !pc.current) return;
        void (async () => {
          const conn = pc.current as RTCPeerConnection;
          if (s.type === 'offer') {
            await conn.setRemoteDescription(s.data as unknown as RTCSessionDescriptionInit);
            await flushIce();
            const ans = await conn.createAnswer();
            await conn.setLocalDescription(ans);
            send('answer', { type: ans.type, sdp: ans.sdp ?? '' });
          } else if (s.type === 'answer') {
            await conn.setRemoteDescription(s.data as unknown as RTCSessionDescriptionInit);
            await flushIce();
          } else await addIce(s.data as RTCIceCandidateInit);
        })().catch(() => hangUp('FAILED'));
      },
      'call.end': (p) => {
        const e = p as { callId: string; reason: string };
        if (e.callId !== callId.current) return;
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
    mic.current?.getAudioTracks().forEach((x) => (x.enabled = !m));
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
