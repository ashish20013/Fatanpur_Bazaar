import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RTCView } from 'react-native-webrtc';
import type { CallState } from '@fb/shared-types/dist/call/client';
import { errText } from '../services/api';
import { Icon } from './Icon';
import { callAudio } from '../services/callAudio';
import { callClient, setSpeaker, speakerOn, watchCall } from '../services/callClient';
import { onCallRequest, type CallTarget } from '../services/callBus';
import { callWords } from '../i18n/call';
import { useAuth } from '../store/auth';
import { useLang } from '../store/lang';
import { useSettings } from '../store/settings';
import { colors, font, radius, space, type as t } from '../theme/tokens';

const mmss = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const pathOf = (x: CallTarget): string => ('consultNumber' in x ? `/consultations/${x.consultNumber}/call` : 'conversationId' in x ? `/chats/${x.conversationId}/call` : `/admin/support/users/${x.userId}/call`);
const urlOf = (st: unknown): string | null => (st as { toURL?: () => string } | null)?.toURL?.() ?? null;

/**
 * v2 P6b, P12b — in-app call: a bar on top of every screen (voice) or the whole screen (a doctor's video). Everything that
 * decides anything is in the shared engine (services/callClient.ts); this shows it and passes on the buttons. Nobody's
 * number; the server ends the call at the limit. With the app closed the phone rings by itself (PhoneAlerts.kt, C258).
 */
