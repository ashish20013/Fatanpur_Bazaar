import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { dayWord, istIso, laterDays, laterTimes, rideWhen, sayTime } from '@fb/shared-types';
import type { RideOptionsView, RideQuote, RideVehicleKind, RideView, VillageOption } from '@fb/shared-types';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { openRidePayment } from '../../services/gateway';
import { requestLocationPermission } from '../../services/location';
import { acquireFix, registerFix } from '../../services/pin';
import { Button } from '../../components/Button';
import { LiveMap } from '../../components/map/LiveMap';
import { MapPin } from '../../components/MapPin';
import { useAuth } from '../../store/auth';
import { useLang } from '../../store/lang';
import { useSettings } from '../../store/settings';
import { ridesDict } from '../../i18n/rides';
import { RideLater } from '../../components/deals';
import { JoinButton } from '../../components/JoinButton';
import { colors, font, layout, radius, space, type as t } from '../../theme/tokens';
import { mapPost } from '../../store/mapMode';

type Props = NativeStackScreenProps<CustomerStackParamList, 'RideBook'>;
type Addr = { id: number; label: string; line1: string; villageId: number | null; villageName: string | null; villageNameHi: string | null; lat: number | null; lng: number | null; isServiceable: boolean; isDefault: boolean };
type Pt = { lat: number; lng: number; fixId?: number | null; auto?: boolean; villageId?: number | null; label: string };
const CENTER = { lat: 25.742, lng: 81.954 };

