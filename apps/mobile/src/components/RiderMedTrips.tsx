import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, StyleSheet, Text, TextInput, Vibration, View } from 'react-native';
import { medTripWords, type MedTripView } from '@fb/shared-types';
import { api, errText } from '../services/api';
import { LocationTracker, useTracker } from '../services/location';
import { onAlert } from '../services/socket';
import { useSettings } from '../store/settings';
import { colors, font, radius, space, type as t } from '../theme/tokens';
import { Button } from './Button';
import { LiveMap } from './map/LiveMap';
import type { MapMarker } from './map/marks';

type Board = { offers: MedTripView[]; active: MedTripView[] };
type Act = (id: number, what: string, body: Record<string, unknown>, ok?: string) => Promise<void>;
type Words = (typeof medTripWords)['hi'];
/** the exact DB value goes into the link (§11.7) */
const way = (p: { lat?: string | null; lng?: string | null }): void => void Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`).catch(() => undefined);
const place = (...x: (string | null | undefined)[]): string => x.filter(Boolean).join(', ');

/** C245 — medicine parcels for the rider (same as the website's /delivery): what waits, and what he carries, step by step. */
export function RiderMedTrips({ lang, onChat }: { lang: 'hi' | 'en'; onChat: (id: number) => void }): React.JSX.Element | null {
  const m = medTripWords[lang];
  const [b, setB] = useState<Board>({ offers: [], active: [] });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const seen = useRef<Set<number> | null>(null);
  const load = useCallback(async () => {
    const n = await api.get<Board>('/rider/med/trips').catch(() => null);
    if (!n) return;
    // one not seen before → buzz here too (the loud ring itself is the native alert)
    if (seen.current && n.offers.some((o) => !seen.current!.has(o.id))) Vibration.vibrate([0, 400, 200, 400]);
    seen.current = new Set([...(seen.current ?? []), ...n.offers.map((o) => o.id)]);
    setB(n);
  }, []);
  useEffect(() => {
    void load();
    const i = setInterval(() => void load(), 20_000);
    const off = onAlert('med.update', () => void load());
    return () => {
      clearInterval(i);
      off();
    };
  }, [load]);
  const act: Act = async (id, what, body, ok) => {
    setBusy(true);
    setMsg(null);
    try {
      await api.post(`/rider/med/trips/${id}/${what}`, body);
      if (ok) setMsg({ ok: true, text: ok });
    } catch (e) {
      setMsg({ ok: false, text: errText(e, lang === 'en') });
    } finally {
      void LocationTracker.sync();
      await load();
      setBusy(false);
    }
  };
  if (!b.offers.length && !b.active.length && !msg) return null;
  return (
    <View style={styles.wrap}>
      <Text style={styles.h}>{b.active.length ? m.mine : m.title}</Text>
      {msg ? <Text style={msg.ok ? styles.ok : styles.err} accessibilityRole={msg.ok ? 'text' : 'alert'}>{msg.text}</Text> : null}
      {b.active.map((x) => (
        <Trip key={x.id} x={x} m={m} busy={busy} act={act} onChat={onChat} onErr={(e) => setMsg({ ok: false, text: errText(e, lang === 'en') })} />
      ))}
      {b.offers.map((x) => (
        <View key={x.id} style={styles.card}>
          <Head x={x} m={m} />
          <Text style={styles.text}>{place(x.store.name, x.store.address)} → {x.drop.village ?? '—'}</Text>
          <Button label={m.take} size="lg" loading={busy} onPress={() => void act(x.id, 'take', {}, x.kind === 'RETURN' ? m.takenBack : m.taken)} />
        </View>
      ))}
    </View>
  );
}

function Head({ x, m }: { x: MedTripView; m: Words }): React.JSX.Element {
  return (
    <View style={styles.between}>
      <Text style={styles.strong}>{m.kind[x.kind]}</Text>
      <Text style={styles.earn}>{m.earn(String(Number(x.earning)))}</Text>
    </View>
  );
}

function Trip({ x, m, busy, act, onChat, onErr }: { x: MedTripView; m: Words; busy: boolean; act: Act; onChat: (id: number) => void; onErr: (e: unknown) => void }): React.JSX.Element {
  const { here } = useTracker();
  const { supportChatOn } = useSettings();
  const [otp, setOtp] = useState('');
  const [why, setWhy] = useState<string | null>(null);
  const marks: MapMarker[] = [
    ...(x.store.lat && x.store.lng ? [{ lat: x.store.lat, lng: x.store.lng, kind: 'pickup' as const, label: m.from }] : []),
    ...(x.drop.lat && x.drop.lng ? [{ lat: x.drop.lat, lng: x.drop.lng, kind: 'pin' as const, label: m.to }] : []),
    ...(here ? [{ ...here, kind: 'rider' as const, label: m.you }] : []),
  ];
  const stop = (label: string, name: string | undefined, text: string, p: { lat?: string | null; lng?: string | null }): React.JSX.Element => (
    <View style={styles.stop}>
      <View style={{ flex: 1 }}>
        <Text style={styles.text}>{label}: <Text style={styles.strong}>{name}</Text></Text>
        <Text style={styles.help}>{text}</Text>
      </View>
      {p.lat && p.lng ? <Button label={m.way} variant="secondary" onPress={() => way(p)} /> : null}
    </View>
  );
  return (
    <View style={styles.card}>
      <Head x={x} m={m} />
      <Text style={styles.help}>{x.medNumber}</Text>
      <LiveMap markers={marks} label={m.map} height={230} />
      {stop(m.from, x.store.name, x.store.address ?? '', x.store)}
      {stop(m.to, x.drop.name, place(x.drop.line1, x.drop.landmark, x.drop.village), x.drop)}
      <Text style={styles.paid}>{m.noCash}</Text>
      {supportChatOn ? <Button label={m.talk} variant="secondary" onPress={() => void api.post<{ id: number }>(`/chats/med-rider/${x.medNumber}`, {}).then((c) => onChat(c.id), onErr)} /> : null}
      {x.status === 'TAKEN' ? (
        <>
          <Button label={x.kind === 'DELIVER' ? m.got : x.kind === 'RETURN' ? m.gotBack : m.gotNew} size="lg" loading={busy} onPress={() => void act(x.id, 'picked', {})} />
          {why === null ? (
            <Button label={m.leave} variant="ghost" onPress={() => setWhy('')} />
          ) : (
            <>
              <Text style={styles.text}>{m.why}</Text>
              <TextInput style={styles.input} value={why} onChangeText={setWhy} maxLength={255} accessibilityLabel={m.why} />
              <Button label={m.leave} variant="secondary" loading={busy} disabled={why.trim().length < 3} onPress={() => void act(x.id, 'give-back', { reason: why.trim() })} />
            </>
          )}
        </>
      ) : x.kind === 'DELIVER' ? (
        <>
          <Text style={styles.text}>{m.code}</Text>
          <TextInput style={styles.otp} value={otp} onChangeText={(v) => setOtp(v.replace(/\D/g, '').slice(0, 4))} keyboardType="number-pad" maxLength={4} accessibilityLabel={m.code} />
          <Button label={m.deliver} size="lg" loading={busy} disabled={otp.length !== 4} onPress={() => void act(x.id, 'deliver', { otp }, m.done)} />
        </>
      ) : (
        <Text style={styles.strong}>{x.kind === 'RETURN' ? m.bringBack : m.swapBack}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space[2], marginBottom: space[4] },
  h: { fontFamily: font.bodySemi, fontSize: t.lg, color: colors.ink },
  card: { gap: space[2], borderWidth: 1, borderColor: colors.g600, borderRadius: radius.lg, padding: space[3], backgroundColor: colors.card },
  between: { flexDirection: 'row', justifyContent: 'space-between', gap: space[2] },
  stop: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  strong: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ink },
  text: { fontSize: t.body, color: colors.ink },
  help: { fontSize: t.sm, color: colors.ink2 },
  earn: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.g700 },
  paid: { padding: space[2], borderRadius: radius.md, backgroundColor: colors.g50, fontSize: t.body, color: colors.ink },
  ok: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ok },
  err: { fontSize: t.body, color: colors.danger },
  input: { minHeight: 48, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.md, paddingHorizontal: space[3], fontSize: t.body, color: colors.ink },
  otp: { minHeight: 56, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.md, textAlign: 'center', fontSize: 28, letterSpacing: 10, color: colors.ink },
});
