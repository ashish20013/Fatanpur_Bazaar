import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, ScrollView, Text, Vibration, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { CARE_DAY_TYPES, CARE_REPORT_TYPES, CARE_RX_TYPES, HOME_TYPES, sayDay, type CareBookingListItem, type CareCentreMine, type CareServiceMine, type CareType } from '@fb/shared-types';
import { PhotoPick } from '../../components/ServiceFeedback';
import type { SellerStackParamList } from '../../navigation/SellerStack';
import { api, errText } from '../../services/api';
import { onSocketEvent } from '../../services/socket';
import { Button } from '../../components/Button';
import { ErrorState } from '../../components/EmptyState';
import { Input } from '../../components/Input';
import { DeptPicker } from '../../components/DeptPicker';
import { KycDocs } from '../../components/KycDocs';
import { CarePic } from '../../components/care/bits';
import { CareRows } from '../../components/care/CareRoom';
import { Choice, Tick, moneyText, rs, styles, type L } from '../../components/medical/bits';
import { careWords } from '../../i18n/care';
import { useLang } from '../../store/lang';
import { space } from '../../theme/tokens';
import { usePull } from '../../hooks/usePull';

type Setup = { isOpen: boolean; openFrom: string; openTo: string; offDays: number[]; slotMin: number; slotCap: number; homeOn: boolean; homeFee: number; rideOn: boolean; rideFee: number; paperOn: boolean; paperFee: number; ambulanceOn: boolean; ambulanceFee: number; emergency: boolean; about?: string; deptIds: number[] };
const setupOf = (c: CareCentreMine): Setup => ({ isOpen: c.isOpen, openFrom: c.openFrom, openTo: c.openTo, offDays: c.offDays, slotMin: c.slotMin, slotCap: c.slotCap, homeOn: c.homeFee !== null, homeFee: Number(c.fees.home), rideOn: c.rideFee !== null, rideFee: Number(c.fees.ride), paperOn: c.paperFee !== null, paperFee: Number(c.fees.paper), ambulanceOn: c.ambulanceFee !== null, ambulanceFee: Number(c.fees.ambulance), emergency: c.emergency, about: c.about ?? undefined, deptIds: c.depts.map((d) => d.id) });
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** v2 P14h — the test centre's desk on the phone: bookings, its tests, hours and charges (same as the website /seller/jaanch). */
export default function LabDeskScreen({ navigation }: NativeStackScreenProps<SellerStackParamList, 'LabDesk'>): React.JSX.Element {
  const lang: L = useLang().staffLang === 'en' ? 'en' : 'hi';
  const [c, setC] = useState<CareCentreMine | null>(null);
  const hospital = c?.kind === 'HOSPITAL';
  const m = careWords(lang, hospital);
  const [bookings, setBookings] = useState<CareBookingListItem[]>([]);
  const [tab, setTab] = useState<'bookings' | 'services' | 'setup'>('bookings');
  const [edit, setEdit] = useState<CareServiceMine | 'new' | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => navigation.setOptions({ title: m.panel }), [navigation, m.panel]);
  const load = useCallback(async () => {
    try {
      const list = await api.get<CareBookingListItem[]>('/seller/care/bookings');
      const news = list.filter((b) => b.status === 'BOOKED').map((b) => b.bookingNo);
      if (seen.current && news.some((n) => !seen.current!.has(n))) Vibration.vibrate([0, 400, 200, 400]);
      seen.current = new Set([...(seen.current ?? []), ...news]);
      setBookings(list);
    } catch (e) {
      setMsg({ ok: false, text: errText(e, lang === 'en') });
    }
  }, [lang]);
  const pull = usePull(load);
  useEffect(() => {
    void api.get<CareCentreMine>('/seller/care/centre').then(
      (x) => {
        setC(x);
        if (!x.services.length) setTab('services');
      },
      (e) => setMsg({ ok: false, text: errText(e, lang === 'en') }),
    );
    void load();
    const off = onSocketEvent('care.update', () => void load());
    const back = navigation.addListener('focus', () => void load());
    const i = setInterval(() => AppState.currentState === 'active' && void load(), 20_000);
    return () => {
      off();
      back();
      clearInterval(i);
    };
  }, [load, lang, navigation]);
  const run = async (fn: () => Promise<CareCentreMine>): Promise<boolean> => {
    setMsg(null);
    setBusy(true);
    try {
      setC(await fn());
      setMsg({ ok: true, text: m.saved });
      return true;
    } catch (e) {
      setMsg({ ok: false, text: errText(e, lang === 'en') });
      return false;
    } finally {
      setBusy(false);
    }
  };
  if (!c) return msg ? <ErrorState message={msg.text} onRetry={() => navigation.replace('LabDesk')} /> : <Text style={[styles.text, { padding: space[4] }]}>…</Text>;
  const save = (b: Setup): void => void run(() => api.put<CareCentreMine>('/seller/care/centre', b));
  const change = (id: number, what: string): void => void run(() => api.post<CareCentreMine>(`/seller/care/services/${id}/change`, { do: what }));
  return (
    <ScrollView refreshControl={pull} style={styles.screen} contentContainerStyle={styles.pad} keyboardShouldPersistTaps="handled">
      <Text style={styles.h1}>{c.name}</Text>
      {c.stopped ? <Text style={[styles.card, styles.err]}>{c.stopped}</Text> : null}
      <View style={styles.card}>
        <Tick label={m.isOpen} on={c.isOpen} onChange={(isOpen) => save({ ...setupOf(c), isOpen })} />
        <Text style={styles.small}>{m.isOpenHelp}</Text>
        <PhotoPick lang={lang} subject="SELLER" id={c.id} name={c.name} />
      </View>
      <View style={styles.row}>
        {(['bookings', 'services', 'setup'] as const).map((k) => (
          <Pressable
            key={k}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === k }}
            onPress={() => {
              setTab(k);
              setMsg(null);
            }}
            style={[styles.choice, tab === k && styles.choiceOn]}
          >
            <Text style={[styles.text, tab === k && styles.strong]}>
              {m[k]}
              {k === 'services' ? ` (${c.services.length})` : ''}
            </Text>
          </Pressable>
        ))}
      </View>
      {msg ? <Text style={msg.ok ? styles.ok : styles.err}>{msg.text}</Text> : null}
      {tab === 'bookings' ? (
        bookings.length ? <CareRows lang={lang} items={bookings} onOpen={(number) => navigation.navigate('SellerLabBooking', { number })} /> : <Text style={[styles.card, styles.help]}>{m.noBookings}</Text>
      ) : tab === 'services' ? (
        <>
          {edit ? (
            <ServiceForm
              key={edit === 'new' ? 0 : edit.id}
              lang={lang}
              hospital={hospital}
              it={edit === 'new' ? null : edit}
              types={c.types}
              busy={busy}
              onClose={() => {
                setEdit(null);
                setMsg(null);
              }}
              onSave={(b) => void run(() => (edit === 'new' ? api.post<CareCentreMine>('/seller/care/services', b) : api.put<CareCentreMine>(`/seller/care/services/${edit.id}`, b))).then((ok) => ok && setEdit(null))}
            />
          ) : (
            <Button label={m.svcAdd} onPress={() => setEdit('new')} />
          )}
          {c.services.length ? null : <Text style={[styles.card, styles.help]}>{m.svcNone}</Text>}
          {c.services.map((s) => (
            <View key={s.id} style={styles.card}>
              <View style={{ flexDirection: 'row', gap: space[3] }}>
                <CarePic type={s.type} size={40} />
                <View style={{ flex: 1 }}>
                  <View style={styles.between}>
                    <Text style={[styles.strong, { flex: 1 }]}>{s.name}</Text>
                    <Text style={styles.strong}>₹{rs(s.price)}</Text>
                  </View>
                  <Text style={styles.small}>{[m.types[s.type], s.doctor ?? '', s.freeNow === null ? '' : m.freeNow(s.freeNow), hospital && !CARE_REPORT_TYPES.includes(s.type) ? '' : m.reportIn(s.reportHours), s.atHome ? m.atHome : '', s.rxRequired ? m.rx : ''].filter(Boolean).join(' · ')}</Text>
                  <Text style={s.isOn && !s.stopped ? styles.ok : styles.warn}>{s.stopped ?? (s.isOn ? m.live : m.isOff)}</Text>
                </View>
              </View>
              <PhotoPick lang={lang} subject="CARE_SERVICE" id={s.id} name={s.name} />
              <View style={{ flexDirection: 'row', gap: space[2] }}>
                <View style={{ flex: 1 }}>
                  <Button label={m.edit} variant="secondary" size="sm" disabled={busy} onPress={() => setEdit(s)} />
                </View>
                <View style={{ flex: 1 }}>
                  <Button label={s.isOn ? m.turnOff : m.turnOn} variant="ghost" size="sm" disabled={busy} onPress={() => change(s.id, s.isOn ? 'OFF' : 'ON')} />
                </View>
                {s.isOn ? null : (
                  <View style={{ flex: 1 }}>
                    <Button label={m.remove} variant="ghost" size="sm" disabled={busy} onPress={() => change(s.id, 'REMOVE')} />
                  </View>
                )}
              </View>
            </View>
          ))}
        </>
      ) : (
        <>
          <SetupForm lang={lang} c={c} busy={busy} onSave={save} />
          <View style={styles.card}>
            <Text style={styles.strong}>
              {m.regNo} {c.regNo}
            </Text>
            <Text style={styles.text}>{m.till(`${sayDay(c.regTill, lang)} ${c.regTill.slice(0, 4)}`)}</Text>
            <Text style={styles.text}>
              {c.doctor} · {c.doctorReg}
            </Text>
            <Text style={styles.text}>{c.types.map((x) => m.types[x]).join(', ')}</Text>
          </View>
          <Text style={styles.h2}>{m.papers}</Text>
          <Text style={styles.help}>{m.papersHelp}</Text>
          <KycDocs lang={lang} kinds={['CLINIC_REG', 'REGISTRATION', 'PCPNDT', 'AERB', ...(hospital ? (['AMBULANCE', 'FIRE_NOC', 'BMW'] as const) : []), 'SHOP_PHOTO', 'GST', 'PAN', 'AADHAAR']} />
        </>
      )}
    </ScrollView>
  );
}

