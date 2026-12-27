import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { CARE_TYPES, sayDay, sayTime, type CareBookingView, type CareCentreCard, type CareHow, type CareServiceCard, type CareSlot, type CareType } from '@fb/shared-types';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { Button } from '../../components/Button';
import { ErrorState } from '../../components/EmptyState';
import { Input } from '../../components/Input';
import { JoinButton } from '../../components/JoinButton';
import { CarePic, istDay } from '../../components/care/bits';
import { AddressPick, Choice, RxPhoto, Tick, rs, styles, useAddresses, type L } from '../../components/medical/bits';
import { careDict } from '../../i18n/care';
import { useAuth } from '../../store/auth';
import { useLang } from '../../store/lang';
import { useSettings } from '../../store/settings';
import { space } from '../../theme/tokens';

type Found = { items: CareServiceCard[]; total: number };
/** kept while he signs in or looks elsewhere in the app; one centre at a time */
let kept: CareServiceCard[] = [];

/** v2 P14h (C212, C213) — tests of verified centres, a time, and how it is done (same as the website /jaanch). */
export default function LabsScreen({ navigation }: NativeStackScreenProps<CustomerStackParamList, 'Labs'>): React.JSX.Element {
  const lang: L = useLang().lang === 'en' ? 'en' : 'hi';
  const m = careDict[lang];
  const { user } = useAuth();
  const [centres, setCentres] = useState<CareCentreCard[] | null>(null);
  const [found, setFound] = useState<Found>({ items: [], total: 0 });
  const [types, setTypes] = useState<CareType[]>([]);
  const [q, setQ] = useState('');
  const [type, setType] = useState<CareType | null>(null);
  const [bag, setBag] = useState<CareServiceCard[]>(kept);
  const [swap, setSwap] = useState<CareServiceCard | null>(null);
  const [booking, setBooking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const list = useCallback((text: string, ty: CareType | null, page = 1) => api.get<Found>(`/care/services?page=${page}&q=${encodeURIComponent(text.trim())}${ty ? `&type=${ty}` : ''}`), []);
  const load = useCallback(async () => {
    try {
      const [c, f] = await Promise.all([api.get<CareCentreCard[]>('/care/centres'), list('', null)]);
      setCentres(c);
      setFound(f);
      setType(null);
      setTypes(CARE_TYPES.filter((t) => f.items.length < f.total || f.items.some((s) => s.type === t)));
      setErr(null);
    } catch (e) {
      setErr(errText(e, lang === 'en'));
    }
  }, [lang, list]);
  useEffect(() => void load(), [load]);
  const find = async (text: string, ty: CareType | null, page = 1): Promise<void> => {
    setErr(null);
    setBusy(true);
    try {
      const x = await list(text, ty, page);
      setFound(page === 1 ? x : { total: x.total, items: [...found.items, ...x.items.filter((i) => !found.items.some((o) => o.id === i.id))] });
    } catch (e) {
      setErr(errText(e, lang === 'en'));
    } finally {
      setBusy(false);
    }
  };
  const keep = (b: CareServiceCard[]): void => {
    kept = b;
    setBag(b);
    if (!b.length) setBooking(false);
  };
  const has = (id: number): boolean => bag.some((b) => b.id === id);
  const tap = (s: CareServiceCard): void => {
    if (has(s.id)) return keep(bag.filter((b) => b.id !== s.id));
    if (bag.length && bag[0]!.centre.id !== s.centre.id) return setSwap(s);
    keep([...bag, s]);
  };
  if (err && !centres) return <ErrorState message={err} onRetry={() => void load()} />;
  if (booking && bag.length)
    return (
      <BookForm
        lang={lang}
        bag={bag}
        myName={user?.name ?? ''}
        onDrop={(id) => keep(bag.filter((b) => b.id !== id))}
        onBack={() => setBooking(false)}
        onDone={(number) => {
          keep([]);
          navigation.navigate('LabBooking', { number });
        }}
      />
    );
  return (
    <View style={styles.screen}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[styles.pad, bag.length ? null : { paddingBottom: space[8] * 3 }]}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void load().finally(() => setRefreshing(false));
            }}
          />
        }
      >
        <JoinButton role="SELLER" category={{ slug: 'jaanch-kendra', name: m.title }} label={m.join} />
        <Text style={styles.h1}>{m.title}</Text>
        <Text style={styles.help}>{m.lead}</Text>
        <Input label={m.search} value={q} maxLength={60} onChangeText={setQ} />
        <Button label={m.find} variant="secondary" loading={busy} onPress={() => void find(q, type)} />
        {types.length > 1 ? (
          <View style={styles.row}>
            {[null, ...types].map((x) => (
              <Choice
                key={x ?? 'all'}
                label={x ? m.types[x] : m.all}
                on={type === x}
                onPress={() => {
                  setType(x);
                  void find(q, x);
                }}
              />
            ))}
          </View>
        ) : null}
        {err ? <Text style={styles.err}>{err}</Text> : null}
        {centres && !found.items.length ? <Text style={[styles.card, styles.text]}>{centres.length ? m.none : m.noneYet}</Text> : null}
        {found.items.map((s) => (
          <View key={s.id} style={styles.card}>
            <View style={{ flexDirection: 'row', gap: space[3] }}>
              <CarePic type={s.type} />
              <View style={{ flex: 1 }}>
                <View style={styles.between}>
                  <Text style={[styles.strong, { flex: 1 }]}>{s.name}</Text>
                  <Text style={styles.strong}>₹{rs(s.price)}</Text>
                </View>
                {s.detail ? <Text style={styles.help}>{s.detail}</Text> : null}
                <Text style={styles.small}>
                  {m.reportIn(s.reportHours)}
                  {s.prep ? ` · ${s.prep}` : ''}
                </Text>
              </View>
            </View>
            <View style={styles.between}>
              <View style={{ flex: 1 }}>
                <Text style={styles.strong}>{s.centre.name}</Text>
                {s.rxRequired ? <Text style={styles.warn}>{m.rx}</Text> : s.atHome && s.centre.homeFee !== null ? <Text style={styles.ok}>{m.atHome}</Text> : null}
              </View>
              {s.centre.isOpen ? <Button label={has(s.id) ? `✓ ${m.added}` : m.add} variant={has(s.id) ? 'primary' : 'secondary'} fullWidth={false} onPress={() => tap(s)} /> : <Text style={styles.help}>{m.shut}</Text>}
            </View>
            {swap?.id === s.id ? (
              <View style={[styles.card, styles.hot]}>
                <Text style={styles.text}>{m.swap(bag[0]?.centre.name ?? '')}</Text>
                <Button
                  label={m.swapYes}
                  onPress={() => {
                    keep([s]);
                    setSwap(null);
                  }}
                />
                <Button label={m.swapNo} variant="ghost" onPress={() => setSwap(null)} />
              </View>
            ) : null}
          </View>
        ))}
        {found.items.length < found.total ? <Button label={m.more} variant="ghost" loading={busy} onPress={() => void find(q, type, Math.floor(found.items.length / 24) + 1)} /> : null}
        {centres?.length ? <Text style={styles.h2}>{m.centres}</Text> : null}
        {centres?.map((c) => (
          <View key={c.id} style={styles.card}>
            <Text style={styles.strong}>
              {c.name}
              {c.isOpen ? '' : ` · ${m.shut}`}
            </Text>
            <Text style={styles.help}>
              {m.kinds[c.kind]}
              {c.address ? ` · ${c.address}` : ''}
            </Text>
            <Text style={styles.help}>{m.hours(sayTime(c.openFrom, lang), sayTime(c.openTo, lang))}</Text>
            <Text style={styles.small}>
              {m.regNo} {c.regNo} · {c.doctor}
            </Text>
          </View>
        ))}
        <Text style={[styles.card, styles.help]}>{m.law}</Text>
      </ScrollView>
      {bag.length ? (
        <View style={[styles.card, styles.hot, styles.between, { flexDirection: 'row', margin: space[3] }]}>
          <View style={{ flex: 1 }}>
            <Text style={styles.strong}>{m.bagLine(bag.length, rs(bag.reduce((x, b) => x + Number(b.price), 0)))}</Text>
            <Text style={styles.small} numberOfLines={1}>
              {bag[0]!.centre.name}
            </Text>
          </View>
          <Button label={m.next} fullWidth={false} onPress={() => (user ? setBooking(true) : navigation.navigate('Phone'))} />
        </View>
      ) : null}
    </View>
  );
}

