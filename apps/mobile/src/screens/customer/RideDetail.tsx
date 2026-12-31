import React, { useCallback, useEffect, useState } from 'react';
import { AppState, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { rideKm, metresApart, type RideView, rideWhen, sayStamp } from '@fb/shared-types';
import { RateService } from '../../components/ServiceFeedback';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { openRidePayment } from '../../services/gateway';
import { Button } from '../../components/Button';
import { LiveMap } from '../../components/map/LiveMap';
import { onAlert } from '../../services/socket';
import { RideSos } from '../../components/RideSos';
import { TalkButtons } from '../../components/TalkButtons';
import { useLang } from '../../store/lang';
import { ridesDict } from '../../i18n/rides';
import { colors, font, layout, radius, space, type as t } from '../../theme/tokens';

type Props = NativeStackScreenProps<CustomerStackParamList, 'RideDetail'>;
const LIVE = ['PENDING_PAYMENT', 'SEARCHING', 'ACCEPTED', 'ARRIVED', 'STARTED'];
const ON = ['ACCEPTED', 'ARRIVED', 'STARTED'];
const pt = (p: { lat: string; lng: string }): { lat: number; lng: number } => ({ lat: Number(p.lat), lng: Number(p.lng) });

/** v2 P10b (C163) — one ride: status, the 4-digit code, the rider, cancel with the fee shown first (same as the website). */
export default function RideDetailScreen({ route, navigation }: Props): React.JSX.Element {
  const { lang } = useLang();
  const r = ridesDict[lang === 'en' ? 'en' : 'hi'];
  const no = route.params.number;
  const [v, setV] = useState<RideView | null>(null);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => {
    try {
      const x = await api.get<RideView>(`/rides/${no}`);
      setV(x.status === 'PENDING_PAYMENT' ? await api.post<RideView>(`/rides/${no}/check`, {}) : x);
    } catch (e) {
      setErr(errText(e));
    }
  }, [no]);
  useEffect(() => {
    void load();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void load();
    });
    return () => sub.remove();
  }, [load]);
  useEffect(() => {
    if (!v || !LIVE.includes(v.status)) return;
    const i = setInterval(() => void load(), 10_000);
    return () => clearInterval(i);
  }, [v, load]);
  // he moves on the map as he drives; the question every 10 s is only for a weak connection
  useEffect(() => {
    const off1 = onAlert('ride.location', (p) => {
      if (p.rideNumber === no) setV((o) => (o ? { ...o, riderAt: { lat: String(p.lat), lng: String(p.lng), at: new Date().toISOString(), accuracyM: null, stale: false } } : o));
    });
    const off2 = onAlert('ride.update', () => void load());
    return () => {
      off1();
      off2();
    };
  }, [no, load]);
  const run = async (fn: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const l = lang === 'en' ? 'en' : 'hi';
  // booked for later: nobody is on the way yet, there is nothing to watch on a map
  const ahead = v !== null && v.status === 'ACCEPTED' && v.startsAt !== null && Date.parse(v.startsAt) - Date.now() > 45 * 60_000;
  return (
    <ScrollView style={styles.screen} contentContainerStyle={{ padding: space[4], paddingBottom: layout.bagBarH + space[8], gap: space[3] }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }} colors={[colors.g700]} />}>
      {v ? (
        <>
          <Text style={styles.help}>{v.rideNumber}</Text>
          <Text style={styles.h1}>{ahead ? rideWhen(l).booked : r.status[v.status]}</Text>
          {v.status === 'COMPLETED' ? <RateService lang={lang === 'en' ? 'en' : 'hi'} refNo={v.rideNumber} /> : null}
          <View style={styles.card}>
            <Text style={styles.body}>
              {r.kind[v.kind]} · {rideKm(v)} km · ₹{v.fare}
            </Text>
            {v.startsAt ? (
              <Text style={styles.strong}>
                {rideWhen(l).at}: {sayStamp(v.startsAt, l)}
              </Text>
            ) : null}
            <Text style={styles.body}>
              {r.pickup}: {v.pickup.label}
            </Text>
            <Text style={styles.body}>
              {r.drop}: {v.drop.label}
            </Text>
            {v.distanceKind === 'STRAIGHT' ? <Text style={styles.help}>{r.straight}</Text> : null}
            {Number(v.amountPaid) > 0 ? <Text style={styles.help}>{r.paid(v.amountPaid)}</Text> : null}
            {Number(v.refunded) > 0 ? <Text style={styles.ok}>{r.refunded(v.refunded)}</Text> : null}
            {v.cancelReason ? <Text style={styles.help}>{v.cancelReason}</Text> : null}
          </View>
          {v.otp ? (
            <View style={[styles.card, styles.codeCard]} accessibilityLiveRegion="polite">
              <Text style={styles.body}>{r.code}</Text>
              <Text style={styles.code}>{v.otp}</Text>
            </View>
          ) : null}
          {v.rider ? (
            <View style={styles.card}>
              <Text style={styles.body}>
                {r.rider}: {v.rider.name}
              </Text>
              <Text style={styles.body}>
                {r.vehicle}: {v.rider.vehicleNo} · {v.rider.vehicleModel}
                {v.rider.colour ? ` · ${v.rider.colour}` : ''}
              </Text>
            </View>
          ) : null}
          {ahead ? <TalkButtons lang={l} what="ride" refNo={v.rideNumber} label={r.talkRider} onChat={(id) => navigation.navigate('Chat', { id })} /> : null}
          {ON.includes(v.status) && !ahead ? (
            <View style={styles.card} accessibilityLiveRegion="polite">
              <Text style={styles.strong}>{r.where}</Text>
              {v.riderAt ? (
                <>
                  <Text style={v.riderAt.stale ? styles.help : styles.ok}>{v.riderAt.stale ? r.whereStale : r.whereAgo(Math.floor((Date.now() - Date.parse(v.riderAt.at)) / 60_000))}</Text>
                  {v.status !== 'STARTED' ? <Text style={styles.body}>{r.whereFromPickup((metresApart(pt(v.riderAt), pt(v.pickup)) / 1000).toFixed(1))}</Text> : null}
                </>
              ) : (
                <Text style={styles.help}>{r.whereNone}</Text>
              )}
              {/* before the start he is coming to the pickup; afterwards only the way to the drop matters */}
              <LiveMap
                label={r.where}
                height={260}
                trip={{ kind: 'RIDE', no: v.rideNumber, leg: v.status }}
                markers={[
                  ...(v.status === 'STARTED' ? [] : [{ ...v.pickup, kind: 'pickup' as const, label: r.pickup }]),
                  { ...v.drop, kind: 'pin', label: r.drop },
                  ...(v.riderAt ? [{ lat: v.riderAt.lat, lng: v.riderAt.lng, kind: 'rider' as const, label: r.rider, stale: v.riderAt.stale }] : []),
                ]}
              />
              <TalkButtons lang={l} what="ride" refNo={v.rideNumber} label={r.talkRider} onChat={(id) => navigation.navigate('Chat', { id })} />
            </View>
          ) : null}
          {ON.includes(v.status) && !ahead ? <RideSos lang={lang === 'en' ? 'en' : 'hi'} rideNumber={v.rideNumber} /> : null}
          {v.status === 'PENDING_PAYMENT' ? <Button label={r.payNow} loading={busy} onPress={() => void run(() => openRidePayment(v.rideNumber))} /> : null}
          {v.canCancel ? (
            sure ? (
              <View style={[styles.card, { borderColor: colors.danger }]}>
                <Text style={styles.body}>{Number(v.cancelFeeNow) > 0 ? r.cancelFee(v.cancelFeeNow) : r.cancelFree}</Text>
                <Button label={r.cancelSure} variant="secondary" loading={busy} onPress={() => void run(async () => setV(await api.post<RideView>(`/rides/${v.rideNumber}/cancel`, {})))} />
              </View>
            ) : (
              <Button label={r.cancel} variant="ghost" onPress={() => setSure(true)} />
            )
          ) : null}
        </>
      ) : null}
      {err ? <Text style={styles.err}>{err}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  h1: { fontFamily: font.bodySemi, fontSize: t.xl, color: colors.ink },
  body: { fontSize: t.body, color: colors.ink },
  help: { fontSize: t.sm, color: colors.ink3 },
  strong: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ink },
  ok: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ok },
  err: { fontSize: t.body, color: colors.danger },
  card: { gap: space[1], borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, padding: space[3], backgroundColor: colors.card },
  codeCard: { alignItems: 'center', borderColor: colors.g600, backgroundColor: colors.g50 },
  code: { fontFamily: font.bodySemi, fontSize: 40, letterSpacing: 12, color: colors.ink },
});
