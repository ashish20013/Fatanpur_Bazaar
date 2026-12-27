import React, { useCallback, useEffect, useState } from 'react';
import { AppState, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { RideView } from '@fb/shared-types';
import { RateService } from '../../components/ServiceFeedback';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { openRidePayment } from '../../services/gateway';
import { Button } from '../../components/Button';
import { PinPreview } from '../../components/MapPin';
import { RideSos } from '../../components/RideSos';
import { useSettings } from '../../store/settings';
import { useLang } from '../../store/lang';
import { ridesDict } from '../../i18n/rides';
import { colors, font, layout, radius, space, type as t } from '../../theme/tokens';

type Props = NativeStackScreenProps<CustomerStackParamList, 'RideDetail'>;
const LIVE = ['PENDING_PAYMENT', 'SEARCHING', 'ACCEPTED', 'ARRIVED', 'STARTED'];
const ON = ['ACCEPTED', 'ARRIVED', 'STARTED'];
/** straight distance for a hint only (never stored, never used for money) */
const km = (a: { lat: string; lng: string }, b: { lat: string; lng: string }): string => {
  const rad = (x: number): number => (x * Math.PI) / 180;
  const la1 = rad(Number(a.lat));
  const la2 = rad(Number(b.lat));
  const h = Math.sin((la2 - la1) / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(rad(Number(b.lng) - Number(a.lng)) / 2) ** 2;
  return (2 * 6371 * Math.asin(Math.sqrt(h))).toFixed(1);
};

/** v2 P10b (C163) — one ride: status, the 4-digit code, the rider, cancel with the fee shown first (same as the website). */
export default function RideDetailScreen({ route, navigation }: Props): React.JSX.Element {
  const { lang } = useLang();
  const settings = useSettings();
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

  return (
    <ScrollView style={styles.screen} contentContainerStyle={{ padding: space[4], paddingBottom: layout.bagBarH + space[8], gap: space[3] }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }} colors={[colors.g700]} />}>
      {v ? (
        <>
          <Text style={styles.help}>{v.rideNumber}</Text>
          <Text style={styles.h1}>{r.status[v.status]}</Text>
          {v.status === 'COMPLETED' ? <RateService lang={lang === 'en' ? 'en' : 'hi'} refNo={v.rideNumber} /> : null}
          <View style={styles.card}>
            <Text style={styles.body}>
              {r.kind[v.kind]} · {(v.distanceM / 1000).toFixed(1)} km · ₹{v.fare}
            </Text>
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
          {ON.includes(v.status) ? (
            <View style={styles.card} accessibilityLiveRegion="polite">
              <Text style={styles.strong}>{r.where}</Text>
              {v.riderAt ? (
                <>
                  <Text style={v.riderAt.stale ? styles.help : styles.ok}>{v.riderAt.stale ? r.whereStale : r.whereAgo(Math.floor((Date.now() - Date.parse(v.riderAt.at)) / 60_000))}</Text>
                  {v.status !== 'STARTED' ? <Text style={styles.body}>{r.whereFromPickup(km(v.riderAt, v.pickup))}</Text> : null}
                  <View style={v.riderAt.stale ? { opacity: 0.5 } : undefined}>
                    <PinPreview lat={Number(v.riderAt.lat)} lng={Number(v.riderAt.lng)} label={r.where} />
                  </View>
                </>
              ) : (
                <Text style={styles.help}>{r.whereNone}</Text>
              )}
              {settings.supportChatOn ? (
                <Button
                  label={r.talkRider}
                  variant="secondary"
                  onPress={() =>
                    void run(async () => {
                      const c = await api.post<{ id: number }>(`/chats/ride/${v.rideNumber}`, {});
                      navigation.navigate('Chat', { id: c.id });
                    })
                  }
                />
              ) : null}
            </View>
          ) : null}
          {ON.includes(v.status) ? <RideSos lang={lang === 'en' ? 'en' : 'hi'} rideNumber={v.rideNumber} /> : null}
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
