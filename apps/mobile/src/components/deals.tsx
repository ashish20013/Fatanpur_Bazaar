import { talkWords } from '@fb/shared-types';
import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { DealListItem, DealView, RideVehicleCard, RideVehicleKind } from '@fb/shared-types';
import { CardPhoto, RateService, ServiceReviews } from './ServiceFeedback';
import { api, errText } from '../services/api';
import { openDealPayment, openExtraPayment } from '../services/gateway';
import { onSocketEvent } from '../services/socket';
import { dealsDict, type DealWords } from '../i18n/deals';
import { ridesDict } from '../i18n/rides';
import { workDict } from '../i18n/work';
import { colors, font, layout, radius, space, type as t } from '../theme/tokens';
import { Button } from './Button';
import { DayPicker, istDay, longDay } from './DayPicker';
import { MapPin } from './MapPin';
import { TalkButtons } from './TalkButtons';
import { startCall } from '../services/callBus';
import { onPull, usePull } from '../hooks/usePull';

type L = 'hi' | 'en';
type Pt = { lat: number; lng: number };
const CENTER: Pt = { lat: 25.742, lng: 81.954 };
const ist = (iso: string): string => new Date(Date.parse(iso) + 330 * 60_000).toISOString();
/** minutes of the day → "सुबह 6:30" (no Intl: old phones lack Hindi) */
export const clock = (min: number, d: DealWords): string => {
  const h = Math.floor(min / 60);
  const part = h < 4 ? d.night : h < 12 ? d.morning : h < 16 ? d.noon : h < 20 ? d.evening : d.night;
  return `${part} ${h % 12 || 12}:${String(min % 60).padStart(2, '0')}`;
};
export const dealWhen = (iso: string, lang: L): string => {
  const x = ist(iso);
  return `${longDay(x.slice(0, 10), lang)} · ${clock(Number(x.slice(11, 13)) * 60 + Number(x.slice(14, 16)), dealsDict[lang])}`;
};