/** v2 P10b (C163) — book a ride: same steps and rules as the website (/sawari). The fare is the server's. */
export default function RideBookScreen({ navigation }: Props): React.JSX.Element {
  const { lang } = useLang();
  const settings = useSettings();
  const { user } = useAuth();
  const r = ridesDict[lang === 'en' ? 'en' : 'hi'];
  const [opts, setOpts] = useState<RideOptionsView | null>(null);
  const [addrs, setAddrs] = useState<Addr[]>([]);
  const [kind, setKind] = useState<RideVehicleKind>('BIKE');
  const [from, setFrom] = useState<'saved' | 'other'>('other');
  const [addrId, setAddrId] = useState<number | null>(null);
  const [pickup, setPickup] = useState<Pt | null>(null);
  const [pickupName, setPickupName] = useState('');
  const [drop, setDrop] = useState<{ lat: number; lng: number } | null>(null);
  const [dropName, setDropName] = useState('');
  const [note, setNote] = useState('');
  const l = lang === 'en' ? 'en' : 'hi';
  const w = rideWhen(l);
  const days = laterDays(opts?.daysAhead ?? 0);
  const [later, setLater] = useState<{ day: string; time: string } | null>(null);
  const [mapFor, setMapFor] = useState<'pickup' | 'drop' | null>(null);
  const [mapStart, setMapStart] = useState(CENTER);
  const [finding, setFinding] = useState(false);
  const located = useRef(false);
  const touched = useRef(false); // he has chosen himself: the phone no longer decides
  const [quote, setQuote] = useState<RideQuote | null>(null);
  /** the same trip with another vehicle needs no new measuring */
  const way = useRef<string | undefined>(undefined);
  const [pay, setPay] = useState<'WALLET' | 'ONLINE'>('WALLET');
  const [wallet, setWallet] = useState('0.00');
  const [online, setOnline] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    void api.get<RideOptionsView>('/rides/options').then((o) => {
      setOpts(o);
      if (o.kinds[0]) setKind(o.kinds[0].kind);
    }, () => setOpts(null));
    if (user) {
      void api.get<Addr[]>('/users/me/addresses').then((a) => {
        const ok = a.filter((x) => x.lat !== null && x.lng !== null && x.isServiceable);
        setAddrs(ok);
        if (ok.length) {
          if (!touched.current) setFrom((f) => (located.current ? f : 'saved'));
          setAddrId((ok.find((x) => x.isDefault) ?? ok[0]!).id);
        }
      }, () => undefined);
      void api.get<{ balance: string }>('/users/me/wallet?perPage=1').then((w) => setWallet(w.balance), () => undefined);
      void api.get<{ gateway: boolean }>('/payments/methods').then((m) => setOnline(Boolean(m.gateway)), () => undefined);
    }
  }, [user]);
  // C247 — the pickup is where the phone is, taken by itself; one button changes it
  const loggedIn = Boolean(user);
  const { gpsReadings, gpsMaxAgeSec, gpsThresholdM } = settings.map;
  useEffect(() => {
    let gone = false;
    const find = async (): Promise<void> => {
      if (!(await requestLocationPermission().catch(() => false)) || gone) return;
      setFinding(true);
      const g = await acquireFix({ readings: gpsReadings, timeoutMs: 15_000, maxAgeMs: gpsMaxAgeSec * 1000, thresholdM: gpsThresholdM });
      if (g.ok && !gone && !touched.current) {
        const { lat, lng } = g.reading;
        const [fixId, near] = await Promise.all([loggedIn ? registerFix(g.reading, 'OTHER') : null, api.get<{ villages?: VillageOption[] }>(`/service-area/villages?lat=${lat}&lng=${lng}`).catch(() => null)]);
        const v = near?.villages?.[0];
        if (!gone && !touched.current) {
          setPickup({ lat, lng, fixId, auto: true, villageId: v?.id ?? null, label: (lang === 'en' ? v?.name : (v?.nameHi ?? v?.name)) ?? (lang === 'en' ? 'Where I am now' : 'मैं अभी जहाँ हूँ') });
          located.current = true;
          setFrom('other');
        }
      }
      if (!gone) setFinding(false);
    };
    void find();
    return () => {
      gone = true;
    };
  }, [loggedIn, lang, gpsReadings, gpsMaxAgeSec, gpsThresholdM]);
  useEffect(() => setQuote(null), [kind, from, addrId, pickup, drop]);
  useEffect(() => {
    if (quote && Number(wallet) < Number(quote.fare) && online) setPay('ONLINE');
  }, [quote, wallet, online]);

  const thePickup = (): Pt | null => {
    if (from === 'saved') {
      const a = addrs.find((x) => x.id === addrId);
      return a ? { lat: a.lat!, lng: a.lng!, villageId: a.villageId, label: [a.line1, a.villageNameHi ?? a.villageName].filter(Boolean).join(', ').slice(0, 200) } : null;
    }
    return pickup ? { ...pickup, label: pickupName.trim() || pickup.label } : null;
  };
  const body = (): Record<string, unknown> | null => {
    const p = thePickup();
    if (!p || !drop || dropName.trim().length < 2) return null;
    return { kind, pickup: { lat: p.lat, lng: p.lng, label: p.label, villageId: p.villageId ?? null }, drop: { lat: drop.lat, lng: drop.lng, label: dropName.trim() } };
  };

  const openPickupMap = (): void => {
    touched.current = true;
    setMapStart(pickup ?? CENTER);
    setMapFor('pickup');
  };

  const getQuote = async (): Promise<void> => {
    const b = body();
    if (!b) return;
    setErr(null);
    setBusy(true);
    try {
      const q = await mapPost<RideQuote>('/rides/quote', { ...b, routeToken: way.current });
      way.current = q.routeToken;
      setQuote(q);
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const book = async (): Promise<void> => {
    const b = body();
    if (!b || !quote) return;
    if (!user) return navigation.navigate('Phone');
    setErr(null);
    setBusy(true);
    try {
      const p = thePickup();
      const v = await api.post<RideView>('/rides', { ...b, pickupFixId: from === 'other' ? (p?.fixId ?? null) : null, payMethod: pay, quotedFare: quote.fare, routeToken: quote.routeToken, ...(later ? { startsAt: istIso(later.day, later.time) } : {}), note: note.trim() || undefined });
      if (v.status === 'PENDING_PAYMENT') await openRidePayment(v.rideNumber);
      navigation.replace('RideDetail', { number: v.rideNumber });
    } catch (e) {
      setErr(errText(e));
      void getQuote();
    } finally {
      setBusy(false);
    }
  };

  if (opts && !opts.on) return <Text style={[styles.body, { padding: space[4] }]}>{r.off}</Text>;
  const p = thePickup();
  return (
    <ScrollView style={styles.screen} contentContainerStyle={{ padding: space[4], paddingBottom: layout.bagBarH + space[8], gap: space[3] }} keyboardShouldPersistTaps="handled">
      <JoinButton role="DELIVERY_BOY" />
      <Text style={styles.h1}>{r.title}</Text>
      <Text style={styles.help}>{r.intro}</Text>
      <View style={styles.row}>
        {(opts?.kinds ?? []).map((k) => (
          <Pressable key={k.kind} accessibilityRole="radio" accessibilityState={{ selected: kind === k.kind }} onPress={() => setKind(k.kind)} style={[styles.chip, kind === k.kind && styles.chipOn]}>
            <Text style={[styles.chipText, kind === k.kind && styles.chipTextOn]}>{r.kind[k.kind]}</Text>
            <Text style={styles.help}>{r.perKm(k.ratePerKm)}</Text>
          </Pressable>
        ))}
      </View>
      {opts ? <Text style={styles.help}>{r.minFare(opts.minFare)}</Text> : null}

      <View style={styles.card}>
        <Text style={styles.h2}>{r.pickup}</Text>
        {addrs.length ? (
          <View style={styles.row}>
            <Pressable accessibilityRole="radio" accessibilityState={{ selected: from === 'saved' }} onPress={() => { touched.current = true; setFrom('saved'); }} style={[styles.chip, from === 'saved' && styles.chipOn]}>
              <Text style={[styles.chipText, from === 'saved' && styles.chipTextOn]}>{r.pickupSaved}</Text>
            </Pressable>
            <Pressable accessibilityRole="radio" accessibilityState={{ selected: from === 'other' }} onPress={() => { touched.current = true; setFrom('other'); }} style={[styles.chip, from === 'other' && styles.chipOn]}>
              <Text style={[styles.chipText, from === 'other' && styles.chipTextOn]}>{r.pickupOther}</Text>
            </Pressable>
          </View>
        ) : null}
        {from === 'saved' && addrs.length ? (
          addrs.map((a) => (
            <Pressable key={a.id} accessibilityRole="radio" accessibilityState={{ selected: addrId === a.id }} onPress={() => setAddrId(a.id)} style={[styles.addr, addrId === a.id && styles.chipOn]}>
              <Text style={styles.body}>
                {a.label} — {a.line1}
                {a.villageNameHi || a.villageName ? `, ${a.villageNameHi ?? a.villageName}` : ''}
              </Text>
            </Pressable>
          ))
        ) : (
          <>
            {pickup ? (
              <>
                <LiveMap label={r.pickup} height={180} markers={[{ lat: pickup.lat, lng: pickup.lng, kind: 'pickup', label: r.pickup }]} />
                <Text style={styles.help}>{pickup.auto ? r.pickupHere : r.pickupDone}</Text>
              </>
            ) : finding ? (
              <Text style={styles.help}>{r.finding}</Text>
            ) : null}
            <Button label={pickup ? r.pickupChange : r.pickupPick} variant={pickup ? 'secondary' : 'primary'} onPress={openPickupMap} />
            <Text style={styles.label}>{r.pickupName}</Text>
            <TextInput style={styles.input} value={pickupName} onChangeText={setPickupName} maxLength={200} accessibilityLabel={r.pickupName} />
          </>
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.h2}>{r.drop}</Text>
        {drop ? <LiveMap label={r.drop} height={200} markers={[...(p ? [{ lat: p.lat, lng: p.lng, kind: 'pickup' as const, label: r.pickup }] : []), { lat: drop.lat, lng: drop.lng, kind: 'pin', label: r.drop }]} /> : null}
        <Button
          label={drop ? r.dropChange : r.dropPick}
          variant={drop ? 'secondary' : 'primary'}
          disabled={!p}
          onPress={() => {
            setMapStart(drop ?? (p ? { lat: p.lat, lng: p.lng } : CENTER));
            setMapFor('drop');
          }}
        />
        <Text style={styles.label}>{r.dropName}</Text>
        <TextInput style={styles.input} value={dropName} onChangeText={setDropName} maxLength={200} accessibilityLabel={r.dropName} />
        <Text style={styles.label}>{r.note}</Text>
        <TextInput style={styles.input} value={note} onChangeText={setNote} maxLength={200} accessibilityLabel={r.note} />
      </View>

      {days.length ? (
        <View style={styles.card}>
          <Text style={styles.h2}>{w.when}</Text>
          <View style={styles.row}>
            {[false, true].map((x) => (
              <Pressable key={String(x)} accessibilityRole="radio" accessibilityState={{ selected: Boolean(later) === x }} onPress={() => setLater(x ? (later ?? { day: days[0]!, time: laterTimes(days[0]!)[0]! }) : null)} style={[styles.chip, Boolean(later) === x && styles.chipOn]}>
                <Text style={[styles.chipText, Boolean(later) === x && styles.chipTextOn]}>{x ? w.later : w.now}</Text>
              </Pressable>
            ))}
          </View>
          {later ? (
            <>
              <Text style={styles.label}>{w.day}</Text>
              <View style={styles.row}>
                {days.map((d) => (
                  <Pressable key={d} accessibilityRole="radio" accessibilityState={{ selected: later.day === d }} onPress={() => setLater({ day: d, time: laterTimes(d).includes(later.time) ? later.time : laterTimes(d)[0]! })} style={[styles.chip, later.day === d && styles.chipOn]}>
                    <Text style={[styles.chipText, later.day === d && styles.chipTextOn]}>{dayWord(d, l)}</Text>
                  </Pressable>
                ))}
              </View>
              <Text style={styles.label}>{w.time}</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space[2] }}>
                {laterTimes(later.day).map((x) => (
                  <Pressable key={x} accessibilityRole="radio" accessibilityState={{ selected: later.time === x }} onPress={() => setLater({ ...later, time: x })} style={[styles.chip, later.time === x && styles.chipOn]}>
                    <Text style={[styles.chipText, later.time === x && styles.chipTextOn]}>{sayTime(x, l)}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            </>
          ) : null}
        </View>
      ) : null}

      {!quote ? (
        <>
          <Button label={r.getFare} disabled={!body()} loading={busy} onPress={() => void getQuote()} />
          {body() ? null : <Text style={styles.help}>{!thePickup() ? w.needFrom : drop ? w.needName : w.needTo}</Text>}
        </>
      ) : (
        <View style={[styles.card, { borderColor: colors.g600 }]}>
          <View style={[styles.row, { justifyContent: 'space-between' }]}>
            <Text style={styles.body}>
              {r.fare} · {r.dist((quote.distanceM / 1000).toFixed(1))}
            </Text>
            <Text style={styles.fare}>₹{quote.fare}</Text>
          </View>
          {quote.distanceKind === 'STRAIGHT' ? <Text style={styles.help}>{r.straight}</Text> : null}
          {later ? <Text style={styles.label}>{dayWord(later.day, l)} · {sayTime(later.time, l)}</Text> : <Text style={quote.ridersOnline ? styles.ok : styles.help}>{quote.ridersOnline ? r.ridersOn(quote.ridersOnline) : r.noRiders}</Text>}
          {user ? (
            <>
              <Pressable accessibilityRole="radio" accessibilityState={{ selected: pay === 'WALLET' }} onPress={() => setPay('WALLET')} style={[styles.addr, pay === 'WALLET' && styles.chipOn]}>
                <Text style={styles.body}>{r.payWallet(wallet)}</Text>
              </Pressable>
              {online ? (
                <Pressable accessibilityRole="radio" accessibilityState={{ selected: pay === 'ONLINE' }} onPress={() => setPay('ONLINE')} style={[styles.addr, pay === 'ONLINE' && styles.chipOn]}>
                  <Text style={styles.body}>{r.payOnline}</Text>
                </Pressable>
              ) : null}
            </>
          ) : null}
          <Button label={user ? r.book(quote.fare) : r.login} loading={busy} onPress={() => void book()} />
        </View>
      )}
      {err ? <Text style={styles.err}>{err}</Text> : null}
      <RideLater lang={lang === 'en' ? 'en' : 'hi'} loggedIn={!!user} onLogin={() => navigation.navigate('Phone')} onOpen={(number) => navigation.navigate('Deal', { number })} />
      <MapPin
        visible={mapFor !== null}
        start={mapStart}
        onClose={() => setMapFor(null)}
        onPick={(x) => {
          // not moved → it stays what the phone said
          if (mapFor === 'pickup') setPickup((o) => (x.moved || !o ? { lat: x.lat, lng: x.lng, fixId: null, label: lang === 'en' ? 'Pin on the map' : 'नक्शे पर लगाई जगह' } : o));
          else setDrop({ lat: x.lat, lng: x.lng });
          setMapFor(null);
        }}
      />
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
  err: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.danger },
  fare: { fontFamily: font.bodySemi, fontSize: t.xl, color: colors.ink },
  card: { gap: space[2], borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, padding: space[3], backgroundColor: colors.card },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], alignItems: 'center' },
  chip: { minHeight: 48, justifyContent: 'center', paddingHorizontal: space[3], paddingVertical: space[1], borderWidth: 1, borderColor: colors.line2, borderRadius: radius.md, backgroundColor: colors.card },
  chipOn: { borderColor: colors.g700, backgroundColor: colors.g50 },
  chipText: { fontSize: t.body, color: colors.ink },
  chipTextOn: { fontFamily: font.bodySemi, color: colors.g800 },
  addr: { minHeight: 48, justifyContent: 'center', padding: space[2], borderWidth: 1, borderColor: colors.line, borderRadius: radius.md },
  input: { minHeight: 48, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.md, paddingHorizontal: space[3], fontSize: t.body, color: colors.ink, backgroundColor: colors.card },
});