function SetupForm({ lang, c, busy, onSave }: { lang: L; c: CareCentreMine; busy: boolean; onSave: (b: Setup) => void }): React.JSX.Element {
  const hospital = c.kind === 'HOSPITAL';
  const m = careWords(lang, hospital);
  const [f, setF] = useState(setupOf(c));
  const digits = (x: string, max: number): number => Math.min(max, Number(x.replace(/\D/g, '')));
  const clock = (x: string): string => {
    const d = x.replace(/\D/g, '').slice(0, 4);
    return d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d;
  };
  return (
    <View style={styles.card}>
      <Input label={m.from} placeholder={m.hoursHint} keyboardType="number-pad" maxLength={5} value={f.openFrom} onChangeText={(x) => setF({ ...f, openFrom: clock(x) })} />
      <Input label={m.to} placeholder={m.hoursHint} keyboardType="number-pad" maxLength={5} value={f.openTo} onChangeText={(x) => setF({ ...f, openTo: clock(x) })} />
      <Text style={styles.strong}>{m.step}</Text>
      <View style={styles.row}>
        {[15, 30, 60].map((x) => (
          <Choice key={x} label={m.mins(x)} on={f.slotMin === x} onPress={() => setF({ ...f, slotMin: x })} />
        ))}
      </View>
      <Input label={m.cap} keyboardType="number-pad" maxLength={2} value={f.slotCap ? String(f.slotCap) : ''} onChangeText={(x) => setF({ ...f, slotCap: digits(x, 50) })} />
      <Text style={styles.strong}>{m.off}</Text>
      <View style={styles.row}>
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <Choice key={i} label={m.days[i as 0]} on={f.offDays.includes(i)} onPress={() => setF({ ...f, offDays: f.offDays.includes(i) ? f.offDays.filter((x) => x !== i) : [...f.offDays, i] })} />
        ))}
      </View>
      {([['homeOn', 'homeFee', m.onHome], ['rideOn', 'rideFee', m.onRide], ['paperOn', 'paperFee', m.onPaper], ...(hospital ? ([['ambulanceOn', 'ambulanceFee', m.onAmbulance]] as const) : [])] as const).map(([on, fee, label]) => (
        <View key={on} style={{ gap: space[1] }}>
          <Tick label={label} on={f[on]} onChange={(v) => setF({ ...f, [on]: v })} />
          {f[on] ? <Input label={m.charge} keyboardType="number-pad" maxLength={5} value={String(f[fee])} onChangeText={(x) => setF({ ...f, [fee]: digits(x, fee === 'ambulanceFee' ? 20000 : 5000) })} /> : null}
        </View>
      ))}
      {hospital ? (
        <>
          <Tick label={m.isEmergency} on={f.emergency} onChange={(emergency) => setF({ ...f, emergency })} />
          <DeptPicker lang={lang} label={m.kDepts} first={m.kDeptFirst} path="/care/depts" max={30} value={f.deptIds} onChange={(deptIds) => setF({ ...f, deptIds })} />
          <Input label={m.aboutH} placeholder={m.aboutHint} maxLength={400} multiline value={f.about ?? ''} onChangeText={(x) => setF({ ...f, about: x || undefined })} />
        </>
      ) : null}
      <Button label={m.save} loading={busy} disabled={!f.slotCap || !HHMM.test(f.openFrom) || !HHMM.test(f.openTo)} onPress={() => onSave({ ...f, isOpen: c.isOpen })} />
    </View>
  );
}

