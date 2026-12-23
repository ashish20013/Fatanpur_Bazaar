import React, { useCallback, useEffect, useRef, useState } from 'react';
import { PermissionsAndroid, Platform, Pressable, StyleSheet, Text, Vibration, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { mediaDevices, RTCPeerConnection, RTCView } from 'react-native-webrtc';
import type { CallRing, CallSession } from '@fb/shared-types';
import { CallPeer, type PeerSignal, type RtcImpl } from '@fb/shared-types/dist/call/peer';
import { api, errText } from '../services/api';
import { onAlert } from '../services/socket';
import { onCallRequest, type CallTarget } from '../services/callBus';
import { callWords } from '../i18n/call';
import { useAuth } from '../store/auth';
import { useLang } from '../store/lang';
import { useSettings } from '../store/settings';
import { colors, font, radius, space, type as t } from '../theme/tokens';

type Phase =
  | { k: 'idle' }
  | { k: 'out'; s: CallSession }
  | { k: 'in'; r: CallRing }
  | { k: 'live'; s: CallSession; endsAt: number | null }
  | { k: 'over'; text: string };

const mmss = (ms: number): string => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const rtc = { RTCPeerConnection, getUserMedia: (c: unknown) => mediaDevices.getUserMedia(c as never) } as unknown as RtcImpl;

async function micAllowed(video = false): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  if (video) {
    const r = await PermissionsAndroid.requestMultiple([PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, PermissionsAndroid.PERMISSIONS.CAMERA]);
    return Object.values(r).every((x) => x === PermissionsAndroid.RESULTS.GRANTED);
  }
  const r = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
  return r === PermissionsAndroid.RESULTS.GRANTED;
}
type Streamish = { toURL?: () => string };

/**
 * v2 P6b — in-app voice call in the app (owner 19 Dec): the same API, rules and call kit as the website. Audio only,
 * nobody's number; the server ends the call at the limit (2 min). Mounted once at the root; a bar on top of every
 * screen while a call rings or runs. Rings only while the app is open — the same "online" rule as chat.
 */