function BookForm({ lang, bag, myName, onDrop, onBack, onDone }: { lang: L; bag: CareServiceCard[]; myName: string; onDrop: (id: number) => void; onBack: () => void; onDone: (no: string) => void }): React.JSX.Element {
  const m = careDict[lang];
  const a = useAddresses(true);
  const daysAhead = useSettings().careDays;
  const centre = bag[0]!.centre;
  const hows = (['HOME', 'VISIT', 'RIDE'] as const).filter((h) => h === 'VISIT' || (h === 'HOME' ? centre.homeFee !== null && bag.every((b) => b.atHome) : centre.rideFee !== null));
  const [picked, setHow] = useState<CareHow>(hows[0]!);
  const how = hows.includes(picked) ? picked : hows[0]!;
  const [day, setDay] = useState(istDay(0));
  const [slots, setSlots] = useState<CareSlot[] | null>(null);
  const [time, setTime] = useState('');
  const [p, setP] = useState({ name: myName, age: '', sex: '' as '' | 'M' | 'F' | 'O' });
  const [rxId, setRxId] = useState<number | null>(null);
  const [paper, setPaper] = useState(false);
  const [oath, setOath] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let on = true;
    setSlots(null);
    api.get<CareSlot[]>(`/care/centres/${centre.id}/slots?date=${day}`).then(
      (x) => {
        if (!on) return;
        setSlots(x);
        setTime((t) => (x.some((s) => s.time === t) ? t : ''));
        // nothing left today: show tomorrow straight away
        if (!x.length && day === istDay(0) && !tick) setDay(istDay(1));
      },
      (e) => {
        if (!on) return;
        setSlots([]);
        setErr(errText(e, lang === 'en'));
      },
    );
    return () => {
      on = false;
    };
  }, [centre.id, day, tick, lang]);
  const needRx = bag.some((b) => b.rxRequired);
  const usg = bag.some((b) => b.type === 'ULTRASOUND');
  const needAddr = how !== 'VISIT' || paper;
  const fee = Number((how === 'HOME' ? centre.homeFee : how === 'RIDE' ? centre.rideFee : null) ?? 0);
  const paperFee = paper ? Number(centre.paperFee ?? 0) : 0;
  const goods = bag.reduce((x, b) => x + Number(b.price), 0);
  const ok = Boolean(time && p.name.trim().length >= 2 && p.age !== '' && Number(p.age) <= 120 && p.sex && (!needAddr || a.id) && (!needRx || rxId) && (!usg || oath));
  const say = (r: string | null): string => (Number(r ?? 0) > 0 ? m.extra(rs(r!)) : m.free);
  const book = async (): Promise<void> => {
    setErr(null);
    setBusy(true);
    try {
      const v = await api.post<CareBookingView>('/care/bookings', { centreId: centre.id, serviceIds: bag.map((b) => b.id), how, date: day, time, patient: { name: p.name.trim(), age: Number(p.age), sex: p.sex }, addressId: needAddr ? a.id : undefined, rxId: rxId ?? undefined, wantPaper: paper, note: note.trim() || undefined, noSexTest: usg ? true : undefined });
      onDone(v.bookingNo);
    } catch (e) {
      setErr(errText(e, lang === 'en'));
      setTick((n) => n + 1); // somebody may have taken the time
      setBusy(false);
    }
  };
  const row = (label: string, n: number, big = false): React.JSX.Element => (
    <View style={styles.between}>
      <Text style={big ? styles.h2 : styles.text}>{label}</Text>
      <Text style={big ? styles.h2 : styles.text}>₹{rs(n)}</Text>
    </View>
  );
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.pad} keyboardShouldPersistTaps="handled">
      <Button label={`← ${m.back}`} variant="ghost" onPress={onBack} />
      <View style={styles.card}>
        <Text style={styles.h2}>{m.yours}</Text>
        <Text style={styles.help}>{centre.name}</Text>
        {bag.map((b) => (
          <View key={b.id} style={styles.between}>
            <View style={{ flex: 1 }}>
              <Text style={styles.strong}>
                {b.name} · ₹{rs(b.price)}
              </Text>
              {b.prep ? <Text style={styles.help}>{b.prep}</Text> : null}
            </View>
            <Button label={m.dropIt} variant="ghost" size="sm" fullWidth={false} onPress={() => onDrop(b.id)} />
          </View>
        ))}
      </View>
      <Text style={styles.strong}>{m.how}</Text>
      {hows.map((h) => (
        <Choice key={h} label={`${m.hows[h]} · ${say(h === 'HOME' ? centre.homeFee : h === 'RIDE' ? centre.rideFee : null)}`} on={how === h} onPress={() => setHow(h)} />
      ))}
      <Text style={styles.strong}>{m.day}</Text>
      <View style={styles.row}>
        {Array.from({ length: daysAhead + 1 }, (_, i) => istDay(i)).map((d, i) => (
          <Choice key={d} label={i === 0 ? m.today : i === 1 ? m.tomorrow : sayDay(d, lang)} on={day === d} onPress={() => setDay(d)} />
        ))}
      </View>
      <Text style={styles.strong}>{how === 'VISIT' ? m.time : m.timeHome}</Text>
      {slots === null ? (
        <Text style={styles.help}>…</Text>
      ) : slots.length ? (
        <View style={styles.row}>
          {slots.map((s) => (
            <Choice key={s.time} label={sayTime(s.time, lang)} on={time === s.time} onPress={() => setTime(s.time)} />
          ))}
        </View>
      ) : (
        <Text style={styles.help}>{m.noTime}</Text>
      )}
      <Text style={styles.strong}>{m.patient}</Text>
      <Input label={m.pName} maxLength={100} value={p.name} onChangeText={(name) => setP({ ...p, name })} />
      <Input label={m.pAge} keyboardType="number-pad" maxLength={3} value={p.age} onChangeText={(x) => setP({ ...p, age: x.replace(/\D/g, '') })} />
      <View style={styles.row}>
        {(['F', 'M', 'O'] as const).map((x) => (
          <Choice key={x} label={m.sexes[x]} on={p.sex === x} onPress={() => setP({ ...p, sex: x })} />
        ))}
      </View>
      {centre.paperFee !== null ? <Tick label={`${m.paper} · ${say(centre.paperFee)}`} on={paper} onChange={setPaper} /> : null}
      {needAddr ? <AddressPick lang={lang} a={a} label={m.addr} /> : null}
      <View style={styles.card}>
        <Text style={styles.text}>{needRx ? m.rxNeed : m.rxMaybe}</Text>
        <RxPhoto lang={lang} value={rxId} onChange={setRxId} path="/care/rx" />
      </View>
      <Input label={m.note} placeholder={m.noteHint} maxLength={300} value={note} onChangeText={setNote} />
      {usg ? <Tick label={m.oath} on={oath} onChange={setOath} /> : null}
      <View style={styles.card}>
        {row(m.tests, goods)}
        {fee > 0 ? row(m.trip[how], fee) : null}
        {paperFee > 0 ? row(m.paperFee, paperFee) : null}
        {row(m.total, goods + fee + paperFee, true)}
      </View>
      <Button label={m.bookIt} size="lg" loading={busy} disabled={!ok} onPress={() => void book()} />
      {err ? <Text style={styles.err}>{err}</Text> : null}
      <Text style={styles.small}>{m.payNote}</Text>
    </ScrollView>
  );
}