/** v2 P14d (C192) — vehicles for a later time, under the instant ride (same as the website /sawari). */
export function RideLater({ lang, onOpen, onLogin, loggedIn }: { lang: L; onOpen: (no: string) => void; onLogin: () => void; loggedIn: boolean }): React.JSX.Element | null {
  const d = dealsDict[lang];
  const r = ridesDict[lang];
  const [cards, setCards] = useState<RideVehicleCard[] | null>(null);
  const [kind, setKind] = useState<RideVehicleKind | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    void api.get<RideVehicleCard[]>('/ride-later/vehicles').then(setCards, () => undefined); // switched off → nothing here
  }, []);
  if (!cards) return null;
  const kinds = [...new Set(cards.map((c) => c.kind))];
  const talk = async (id: number, ring = false): Promise<void> => {
    if (!loggedIn) return onLogin();
    setErr(null);
    setBusy(id);
    try {
      const no = (await api.post<DealView>('/deals', { vehicleId: id })).dealNumber;
      if (ring) startCall({ conversationId: (await api.post<{ id: number }>(`/chats/deal/${no}`, {})).id });
      else onOpen(no);
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(null);
    }
  };
  const shown = cards.filter((c) => !kind || c.kind === kind);
  return (
    <View style={styles.later}>
      <Text style={styles.h1}>{d.later}</Text>
      <Text style={styles.help}>{d.laterLead}</Text>
      {kinds.length > 1 ? (
        <View style={styles.row}>
          {[null, ...kinds].map((k) => (
            <Pressable key={k ?? 'all'} accessibilityRole="radio" accessibilityState={{ selected: kind === k }} onPress={() => setKind(k)} style={[styles.chip, kind === k && styles.chipOn]}>
              <Text style={[styles.body, kind === k && styles.chipText]}>{k ? r.kind[k] : d.all}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {shown.length === 0 ? <Text style={styles.body}>{d.none}</Text> : null}
      {err ? <Text style={styles.err}>{err}</Text> : null}
      {shown.map((c) => (
        <View key={c.vehicleId} style={styles.card}>
          <View style={styles.between}>
            <Text style={styles.strong}>
              {r.kind[c.kind]} · {c.model}
            </Text>
            {c.onDuty ? <Text style={styles.ok}>{d.onDuty}</Text> : null}
          </View>
          <Text style={styles.help}>
            {c.riderName} · {d.seats(c.seats)}
            {c.colour ? ` · ${c.colour}` : ''} · {d.trips(c.trips)}
          </Text>
          <CardPhoto photo={c.photo} alt={`${r.kind[c.kind]} ${c.model}`} />
          <ServiceReviews lang={lang} subject="RIDER" id={c.riderId} rating={c.rating} />
          <Button label={d.talk} variant="secondary" loading={busy === c.vehicleId} disabled={busy !== null} onPress={() => void talk(c.vehicleId)} />
          {c.talk?.call ? <Button label={talkWords[lang].callBtn} variant="secondary" disabled={busy !== null} onPress={() => void talk(c.vehicleId, true)} /> : null}
        </View>
      ))}
    </View>
  );
}

/** My bookings of one kind; `side` picks the customer's or the provider's. Nothing when there are none (unless `empty` says so). */
export function DealList({ lang, side, kind = 'RIDE', title, empty, done, onOpen }: { lang: L; side: DealListItem['side']; kind?: 'RIDE' | 'WORK'; /** true: only finished ones; false: only those still going on */ done?: boolean; title?: string; empty?: string; onOpen: (no: string) => void }): React.JSX.Element | null {
  const d = dealsDict[lang];
  const r = ridesDict[lang];
  const [items, setItems] = useState<DealListItem[]>([]);
  useEffect(() => {
    const load = (): void => void api.get<DealListItem[]>('/deals/mine').then((x) => setItems(x.filter((v) => v.side === side && (kind === 'WORK') === (v.work !== null) && (side === 'CUSTOMER' || v.status !== 'CANCELLED') && (done === undefined || done === (v.status === 'DONE')))), () => undefined);
    load();
    const off = onSocketEvent('deal.update', load);
    const offPull = onPull(load);
    const i = setInterval(() => AppState.currentState === 'active' && load(), 20_000);
    return () => {
      off();
      offPull();
      clearInterval(i);
    };
  }, [side, kind, done]);
  if (!items.length && !empty) return null;
  return (
    <View style={{ gap: space[2] }}>
      <Text style={styles.h2}>{title ?? (done ? d.past : d.mine)}</Text>
      {items.length ? null : <Text style={[styles.card, styles.body]}>{empty}</Text>}
      {items.map((v) => (
        <Pressable key={v.dealNumber} accessibilityRole="button" onPress={() => onOpen(v.dealNumber)} style={styles.card}>
          <Text style={styles.strong}>
            {v.vehicle ? r.kind[v.vehicle.kind] : v.work?.title} · {v.otherName}
            {v.price ? ` · ₹${Number(v.price)}` : ''}
          </Text>
          <Text style={v.status === 'PAID' || v.status === 'STARTED' ? styles.ok : styles.help}>{v.work && v.status === 'STARTED' ? d.workStarted : d.status[v.status]}</Text>
          {v.startsAt ? <Text style={styles.help}>{dealWhen(v.startsAt, lang)}</Text> : null}
          {v.pickup ? (
            <Text style={styles.help} numberOfLines={1}>
              {v.pickup.label}
              {v.drop ? ` → ${v.drop.label}` : ''}
            </Text>
          ) : null}
        </Pressable>
      ))}
    </View>
  );
}

/** One booking, for whichever side is looking (the server says which) — the same steps as the website. */
export function DealRoom({ lang, number, chatOn, onChat }: { lang: L; number: string; chatOn: boolean; onChat: (id: number) => void }): React.JSX.Element {
  const d = dealsDict[lang];
  const r = ridesDict[lang];
  const [v, setV] = useState<DealView | null>(null);
  const [form, setForm] = useState<boolean | null>(null);
  const [money, setMoney] = useState({ wallet: '0.00', online: false });
  const [otp, setOtp] = useState('');
  const [sure, setSure] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const path = `/deals/${number}`;
  const load = useCallback(async () => {
    try {
      const x = await api.get<DealView>(path);
      setV(x.canPay || (x.side === 'CUSTOMER' && x.extras.some((e) => e.status === 'ASKED')) ? await api.post<DealView>(`${path}/check`, {}) : x);
    } catch (e) {
      setErr(errText(e));
    }
  }, [path]);
  const pull = usePull(load);
  useEffect(() => {
    void load();
    const off = onSocketEvent('deal.update', () => void load());
    const sub = AppState.addEventListener('change', (s) => s === 'active' && void load());
    const i = setInterval(() => AppState.currentState === 'active' && void load(), 10_000);
    return () => {
      off();
      sub.remove();
      clearInterval(i);
    };
  }, [load]);
  const canPay = v ? v.canPay || (v.side === 'CUSTOMER' && v.extras.some((e) => e.status === 'ASKED')) : false;
  useEffect(() => {
    if (!canPay) return;
    void Promise.all([api.get<{ balance: string }>('/users/me/wallet?perPage=1'), api.get<{ gateway: boolean }>('/payments/methods')]).then(([w, m]) => setMoney({ wallet: w.balance, online: Boolean(m.gateway) }), () => undefined);
  }, [canPay]);
  const act = async (fn: () => Promise<DealView | void>): Promise<boolean> => {
    setErr(null);
    setBusy(true);
    try {
      const x = await fn();
      if (x) setV(x);
      return true;
    } catch (e) {
      setErr(errText(e));
      void load();
      return false;
    } finally {
      setBusy(false);
    }
  };
  const post = (what: string, body: Record<string, unknown> = {}): Promise<DealView> => api.post<DealView>(`${path}/${what}`, body);
  if (!v) return <Text style={[styles.body, { padding: space[4] }]}>{err ?? '…'}</Text>;
  const formOn = v.canOffer && (form ?? (v.side === 'CUSTOMER' && v.offerMine === null));
  const place = (label: string, p: { lat: string; lng: string; label: string }): React.JSX.Element => (
    <Pressable accessibilityRole="link" style={styles.place} onPress={() => void Linking.openURL(`geo:${p.lat},${p.lng}?q=${p.lat},${p.lng}(${encodeURIComponent(p.label)})`).catch(() => undefined)}>
      <Text style={styles.body}>
        {label}: {p.label}
      </Text>
      <Text style={styles.linkText}>{d.openMap}</Text>
    </Pressable>
  );
  return (
    <ScrollView refreshControl={pull} style={styles.screen} contentContainerStyle={{ padding: space[4], paddingBottom: layout.bagBarH + space[8], gap: space[3] }} keyboardShouldPersistTaps="handled">
      <Text style={styles.help}>{v.dealNumber}</Text>
      <Text style={styles.h1}>{v.work && v.status === 'STARTED' ? d.workStarted : d.status[v.status]}</Text>
      {v.side === 'CUSTOMER' && v.status === 'DONE' ? <RateService lang={lang} refNo={v.dealNumber} /> : null}
      <View style={styles.card}>
        <Text style={styles.strong}>{v.vehicle ? `${r.kind[v.vehicle.kind]} · ${v.vehicle.model}` : `${v.work?.title} · ${lang === 'hi' ? v.work?.typeHi : v.work?.typeEn}`}</Text>
        <Text style={styles.help}>
          {d.with(v.otherName)}
          {v.vehicle ? ` · ${d.seats(v.vehicle.seats)}${v.vehicle.colour ? ` · ${v.vehicle.colour}` : ''}` : ''}
          {v.work && v.work.qty > 1 ? ` · ${workDict[lang].qty[v.work.unit]}: ${v.work.qty}` : ''}
        </Text>
        {v.vehicle?.regNo ? (
          <Text style={styles.strong}>
            {d.regNo}: {v.vehicle.regNo}
          </Text>
        ) : null}
      </View>
      {chatOn ? <TalkButtons lang={lang} what="deal" refNo={number} label={d.chat} onChat={onChat} /> : null}
      <View style={styles.card}>
        <Text style={styles.h2}>{d.offerTitle}</Text>
        {v.price && v.startsAt ? (
          <>
            <Text style={styles.price}>₹{Number(v.price)}</Text>
            <Text style={styles.strong}>{dealWhen(v.startsAt, lang)}</Text>
            {v.pickup ? place(v.work ? d.workPlace : d.from, v.pickup) : null}
            {v.drop ? place(d.to, v.drop) : null}
            {v.note ? <Text style={styles.help}>“{v.note}”</Text> : null}
            {v.status === 'TALK' && !formOn ? <Text style={styles.strong}>{v.offerMine ? d.mineWait : d.theirs}</Text> : null}
          </>
        ) : v.status === 'TALK' ? (
          <Text style={styles.help}>{v.work ? (v.side === 'CUSTOMER' ? d.workNoOffer : d.workWaitFirst) : v.side === 'CUSTOMER' ? d.noOffer : d.waitFirst}</Text>
        ) : null}
        {v.earning && Number(v.earning) > 0 ? <Text style={styles.ok}>{d.earn(v.earning)}</Text> : null}
        {v.canAccept && !formOn ? <Button label={d.accept(String(Number(v.price)))} loading={busy} onPress={() => void act(() => post('accept', { version: v.offerVersion }))} /> : null}
        {v.canOffer && !formOn && (v.side === 'CUSTOMER' || v.pickup) ? <Button label={d.change} variant="ghost" onPress={() => setForm(true)} /> : null}
        {formOn ? <OfferForm lang={lang} v={v} job={v.work !== null} busy={busy} onSend={(b) => void act(() => post('offer', b)).then((ok) => ok && setForm(false))} /> : null}
      </View>
      {v.status === 'AGREED' ? (
        <View style={[styles.card, styles.pay]}>
          {v.canPay ? (
            <>
              <Text style={styles.h2}>{d.payTitle}</Text>
              <Text style={styles.help}>{v.work ? d.workPayNote : d.payNote}</Text>
              {money.online ? <Button label={d.payOnline} loading={busy} onPress={() => void act(() => openDealPayment(number))} /> : null}
              <Button label={d.payWallet(money.wallet)} variant={money.online ? 'secondary' : 'primary'} disabled={Number(money.wallet) < Number(v.price)} loading={busy} onPress={() => void act(() => post('pay', { payMethod: 'WALLET' }))} />
            </>
          ) : (
            <Text style={styles.strong}>{d.payWait}</Text>
          )}
        </View>
      ) : null}
      {v.otp ? (
        <View style={[styles.card, styles.pay, { alignItems: 'center' }]}>
          <Text style={[styles.body, { textAlign: 'center' }]}>{v.work ? d.workCode : d.code}</Text>
          <Text style={styles.code}>{v.otp}</Text>
        </View>
      ) : null}
      {v.extras.map((e) =>
        e.status === 'ASKED' && v.side === 'CUSTOMER' ? (
          <View key={e.id} style={[styles.card, styles.pay]}>
            <Text style={styles.h2}>{d.extraTitle(String(Number(e.amount)))}</Text>
            <Text style={styles.body}>“{e.reason}”</Text>
            {money.online ? <Button label={d.payOnline} loading={busy} onPress={() => void act(() => openExtraPayment(number, e.id))} /> : null}
            <Button label={d.payWallet(money.wallet)} variant={money.online ? 'secondary' : 'primary'} disabled={Number(money.wallet) < Number(e.amount)} loading={busy} onPress={() => void act(() => post(`extra/${e.id}/pay`, { payMethod: 'WALLET' }))} />
            <Button label={d.extraRefuse} variant="ghost" loading={busy} onPress={() => void act(() => post(`extra/${e.id}/refuse`))} />
          </View>
        ) : (
          <View key={e.id} style={styles.card}>
            <Text style={styles.body}>
              + ₹{Number(e.amount)} · {e.reason}
            </Text>
            <Text style={e.status === 'PAID' ? styles.ok : styles.help}>{d.extraStatus[e.status]}</Text>
          </View>
        ),
      )}
      {v.side === 'PROVIDER' && v.status === 'PAID' && v.work ? <Button label={d.workStart} loading={busy} onPress={() => void act(() => post('start'))} /> : null}
      {v.side === 'PROVIDER' && v.status === (v.work ? 'STARTED' : 'PAID') ? (
        <View style={styles.card}>
          <Text style={styles.body}>{d.askCode}</Text>
          <TextInput style={[styles.input, { textAlign: 'center', fontSize: 24, letterSpacing: 8 }]} value={otp} onChangeText={(x) => setOtp(x.replace(/\D/g, '').slice(0, 4))} keyboardType="number-pad" maxLength={4} accessibilityLabel={d.askCode} />
          <Button label={v.work ? d.workFinish : d.start} disabled={otp.length !== 4} loading={busy} onPress={() => void act(() => post(v.work ? 'finish' : 'start', { otp }))} />
        </View>
      ) : null}
      {v.side === 'PROVIDER' && v.status === 'STARTED' && !v.work ? <Button label={d.finish} loading={busy} onPress={() => void act(() => post('finish'))} /> : null}
      {v.canAskExtra ? <AskExtra d={d} busy={busy} onSend={(b) => act(() => post('extra', b))} /> : null}
      {Number(v.refunded) > 0 && v.side === 'CUSTOMER' ? <Text style={styles.ok}>{d.refunded(String(Number(v.refunded)))}</Text> : null}
      {v.cancelReason ? <Text style={styles.help}>{v.cancelReason}</Text> : null}
      {err ? <Text style={styles.err}>{err}</Text> : null}
      {v.canCancel ? (
        sure ? (
          <View style={[styles.card, { borderColor: colors.danger }]}>
            {Number(v.amountPaid) > 0 ? <Text style={styles.body}>{d.cancelBack}</Text> : null}
            <Text style={styles.body}>{d.reason}</Text>
            <TextInput style={styles.input} value={reason} onChangeText={setReason} maxLength={255} accessibilityLabel={d.reason} />
            <Button label={d.cancelSure} variant="danger" loading={busy} disabled={v.side === 'PROVIDER' && v.status === 'PAID' && reason.trim().length < 3} onPress={() => void act(() => post('cancel', { reason: reason.trim() || undefined }))} />
          </View>
        ) : (
          <Button label={d.cancel} variant="ghost" onPress={() => setSure(true)} />
        )
      ) : null}
    </ScrollView>
  );
}

type Home = { lat: number | null; lng: number | null; line1: string; villageId: number | null; villageName: string | null; villageNameHi: string | null; isDefault: boolean };
const QUICK = [6, 9, 12, 16, 19].map((h) => h * 60);

/** More work on the spot: asked before it is done, never after. */
function AskExtra({ d, busy, onSend }: { d: DealWords; busy: boolean; onSend: (b: Record<string, unknown>) => Promise<boolean> }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  if (!open) return <Button label={d.extraAsk} variant="ghost" onPress={() => setOpen(true)} />;
  return (
    <View style={styles.card}>
      <Text style={styles.strong}>{d.extraAsk}</Text>
      <Text style={styles.body}>{d.extraAmount}</Text>
      <TextInput style={styles.input} value={amount} onChangeText={(x) => setAmount(x.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" accessibilityLabel={d.extraAmount} />
      <Text style={styles.body}>{d.extraWhy}</Text>
      <TextInput style={styles.input} value={reason} onChangeText={setReason} maxLength={200} accessibilityLabel={d.extraWhy} />
      <Button label={d.extraSend} disabled={Number(amount) < 10 || reason.trim().length < 3} loading={busy} onPress={() => void onSend({ amount: Number(amount), reason: reason.trim() }).then((ok) => ok && setOpen(false))} />
    </View>
  );
}

/** What an offer needs. `job`: one place instead of two. `fixed`: a listed price — days or pieces are asked, never the price. */
export function OfferForm({ lang, v, job, fixed, busy, onSend }: { lang: L; v: Pick<DealView, 'side' | 'pickup' | 'drop' | 'startsAt' | 'price' | 'note'>; job: boolean; fixed?: { price: number; qtyLabel: string; one: boolean }; busy: boolean; onSend: (b: Record<string, unknown>) => void }): React.JSX.Element {
  const d = dealsDict[lang];
  const at = v.startsAt ? ist(v.startsAt) : null;
  const [from, setFrom] = useState<Pt | null>(v.pickup ? { lat: Number(v.pickup.lat), lng: Number(v.pickup.lng) } : null);
  const [to, setTo] = useState<Pt | null>(v.drop ? { lat: Number(v.drop.lat), lng: Number(v.drop.lng) } : null);
  const [names, setNames] = useState({ from: v.pickup?.label ?? '', to: v.drop?.label ?? '' });
  const [villageId, setVillageId] = useState<number | null>(null);
  const [day, setDay] = useState(at?.slice(0, 10) ?? istDay(1));
  const [min, setMin] = useState(at ? Number(at.slice(11, 13)) * 60 + Number(at.slice(14, 16)) : 8 * 60);
  const [price, setPrice] = useState(v.price ? String(Number(v.price)) : '');
  const [note, setNote] = useState(v.note ?? '');
  const [qty, setQty] = useState(1);
  const [map, setMap] = useState<'from' | 'to' | null>(null);
  const [bad, setBad] = useState(false);
  const fresh = !v.pickup && v.side === 'CUSTOMER';
  useEffect(() => {
    if (!fresh) return;
    void api.get<Home[]>('/users/me/addresses').then((all) => {
      const pinned = all.filter((x) => x.lat !== null && x.lng !== null);
      const a = pinned.find((x) => x.isDefault) ?? pinned[0];
      if (!a) return;
      setFrom((old) => old ?? { lat: a.lat!, lng: a.lng! });
      setVillageId(a.villageId);
      setNames((n) => (n.from ? n : { ...n, from: [a.line1, a.villageNameHi ?? a.villageName].filter(Boolean).join(', ').slice(0, 200) }));
    }, () => undefined);
  }, [fresh]);
  const send = (): void => {
    const ok = from && names.from.trim().length > 1 && (job || (to && names.to.trim().length > 1)) && (fixed || Number(price) >= 10);
    setBad(!ok);
    if (!ok) return;
    onSend({ ...(fixed ? { qty } : { price: Number(price) }), date: day, time: `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`, pickup: { ...from, label: names.from.trim(), villageId }, ...(job ? {} : { drop: { ...to, label: names.to.trim() } }), note: note.trim() || undefined });
  };
  return (
    <View style={styles.form}>
      {(job ? (['from'] as const) : (['from', 'to'] as const)).map((k) => (
        <View key={k} style={{ gap: space[1] }}>
          <Text style={styles.strong}>{job ? d.workPlace : d[k]}</Text>
          <TextInput style={styles.input} value={names[k]} onChangeText={(x) => setNames({ ...names, [k]: x })} placeholder={job ? d.placeName : k === 'from' ? d.fromName : d.toName} placeholderTextColor={colors.ink3} maxLength={200} accessibilityLabel={job ? d.workPlace : d[k]} />
          <Button label={(k === 'from' ? from : to) ? d.picked : d.pick} variant={(k === 'from' ? from : to) ? 'ghost' : 'secondary'} onPress={() => setMap(k)} />
        </View>
      ))}
      <Text style={styles.strong}>
        {d.day}: {longDay(day, lang)}
      </Text>
      <DayPicker value={day} min={istDay()} lang={lang} onChange={setDay} />
      <Text style={styles.strong}>{d.time}</Text>
      <View style={styles.between}>
        <Pressable accessibilityRole="button" accessibilityLabel={d.earlier} style={styles.step} onPress={() => setMin((m) => (m + 1425) % 1440)}>
          <Text style={styles.stepText}>−</Text>
        </Pressable>
        <Text style={styles.time}>{clock(min, d)}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={d.after} style={styles.step} onPress={() => setMin((m) => (m + 15) % 1440)}>
          <Text style={styles.stepText}>+</Text>
        </Pressable>
      </View>
      <View style={styles.row}>
        {QUICK.map((q) => (
          <Pressable key={q} accessibilityRole="button" accessibilityState={{ selected: q === min }} onPress={() => setMin(q)} style={[styles.chip, q === min && styles.chipOn]}>
            <Text style={[styles.body, q === min && styles.chipText]}>{clock(q, d)}</Text>
          </Pressable>
        ))}
      </View>
      {fixed ? (
        <>
          {fixed.one ? null : (
            <>
              <Text style={styles.strong}>{fixed.qtyLabel}</Text>
              <View style={styles.between}>
                <Pressable accessibilityRole="button" accessibilityLabel={`${fixed.qtyLabel} −`} style={styles.step} onPress={() => setQty((q) => Math.max(1, q - 1))}>
                  <Text style={styles.stepText}>−</Text>
                </Pressable>
                <Text style={styles.time}>{qty}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={`${fixed.qtyLabel} +`} style={styles.step} onPress={() => setQty((q) => Math.min(30, q + 1))}>
                  <Text style={styles.stepText}>+</Text>
                </Pressable>
              </View>
            </>
          )}
          <Text style={styles.price}>{d.total(String(fixed.price * qty))}</Text>
        </>
      ) : (
        <>
          <Text style={styles.strong}>{d.price}</Text>
          <TextInput style={[styles.input, { fontSize: 22 }]} value={price} onChangeText={(x) => setPrice(x.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" accessibilityLabel={d.price} />
        </>
      )}
      <Text style={styles.body}>{d.note}</Text>
      <TextInput style={styles.input} value={note} onChangeText={setNote} maxLength={300} accessibilityLabel={d.note} />
      {bad ? <Text style={styles.err}>{d.missing}</Text> : null}
      <Button label={fixed ? d.payTitleShort : d.send} loading={busy} onPress={send} />
      <MapPin
        visible={map !== null}
        start={(map === 'to' ? (to ?? from) : from) ?? CENTER}
        onClose={() => setMap(null)}
        onPick={(p) => {
          (map === 'to' ? setTo : setFrom)({ lat: p.lat, lng: p.lng });
          setMap(null);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  later: { gap: space[3], borderTopWidth: 1, borderTopColor: colors.line, paddingTop: space[5], marginTop: space[3] },
  h1: { fontFamily: font.bodySemi, fontSize: t.xl, color: colors.ink },
  h2: { fontFamily: font.bodySemi, fontSize: t.lg, color: colors.ink },
  body: { fontSize: t.body, color: colors.ink },
  strong: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ink },
  help: { fontSize: t.base, color: colors.ink2 },
  ok: { fontFamily: font.bodySemi, fontSize: t.base, color: colors.ok },
  err: { fontSize: t.body, color: colors.danger },
  price: { fontFamily: font.bodySemi, fontSize: 28, color: colors.ink },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  between: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space[2] },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space[4], borderRadius: radius.md, borderWidth: 1, borderColor: colors.line2, backgroundColor: colors.card },
  chipOn: { backgroundColor: colors.g700, borderColor: colors.g700 },
  chipText: { color: colors.white, fontFamily: font.bodySemi },
  card: { gap: space[2], borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, padding: space[3], backgroundColor: colors.card },
  pay: { borderColor: colors.g600, backgroundColor: colors.g50 },
  code: { fontFamily: font.bodySemi, fontSize: 40, letterSpacing: 12, color: colors.ink },
  place: { minHeight: 48, justifyContent: 'center' },
  linkText: { fontFamily: font.bodySemi, fontSize: t.base, color: colors.em700 },
  form: { gap: space[2], borderTopWidth: 1, borderTopColor: colors.line, paddingTop: space[3] },
  input: { minHeight: 48, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.md, paddingHorizontal: space[3], fontSize: t.body, color: colors.ink, backgroundColor: colors.card },
  step: { width: 56, height: 48, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.em700, borderRadius: radius.md },
  stepText: { fontSize: 26, color: colors.em700 },
  time: { fontFamily: font.bodySemi, fontSize: t.xl, color: colors.ink },
});