export function CallOverlay(): React.JSX.Element | null {
  const { status, user } = useAuth();
  const { voiceCallOn, doctorAppOn } = useSettings();
  const { lang } = useLang();
  const staff = user?.role === 'ADMIN' || user?.role === 'SUPERVISOR';
  const w = staff || lang === 'en' ? callWords.en : callWords.hi;
  const insets = useSafeAreaInsets();
  const [phase, setPhase] = useState<Phase>({ k: 'idle' });
  const [now, setNow] = useState(Date.now());
  const [muted, setMuted] = useState(false);
  // v2 P9d-3 — a doctor consultation is a video call
  const [remoteUrl, setRemoteUrl] = useState<string | null>(null);
  const [localUrl, setLocalUrl] = useState<string | null>(null);
  const [camOff, setCamOff] = useState(false);
  const peer = useRef<CallPeer | null>(null);
  const callId = useRef<string | null>(null);
  const answering = useRef<string | null>(null); // the call I picked up (a TAKEN for it is not for me)
  // the caller's offer can arrive while the camera is still starting here — keep it until the peer is ready;
  // likewise the caller's own offer waits for its camera (`offerLater`). `opening`: a peer still starting up.
  const offerLater = useRef(false);
  const opening = useRef<CallPeer | null>(null);
  const early = useRef<{ callId: unknown; type: PeerSignal['type']; data: Record<string, unknown> }[]>([]);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const on = status === 'authenticated' && (voiceCallOn || doctorAppOn);

  const cleanup = useCallback((): void => {
    Vibration.cancel();
    peer.current?.close();
    opening.current?.close();
    opening.current = null;
    offerLater.current = false;
    peer.current = null;
    callId.current = null;
    early.current = [];
    setMuted(false);
    setRemoteUrl(null);
    setLocalUrl(null);
    setCamOff(false);
  }, []);

  const over = useCallback(
    (reason: string, text?: string): void => {
      cleanup();
      setPhase({ k: 'over', text: text ?? w.ends[reason] ?? w.ended });
      setTimeout(() => setPhase((p) => (p.k === 'over' ? { k: 'idle' } : p)), 4000);
    },
    [cleanup, w],
  );

  const send = useCallback((s: PeerSignal): void => {
    if (callId.current) void api.post(`/calls/${callId.current}/signal`, s).catch(() => undefined);
  }, []);

  const hangUp = useCallback(
    (reason: 'HANGUP' | 'REJECTED' | 'FAILED' = 'HANGUP', text?: string): void => {
      const id = callId.current;
      if (id) void api.post(`/calls/${id}/end`, { reason }).catch(() => undefined);
      over(reason, text);
    },
    [over],
  );

  const prepare = useCallback(
    async (s: { ice: CallSession['ice']; video?: boolean }): Promise<void> => {
      if (!(await micAllowed(s.video === true))) throw new Error(s.video ? 'camera' : 'mic');
      const p = new CallPeer({
        rtc,
        ice: s.ice,
        video: s.video === true,
        onSignal: send,
        // react-native-webrtc plays remote audio by itself; video needs an RTCView
        onRemoteStream: (st) => {
          if (s.video) setRemoteUrl((st as unknown as Streamish).toURL?.() ?? null);
        },
        onState: (st) => {
          if (st === 'failed') hangUp('FAILED');
        },
      });
      opening.current = p;
      await p.open();
      if (opening.current !== p) throw new Error('closed'); // hung up while the camera was starting
      opening.current = null;
      peer.current = p;
      for (const x of early.current.splice(0)) if (x.callId === callId.current) await p.handle({ type: x.type, data: x.data });
      if (offerLater.current) {
        offerLater.current = false;
        await p.offer();
      }
      if (s.video) setLocalUrl((p.localStream() as unknown as Streamish | null)?.toURL?.() ?? null);
    },
    [send, hangUp],
  );

  const failText = useCallback((e: unknown): string => (e instanceof Error && e.message === 'mic' ? w.mic : e instanceof Error && e.message === 'camera' ? w.camera : errText(e)), [w]);

  // outgoing (from a chat's "कॉल करें" or the customer-care hub)
  useEffect(() => {
    if (!on) return;
    return onCallRequest((target: CallTarget) => {
      if (phaseRef.current.k !== 'idle' && phaseRef.current.k !== 'over') return;
      const consult = 'consultNumber' in target;
      const path = consult ? `/consultations/${target.consultNumber}/call` : 'conversationId' in target ? `/chats/${target.conversationId}/call` : `/admin/support/users/${target.userId}/call`;
      void (async () => {
        try {
          if (!(await micAllowed(consult))) throw new Error(consult ? 'camera' : 'mic');
          const s = await api.post<CallSession>(path, {});
          callId.current = s.callId;
          setPhase({ k: 'out', s });
          await prepare(s);
        } catch (e) {
          if (e instanceof Error && e.message === 'closed') return; // hung up while starting — already handled
          if (callId.current) hangUp('FAILED', failText(e));
          else over('FAILED', failText(e));
        }
      })();
    });
  }, [on, prepare, hangUp, over, failText]);

  // socket events
  useEffect(() => {
    if (!on) return;
    const offs = [
      onAlert('call.ring', (p) => {
        const r = p as unknown as CallRing;
        if (!r.callId || (phaseRef.current.k !== 'idle' && phaseRef.current.k !== 'over')) return;
        callId.current = r.callId;
        setPhase({ k: 'in', r });
        Vibration.vibrate([0, 800, 600], true);
      }),
      onAlert('call.answer', (p) => {
        const cur = phaseRef.current;
        if (cur.k !== 'out' || p.callId !== callId.current) return;
        setPhase({ k: 'live', s: cur.s, endsAt: Date.parse(String(p.endsAt)) });
        if (peer.current) void peer.current.offer().catch(() => hangUp('FAILED'));
        else offerLater.current = true; // the camera is still starting — prepare() sends the offer
      }),
      onAlert('call.signal', (p) => {
        if (p.callId !== callId.current) return;
        if (!peer.current) {
          early.current.push({ callId: p.callId, type: p.type as PeerSignal['type'], data: (p.data ?? {}) as Record<string, unknown> });
          return;
        }
        void peer.current.handle({ type: p.type as PeerSignal['type'], data: (p.data ?? {}) as Record<string, unknown> }).catch(() => hangUp('FAILED'));
      }),
      onAlert('call.end', (p) => {
        if (p.callId !== callId.current) return;
        if (p.reason === 'TAKEN' && answering.current === callId.current) return; // we are the one who picked up
        over(String(p.reason));
      }),
    ];
    return () => offs.forEach((f) => f());
  }, [on, hangUp, over]);

  useEffect(() => {
    if (phase.k !== 'live' && phase.k !== 'out' && phase.k !== 'in') return;
    const i = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(i);
  }, [phase.k]);
  useEffect(() => {
    if (phase.k === 'live' && phase.endsAt && now > phase.endsAt + 3000) over('MAX'); // backup to the server's cut
  }, [phase, now, over]);
  useEffect(() => () => cleanup(), [cleanup]);
  useEffect(() => {
    if (!on && phaseRef.current.k !== 'idle') hangUp('HANGUP'); // logged out / switched off mid-call
  }, [on, hangUp]);

  const accept = (): void => {
    const cur = phaseRef.current;
    if (cur.k !== 'in') return;
    answering.current = cur.r.callId;
    Vibration.cancel();
    void (async () => {
      try {
        if (!(await micAllowed(cur.r.video === true))) throw new Error(cur.r.video ? 'camera' : 'mic');
        const s = await api.post<CallSession>(`/calls/${cur.r.callId}/answer`, {});
        await prepare(s);
        setPhase({ k: 'live', s, endsAt: s.endsAt ? Date.parse(s.endsAt) : null });
      } catch (e) {
        if (e instanceof Error && e.message === 'closed') return;
        hangUp('FAILED', failText(e));
      }
    })();
  };
  const toggleMute = (): void => {
    const m = !muted;
    peer.current?.setMuted(m);
    setMuted(m);
  };

  const toggleCam = (): void => {
    const off = !camOff;
    peer.current?.setCameraOff(off);
    setCamOff(off);
  };

  if (phase.k === 'idle') return null;
  const name = phase.k === 'in' ? phase.r.fromName : phase.k === 'over' ? '' : phase.s.peerName;
  if ((phase.k === 'out' || phase.k === 'live') && phase.s.video) {
    return (
      <View style={styles.full} accessibilityViewIsModal>
        {remoteUrl ? <RTCView streamURL={remoteUrl} style={StyleSheet.absoluteFill} objectFit="contain" /> : null}
        {localUrl && !camOff ? <RTCView streamURL={localUrl} style={[styles.self, { top: insets.top + space[3] }]} objectFit="cover" mirror zOrder={1} /> : null}
        <View style={[styles.videoBar, { paddingBottom: insets.bottom + space[3] }]}>
          <Text style={[styles.title, styles.white]} numberOfLines={1}>{phase.k === 'out' ? w.calling(name) : name}</Text>
          <Text style={[styles.sub, styles.white]}>{phase.k === 'live' ? (phase.endsAt ? w.left(mmss(phase.endsAt - now)) : w.connecting) : w.limit(phase.s.maxSec)}</Text>
          <View style={styles.row}>
            {phase.k === 'live' ? (
              <>
                <Pressable accessibilityRole="button" accessibilityState={{ selected: muted }} style={[styles.btn, styles.secondary]} onPress={toggleMute}><Text style={styles.secondaryText}>{muted ? w.unmute : w.mute}</Text></Pressable>
                <Pressable accessibilityRole="button" accessibilityState={{ selected: camOff }} style={[styles.btn, styles.secondary]} onPress={toggleCam}><Text style={styles.secondaryText}>{camOff ? w.camOn : w.camOff}</Text></Pressable>
              </>
            ) : null}
            <Pressable accessibilityRole="button" style={[styles.btn, styles.danger]} onPress={() => hangUp('HANGUP')}><Text style={styles.primaryText}>{w.hangUp}</Text></Pressable>
          </View>
        </View>
      </View>
    );
  }
  return (
    <View style={[styles.bar, { paddingTop: insets.top + space[3] }]} accessibilityLiveRegion="assertive" accessibilityRole="alert">
      {phase.k === 'over' ? (
        <Text style={styles.title}>{phase.text}</Text>
      ) : (
        <>
          <Text style={styles.title} numberOfLines={1}>{phase.k === 'in' ? (phase.r.video ? w.videoIncoming(name) : w.incoming(name)) : phase.k === 'out' ? w.calling(name) : name}</Text>
          <Text style={styles.sub}>{phase.k === 'live' ? (phase.endsAt ? w.left(mmss(phase.endsAt - now)) : w.connecting) : w.limit(phase.k === 'in' ? phase.r.maxSec : phase.s.maxSec)}</Text>
          <View style={styles.row}>
            {phase.k === 'in' ? (
              <>
                <Pressable accessibilityRole="button" style={[styles.btn, styles.secondary]} onPress={() => hangUp('REJECTED')}><Text style={styles.secondaryText}>{w.reject}</Text></Pressable>
                <Pressable accessibilityRole="button" style={[styles.btn, styles.primary]} onPress={accept}><Text style={styles.primaryText}>{w.accept}</Text></Pressable>
              </>
            ) : (
              <>
                {phase.k === 'live' ? (
                  <Pressable accessibilityRole="button" accessibilityState={{ selected: muted }} style={[styles.btn, styles.secondary]} onPress={toggleMute}><Text style={styles.secondaryText}>{muted ? w.unmute : w.mute}</Text></Pressable>
                ) : null}
                <Pressable accessibilityRole="button" style={[styles.btn, styles.danger]} onPress={() => hangUp('HANGUP')}><Text style={styles.primaryText}>{w.hangUp}</Text></Pressable>
              </>
            )}
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 1000, elevation: 24, backgroundColor: colors.card, borderBottomWidth: 1, borderBottomColor: colors.line, paddingHorizontal: space[4], paddingBottom: space[3], gap: space[1] },
  title: { fontFamily: font.bodySemi, fontSize: t.lg, color: colors.ink },
  sub: { fontFamily: font.body, fontSize: t.base, color: colors.ink2 },
  row: { flexDirection: 'row', gap: space[2], marginTop: space[2] },
  btn: { flex: 1, minHeight: 48, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  primary: { backgroundColor: colors.em700 },
  danger: { backgroundColor: colors.danger },
  secondary: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line2 },
  primaryText: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.white },
  secondaryText: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ink },
  full: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 1000, elevation: 24, backgroundColor: '#000' },
  self: { position: 'absolute', right: space[3], width: 112, height: 150, borderRadius: radius.md, overflow: 'hidden', borderWidth: 1, borderColor: '#ffffff66' },
  videoBar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: space[4], paddingTop: space[3], backgroundColor: '#000000cc', gap: space[1] },
  white: { color: colors.white },
});
