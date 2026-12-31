import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TextInput, Vibration, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { rideKm, rideWhen, sayStamp, type RideVehicleKind, type RiderRideView } from '@fb/shared-types';
import type { DeliveryStackParamList } from '../../navigation/DeliveryStack';
import { api, errText } from '../../services/api';
import { onSocketEvent } from '../../services/socket';
import { DealList } from '../../components/deals';
import { Button } from '../../components/Button';
import { RideSos } from '../../components/RideSos';
import { LocationTracker, useTracker } from '../../services/location';
import { LiveMap } from '../../components/map/LiveMap';
import { RiderBeacon } from '../../components/RiderBeacon';
import { useLang } from '../../store/lang';
import { ridesDict } from '../../i18n/rides';
import { colors, font, radius, space, type as t } from '../../theme/tokens';
import { openWay } from '../../store/mapMode';
import { TalkButtons } from '../../components/TalkButtons';

type Props = NativeStackScreenProps<DeliveryStackParamList, 'Rides'>;
type Board = { upcoming?: RiderRideView[]; offers: RiderRideView[]; active: RiderRideView | null; history: RiderRideView[]; ready: { kind: RideVehicleKind; vehicleId: number }[]; onDuty: boolean };

/** v2 P10b (C163) — the rider's ride board, same steps as the website (/delivery/rides). */
export default function RidesScreen({ navigation }: Props): React.JSX.Element {
  const { staffLang } = useLang();
  const r = ridesDict[staffLang === 'en' ? 'en' : 'hi'];
  const [b, setB] = useState<Board | null>(null);
  const [otp, setOtp] = useState('');
  const [reason, setReason] = useState('');
  const [back, setBack] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const seen = useRef<Set<string> | null>(null);
  const load = useCallback(async () => {
    try {
      const nb = await api.get<Board>('/rider/rides');
      setB(nb);
      // a ride not seen before → buzz here too (the loud ring itself is the native alert)
      if (seen.current && nb.offers.some((o) => !seen.current!.has(o.rideNumber))) Vibration.vibrate([0, 400, 200, 400]);
      seen.current = new Set([...(seen.current ?? []), ...nb.offers.map((o) => o.rideNumber)]);
    } catch (e) {
      setMsg({ ok: false, text: errText(e) });
    }
  }, []);
  useEffect(() => {
    void load();
    const i = setInterval(() => void load(), 15_000);
    const off1 = onSocketEvent('ride.offer', () => void load());
    const off2 = onSocketEvent('ride.update', () => void load());
    return () => {
      clearInterval(i);
      off1();
      off2();
    };
  }, [load]);
  const act = async (path: string, body: Record<string, unknown>, ok?: string): Promise<void> => {
    setBusy(true);
    setMsg(null);
    try {
      await api.post(path, body);
      if (ok) setMsg({ ok: true, text: ok });
      setOtp('');
      setReason('');
      setBack(false);
    } catch (e) {
      setMsg({ ok: false, text: errText(e) });
    } finally {
      void LocationTracker.sync();
      await load();
      setBusy(false);
    }
  };

  const a = b?.active ?? null;
  const { here } = useTracker();
  const l = staffLang === 'en' ? 'en' : 'hi';
  const w = rideWhen(l);
  const [leaving, setLeaving] = useState<{ no: string; why: string } | null>(null);
  const offers = (b?.offers ?? []).map((o) => (
    <View key={o.rideNumber} style={styles.card}>
      {o.startsAt ? <Text style={styles.h2}>{sayStamp(o.startsAt, l)}</Text> : null}
      <Text style={styles.body}>
        {r.kind[o.kind]} · {rideKm(o)} km · {r.earn(o.earning)}
      </Text>
      <Text style={styles.body}>
        {o.pickup.label} → {o.drop.label}
      </Text>
      <Button label={r.take} loading={busy} onPress={() => void act(`/rider/rides/${o.rideNumber}/accept`, {}, r.taken)} />
      <Button label={w.busy} variant="ghost" disabled={busy} onPress={() => void act(`/rider/rides/${o.rideNumber}/decline`, {}, w.busyDone)} />
    </View>
  ));
  return (
    <ScrollView style={styles.screen} contentContainerStyle={{ padding: space[4], gap: space[3] }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }} colors={[colors.g700]} />}>
      <RiderBeacon lang={staffLang === 'en' ? 'en' : 'hi'} />
      <DealList lang={staffLang === 'en' ? 'en' : 'hi'} side="PROVIDER" done={false} onOpen={(number) => navigation.navigate('RiderDeal', { number })} />
      <Text style={styles.h1}>{r.board}</Text>
      {msg ? <Text style={msg.ok ? styles.ok : styles.err}>{msg.text}</Text> : null}
      {b && !b.ready.length ? (
        <View style={styles.warnCard}>
          <Text style={styles.body}>{r.notReady}</Text>
          <Button label={r.goVehicles} variant="secondary" onPress={() => navigation.navigate('RideVehicles')} />
        </View>
      ) : b && !b.onDuty ? (
        <View style={styles.warnCard}>
          <Text style={styles.body}>{r.offDuty}</Text>
        </View>
      ) : null}
      {a ? (
        <View style={[styles.card, { borderColor: colors.g600 }]}>
          <Text style={styles.h2}>
            {r.current} · {r.status[a.status]}
          </Text>
          <Text style={styles.body}>
            {r.kind[a.kind]} · {rideKm(a)} km · {r.earn(a.earning)}
          </Text>
          {a.customerName ? (
            <Text style={styles.body}>
              {r.customer}: {a.customerName}
            </Text>
          ) : null}
          <LiveMap label={r.mapTitle} height={240} trip={{ kind: 'RIDE', no: a.rideNumber, leg: a.status, me: true }} markers={[{ ...a.pickup, kind: 'pickup', label: r.pickup }, { ...a.drop, kind: 'pin', label: r.drop }, ...(here ? [{ ...here, kind: 'rider' as const, label: r.you }] : [])]} />
          <Text style={styles.body}>
            {r.pickup}: {a.pickup.label}
          </Text>
          <Button label={`${r.openMap} — ${r.pickup}`} variant="secondary" onPress={() => openWay(a.pickup)} />
          <Text style={styles.body}>
            {r.drop}: {a.drop.label}
          </Text>
          <Button label={`${r.openMap} — ${r.drop}`} variant="secondary" onPress={() => openWay(a.drop)} />
          {a.note ? <Text style={styles.help}>“{a.note}”</Text> : null}
          <TalkButtons lang={l} what="ride" refNo={a.rideNumber} label={r.talkCustomer} onChat={(id) => navigation.navigate('RiderChat', { id })} />
          {a.status === 'ACCEPTED' ? <Button label={r.arrived} loading={busy} onPress={() => void act(`/rider/rides/${a.rideNumber}/arrived`, {})} /> : null}
          {a.status === 'ACCEPTED' || a.status === 'ARRIVED' ? (
            <>
              <Text style={styles.label}>{r.otp}</Text>
              <TextInput style={styles.otp} value={otp} onChangeText={(x) => setOtp(x.replace(/\D/g, '').slice(0, 4))} keyboardType="number-pad" maxLength={4} accessibilityLabel={r.otp} />
              <Button label={r.start} disabled={otp.length !== 4} loading={busy} onPress={() => void act(`/rider/rides/${a.rideNumber}/start`, { otp })} />
              {back ? (
                <>
                  <Text style={styles.label}>{r.giveBackReason}</Text>
                  <TextInput style={styles.input} value={reason} onChangeText={setReason} maxLength={255} accessibilityLabel={r.giveBackReason} />
                  <Button label={r.giveBack} variant="secondary" disabled={reason.trim().length < 3} loading={busy} onPress={() => void act(`/rider/rides/${a.rideNumber}/give-back`, { reason: reason.trim() })} />
                </>
              ) : (
                <Button label={r.giveBack} variant="ghost" onPress={() => setBack(true)} />
              )}
            </>
          ) : null}
          {a.status === 'STARTED' ? <Button label={r.finish} loading={busy} onPress={() => void act(`/rider/rides/${a.rideNumber}/complete`, {}, r.done)} /> : null}
          <RideSos lang={staffLang === 'en' ? 'en' : 'hi'} rideNumber={a.rideNumber} />
        </View>
      ) : (
        <>
          <Text style={styles.h2}>{r.offers}</Text>
          {b && b.offers.length === 0 ? <Text style={styles.body}>{r.noOffers}</Text> : null}
          {offers}
        </>
      )}
      {a ? offers : null}
      {b?.upcoming?.length ? (
        <>
          <Text style={styles.h2}>{w.upcoming}</Text>
          {b.upcoming.map((x) => (
            <View key={x.rideNumber} style={styles.card}>
              {x.startsAt ? <Text style={styles.h2}>{sayStamp(x.startsAt, l)}</Text> : null}
              <Text style={styles.body}>
                {r.kind[x.kind]} · {x.pickup.label} → {x.drop.label} · {r.earn(x.earning)}
              </Text>
              {x.customerName ? <Text style={styles.body}>{r.customer}: {x.customerName}</Text> : null}
              {x.note ? <Text style={styles.help}>“{x.note}”</Text> : null}
              <TalkButtons lang={l} what="ride" refNo={x.rideNumber} label={r.talkCustomer} onChat={(id) => navigation.navigate('RiderChat', { id })} />
              {leaving?.no === x.rideNumber ? (
                <>
                  <Text style={styles.label}>{r.giveBackReason}</Text>
                  <TextInput style={styles.input} value={leaving.why} onChangeText={(why) => setLeaving({ no: x.rideNumber, why })} maxLength={255} accessibilityLabel={r.giveBackReason} />
                  <Button label={w.leave} variant="secondary" disabled={leaving.why.trim().length < 3} loading={busy} onPress={() => void act(`/rider/rides/${x.rideNumber}/give-back`, { reason: leaving.why.trim() }).then(() => setLeaving(null))} />
                </>
              ) : (
                <Button label={w.leave} variant="ghost" onPress={() => setLeaving({ no: x.rideNumber, why: '' })} />
              )}
            </View>
          ))}
        </>
      ) : null}
      {b?.history.length ? (
        <>
          <Text style={styles.h2}>{r.history}</Text>
          {b.history.map((h) => (
            <View key={h.rideNumber} style={styles.hist}>
              <Text style={[styles.body, { flex: 1 }]} numberOfLines={1}>
                {r.kind[h.kind]} · {h.drop.label}
              </Text>
              <Text style={styles.help}>
                {r.status[h.status]} · ₹{h.earning}
              </Text>
            </View>
          ))}
        </>
      ) : null}
      <DealList lang={staffLang === 'en' ? 'en' : 'hi'} side="PROVIDER" done onOpen={(number) => navigation.navigate('RiderDeal', { number })} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  h1: { fontFamily: font.bodySemi, fontSize: t.xl, color: colors.ink },
  h2: { fontFamily: font.bodySemi, fontSize: t.lg, color: colors.ink },
  body: { fontSize: t.body, color: colors.ink },
  help: { fontSize: t.sm, color: colors.ink3 },
  label: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ink },
  ok: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ok },
  err: { fontSize: t.body, color: colors.danger },
  card: { gap: space[2], borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, padding: space[3], backgroundColor: colors.card },
  warnCard: { gap: space[2], borderWidth: 1, borderColor: colors.warn, borderRadius: radius.lg, padding: space[3], backgroundColor: colors.card },
  input: { minHeight: 48, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.md, paddingHorizontal: space[3], fontSize: t.body, color: colors.ink, backgroundColor: colors.card },
  otp: { minHeight: 56, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.md, textAlign: 'center', fontSize: 28, letterSpacing: 10, color: colors.ink, backgroundColor: colors.card },
  hist: { flexDirection: 'row', gap: space[2], alignItems: 'center', paddingVertical: space[2], borderBottomWidth: 1, borderBottomColor: colors.line },
});