export function CallOverlay(): React.JSX.Element | null {
  const { status, user } = useAuth();
  const { voiceCallOn, doctorAppOn } = useSettings();
  const { lang } = useLang();
  const staff = user?.role === 'ADMIN' || user?.role === 'SUPERVISOR';
  const en = staff || lang === 'en';
  const w = en ? callWords.en : callWords.hi;
  const insets = useSafeAreaInsets();
  const [s, setS] = useState<CallState>(callClient.state);
  const [, again] = useState(0);
  const on = status === 'authenticated' && (voiceCallOn || doctorAppOn);

  useEffect(() => {
    if (!on) return;
    const off = watchCall((x) => {
      setS(x);
      again((n) => n + 1); // the loudspeaker is not part of the call's state
    });
    const offAsk = onCallRequest((x) => void callClient.start(pathOf(x), 'consultNumber' in x));
    return () => {
      offAsk();
      off();
    };
  }, [on]);

  if (s.phase === 'idle' || !on) return null;
  const problem = s.problem ? { MIC: w.mic, CAMERA: w.camera, NO_MIC: w.noMic, NO_SUPPORT: w.noMic }[s.problem] : null;
  const talking = s.phase === 'connecting' || s.phase === 'live' || s.phase === 'lost';
  const line =
    s.phase === 'starting' ? w.starting : s.phase === 'connecting' ? w.connecting : s.phase === 'lost' ? w.lost : s.phase === 'live' ? `${w.connected} · ${w.left(mmss(s.leftSec ?? 0))}` : w.limit(s.maxSec);
  const button = (label: string, press: () => void, kind: 'primary' | 'secondary' | 'danger', selected?: boolean): React.JSX.Element => (
    <Pressable accessibilityRole="button" accessibilityState={selected === undefined ? undefined : { selected }} style={[styles.btn, styles[kind]]} onPress={press}>
      <Text style={kind === 'secondary' ? styles.secondaryText : styles.primaryText}>{label}</Text>
    </Pressable>
  );
  const controls = (
    <View style={styles.row}>
      {talking ? button(s.muted ? w.unmute : w.mute, () => callClient.setMuted(!s.muted), 'secondary', s.muted) : null}
      {talking && s.video ? button(s.camOff ? w.camOn : w.camOff, () => callClient.setCameraOff(!s.camOff), 'secondary', s.camOff) : null}
      {talking && callAudio ? button(speakerOn() ? w.speakerOff : w.speakerOn, () => setSpeaker(!speakerOn()), 'secondary', speakerOn()) : null}
      {button(w.hangUp, () => callClient.hangUp('HANGUP'), 'danger')}
    </View>
  );
  if (s.phase === 'in')
    return (
      <View style={[styles.full, styles.ringing, { paddingTop: insets.top + space[8], paddingBottom: insets.bottom + space[6] }]} accessibilityViewIsModal accessibilityRole="alert">
        <View style={styles.caller}>
          <View style={styles.face}>
            <Icon name={s.video ? 'video' : 'phone'} size={44} color={colors.em900} />
          </View>
          <Text style={[styles.name, styles.white]} numberOfLines={2}>{s.video ? w.videoIncoming(s.peerName) : w.incoming(s.peerName)}</Text>
          <Text style={[styles.sub, styles.white]}>{line}</Text>
          {problem ? <Text style={[styles.sub, styles.white]}>{problem}</Text> : null}
        </View>
        <View style={styles.answer}>
          <Pressable accessibilityRole="button" style={[styles.big, styles.danger]} onPress={() => callClient.hangUp('REJECTED')}>
            <Text style={styles.bigText}>{w.reject}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" style={[styles.big, styles.bright]} onPress={() => void callClient.accept()}>
            <Text style={[styles.bigText, { color: colors.em900 }]}>{w.accept}</Text>
          </Pressable>
        </View>
      </View>
    );
  if (s.video && s.phase !== 'over') {
    const remote = urlOf(s.remote);
    const local = urlOf(s.local);
    return (
      <View style={styles.full} accessibilityViewIsModal>
        {remote ? <RTCView streamURL={remote} style={StyleSheet.absoluteFill} objectFit="contain" /> : null}
        {local && !s.camOff ? <RTCView streamURL={local} style={[styles.self, { top: insets.top + space[3] }]} objectFit="cover" mirror zOrder={1} /> : null}
        <View style={[styles.videoBar, { paddingBottom: insets.bottom + space[3] }]}>
          <Text style={[styles.title, styles.white]} numberOfLines={1}>{s.phase === 'out' ? w.calling(s.peerName) : s.peerName}</Text>
          <Text style={[styles.sub, styles.white]}>{line}</Text>
          {controls}
        </View>
      </View>
    );
  }
  return (
    <View style={[styles.bar, { paddingTop: insets.top + space[3] }, s.phase === 'live' && styles.good, s.phase === 'lost' && styles.weak]} accessibilityLiveRegion="assertive" accessibilityRole="alert">
      {s.phase === 'over' ? (
        <Text style={styles.title}>{problem ?? (s.message ? errText(s.message, en) : (w.ends[s.reason ?? ''] ?? w.ended))}</Text>
      ) : (
        <>
          <Text style={styles.title} numberOfLines={1}>{s.phase === 'out' ? w.calling(s.peerName) : s.peerName || w.call}</Text>
          <Text style={[styles.sub, s.phase === 'live' && styles.liveText]}>{line}</Text>
          {problem ? <Text style={styles.problem}>{problem}</Text> : null}
          {controls}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 1000, elevation: 24, backgroundColor: colors.card, borderBottomWidth: 1, borderBottomColor: colors.line, paddingHorizontal: space[4], paddingBottom: space[3], gap: space[1] },
  good: { borderBottomWidth: 3, borderBottomColor: colors.em700 },
  weak: { borderBottomWidth: 3, borderBottomColor: colors.au800 },
  liveText: { color: colors.em700, fontFamily: font.bodySemi },
  problem: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.danger },
  title: { fontFamily: font.bodySemi, fontSize: t.lg, color: colors.ink },
  sub: { fontFamily: font.body, fontSize: t.base, color: colors.ink2 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], marginTop: space[2] },
  btn: { flexGrow: 1, flexBasis: '30%', paddingHorizontal: space[2], minHeight: 48, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  primary: { backgroundColor: colors.em700 },
  danger: { backgroundColor: colors.danger },
  secondary: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line2 },
  primaryText: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.white },
  secondaryText: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ink },
  full: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 1000, elevation: 24, backgroundColor: '#000' },
  ringing: { backgroundColor: colors.em800, justifyContent: 'space-between', paddingHorizontal: space[5] },
  caller: { alignItems: 'center', gap: space[3] },
  face: { height: 104, width: 104, borderRadius: radius.full, backgroundColor: colors.au200, alignItems: 'center', justifyContent: 'center' },
  name: { fontFamily: font.display, fontSize: t.xxl, textAlign: 'center' },
  answer: { flexDirection: 'row', gap: space[4] },
  big: { flex: 1, minHeight: 68, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space[2] },
  bright: { backgroundColor: colors.au200 },
  bigText: { fontFamily: font.bodySemi, fontSize: t.lg, color: colors.white, textAlign: 'center' },
  self: { position: 'absolute', right: space[3], width: 112, height: 150, borderRadius: radius.md, overflow: 'hidden', borderWidth: 1, borderColor: '#ffffff66' },
  videoBar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: space[4], paddingTop: space[3], backgroundColor: '#000000cc', gap: space[1] },
  white: { color: colors.white },
});