function ServiceForm({ lang, hospital, it, types, busy, onSave, onClose }: { lang: L; hospital: boolean; it: CareServiceMine | null; types: CareType[]; busy: boolean; onSave: (b: unknown) => void; onClose: () => void }): React.JSX.Element {
  const m = careWords(lang, hospital);
  const [f, setF] = useState(it ? { type: it.type, name: it.name, detail: it.detail ?? '', prep: it.prep ?? '', price: rs(it.price), hours: String(it.reportHours), rx: it.rxRequired, home: it.atHome, doctor: it.doctor ?? '', free: it.freeNow === null ? '' : String(it.freeNow) } : { type: types[0]!, name: '', detail: '', prep: '', price: '', hours: '24', rx: false, home: false, doctor: '', free: '' });
  const always = CARE_RX_TYPES.includes(f.type);
  const byDay = CARE_DAY_TYPES.includes(f.type);
  const report = !hospital || CARE_REPORT_TYPES.includes(f.type);
  const atHome = HOME_TYPES.includes(f.type);
  return (
    <View style={styles.card}>
      <Text style={styles.strong}>{m.sType}</Text>
      <View style={styles.row}>
        {types.map((x) => (
          <Choice key={x} label={m.types[x]} on={f.type === x} onPress={() => setF({ ...f, type: x })} />
        ))}
      </View>
      <Input label={m.sName} placeholder={m.sNameHint} maxLength={120} value={f.name} onChangeText={(name) => setF({ ...f, name })} />
      {hospital && ['OPD', 'OPERATION'].includes(f.type) ? <Input label={m.sDoctor} maxLength={100} value={f.doctor} onChangeText={(doctor) => setF({ ...f, doctor })} /> : null}
      <Input label={m.sDetail} maxLength={300} value={f.detail} onChangeText={(detail) => setF({ ...f, detail })} />
      <Input label={m.sPrep} placeholder={m.sPrepHint} maxLength={200} value={f.prep} onChangeText={(prep) => setF({ ...f, prep })} />
      <Input label={byDay ? m.sPriceDay : m.sPrice} keyboardType="decimal-pad" value={f.price} onChangeText={(x) => setF({ ...f, price: moneyText(x) })} />
      {report ? <Input label={m.sHours} keyboardType="number-pad" maxLength={3} value={f.hours} onChangeText={(x) => setF({ ...f, hours: x.replace(/\D/g, '') })} /> : null}
      {byDay ? <Input label={m.sFree} keyboardType="number-pad" maxLength={4} value={f.free} onChangeText={(x) => setF({ ...f, free: x.replace(/\D/g, '') })} /> : null}
      {atHome ? <Tick label={m.sHome} on={f.home} onChange={(home) => setF({ ...f, home })} /> : null}
      {always ? <Text style={styles.help}>{m.sRxAlways}</Text> : <Tick label={m.sRx} on={f.rx} onChange={(rx) => setF({ ...f, rx })} />}
      <Button
        label={m.save}
        size="lg"
        loading={busy}
        disabled={f.name.trim().length < 2 || Number(f.price) < 1 || f.hours === ''}
        onPress={() => onSave({ type: f.type, name: f.name.trim(), detail: f.detail.trim() || undefined, prep: f.prep.trim() || undefined, price: Number(f.price), reportHours: report ? Number(f.hours) : 0, doctor: f.doctor.trim() || undefined, freeNow: byDay && f.free !== '' ? Number(f.free) : null, rxRequired: f.rx || always, atHome: f.home && atHome })}
      />
      <Button label={m.close} variant="ghost" onPress={onClose} />
    </View>
  );
}
