import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { MED_RETURN_REASONS, medTripWords, type MedItemMine, type MedOrderListItem, type MedOrderView, type MedReturnKind, type MedReturnReason, type MedStoreMine } from '@fb/shared-types';
import { RateService } from '../ServiceFeedback';
import { api, errText } from '../../services/api';
import { openMedPayment } from '../../services/gateway';
import { onAlert, onSocketEvent } from '../../services/socket';
import { LiveMap } from '../map/LiveMap';
import { medDict, type MedWords } from '../../i18n/medical';
import { space } from '../../theme/tokens';
import { Button } from '../Button';
import { Input } from '../Input';
import { Choice, MonthInput, RxView, Tick, istWhen, mmYyyy, moneyText, monthOk, rs, styles, type L } from './bits';

const HOT = { CUSTOMER: ['UNPAID', 'OUT'], STORE: ['OPEN', 'PLACED', 'TAKEN', 'ACCEPTED', 'READY', 'OUT'], ADMIN: [] as string[] };

/** The customer's orders and the store's: what waits for this person is marked. */
export function MedOrderRows({ lang, items, onOpen }: { lang: L; items: MedOrderListItem[]; onOpen: (no: string) => void }): React.JSX.Element {
  const m = medDict[lang];
  return (
    <View style={{ gap: space[2] }}>
      {items.map((v) => {
        const hot = HOT[v.side].includes(v.status) || (v.side === 'STORE' && v.returnOpen);
        return (
          <Pressable key={v.medNumber} accessibilityRole="button" onPress={() => onOpen(v.medNumber)} style={[styles.card, hot && styles.hot]}>
            <Text style={styles.strong}>
              {v.side === 'STORE' ? (v.customerName ?? v.village ?? m.parchi) : (v.storeName ?? m.parchi)}
              {v.total ? ` · ₹${rs(v.total)}` : ''}
            </Text>
            <Text style={hot ? styles.ok : styles.help}>{v.returnOpen ? m.retOpen : v.side === 'STORE' ? m.stShop[v.status] : m.st[v.status]}</Text>
            <Text style={styles.small}>
              {istWhen(v.createdAt, lang)}
              {v.kind === 'PARCHI' ? ` · ${m.parchi}` : ''}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

type Act = (fn: () => Promise<unknown>) => Promise<boolean>;

/** v2 P14g — one medicine order for whichever side is looking (the server says which); the same steps as the website. */
export function MedRoom({ lang, number, chatOn, onChat, onLeave }: { lang: L; number: string; chatOn: boolean; onChat: (id: number) => void; onLeave: () => void }): React.JSX.Element {
  const m = medDict[lang];
  const [v, setV] = useState<MedOrderView | null>(null);
  const [money, setMoney] = useState({ wallet: '0.00', online: false });
  const [sure, setSure] = useState(false);
  const [why, setWhy] = useState('');
  const [otp, setOtp] = useState('');
  const [seen, setSeen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const path = `/med/orders/${number}`;
  const desk = `/seller${path}`;
  const load = useCallback(async () => {
    try {
      const x = await api.get<MedOrderView>(path);
      setV(x.side === 'CUSTOMER' && x.status === 'UNPAID' ? await api.post<MedOrderView>(`${path}/check`, {}) : x);
    } catch (e) {
      setErr(errText(e, lang === 'en'));
    }
  }, [path, lang]);
  useEffect(() => {
    void load();
    const off = onSocketEvent('med.update', () => void load());
    const off2 = onAlert('med.location', (p) => {
      if (p.medNumber === number) setV((o) => (o?.trip ? { ...o, trip: { ...o.trip, riderAt: { lat: String(p.lat), lng: String(p.lng), at: new Date().toISOString(), accuracyM: null, stale: false } } } : o));
    });
    const sub = AppState.addEventListener('change', (s) => s === 'active' && void load());
    const i = setInterval(() => AppState.currentState === 'active' && void load(), 10_000);
    return () => {
      off();
      off2();
      sub.remove();
      clearInterval(i);
    };
  }, [load, number]);
  const needMoney = v?.side === 'CUSTOMER' && v.status === 'UNPAID';
  useEffect(() => {
    if (needMoney) void Promise.all([api.get<{ balance: string }>('/users/me/wallet?perPage=1'), api.get<{ gateway: boolean }>('/payments/methods')]).then(([w, x]) => setMoney({ wallet: w.balance, online: Boolean(x.gateway) }), () => undefined);
  }, [needMoney]);
  const act: Act = async (fn) => {
    setErr(null);
    setBusy(true);
    try {
      await fn();
      await load();
      return true;
    } catch (e) {
      setErr(errText(e, lang === 'en'));
      void load();
      return false;
    } finally {
      setBusy(false);
    }
  };
  if (!v) return <Text style={[styles.text, { padding: space[4] }]}>{err ?? '…'}</Text>;
  const store = v.side === 'STORE';
  const canCancel = store ? ['PLACED', 'ACCEPTED', 'READY'].includes(v.status) : ['OPEN', 'TAKEN', 'UNPAID', 'PLACED', 'ACCEPTED', 'READY'].includes(v.status);
  const w = medTripWords[lang];
  const leave = (): void => void act(() => api.post(`${desk}/pass`, {}).then(onLeave));
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.pad} keyboardShouldPersistTaps="handled">
      <Text style={styles.small}>
        {v.medNumber} · {istWhen(v.createdAt, lang)}
      </Text>
      <Text style={styles.h1}>{store ? m.stShop[v.status] : m.st[v.status]}</Text>
      {!store && v.status === 'OPEN' ? <Text style={styles.help}>{m.openHelp}</Text> : null}
      {v.cancelReason ? <Text style={styles.help}>{v.cancelReason}</Text> : null}
      {Number(v.refunded) > 0 && !store ? <Text style={styles.ok}>{m.refunded(rs(v.refunded))}</Text> : null}
      {!store && v.status === 'DELIVERED' ? <RateService lang={lang} refNo={v.medNumber} /> : null}
      {v.rxUrl || v.note ? (
        <View style={styles.card}>
          {v.rxUrl ? <RxView lang={lang} url={v.rxUrl} web={`/${store ? 'seller' : 'mera'}/dawa/${v.medNumber}`} /> : null}
          {v.note ? <Text style={styles.text}>“{v.note}”</Text> : null}
          {store && v.village && !v.ship ? <Text style={styles.help}>{v.village}</Text> : null}
        </View>
      ) : null}

      {store && v.status === 'OPEN' ? (
        <>
          <Button label={m.take} size="lg" loading={busy} onPress={() => void act(() => api.post(`${desk}/take`, {}))} />
          <Button label={m.pass} variant="ghost" disabled={busy} onPress={leave} />
        </>
      ) : null}
      {store && v.kind === 'PARCHI' && ['TAKEN', 'UNPAID'].includes(v.status) ? <BillForm lang={lang} v={v} busy={busy} onSend={(lines) => act(() => api.post(`${desk}/bill`, { lines }))} onPass={leave} /> : null}
      {v.lines.length && !(store && ['TAKEN', 'UNPAID'].includes(v.status)) ? <Bill m={m} v={v} /> : null}

      {needMoney ? (
        <View style={[styles.card, styles.hot]}>
          <Text style={styles.h2}>{m.payTitle}</Text>
          {v.payBy ? <Text style={styles.help}>{m.payBefore(istWhen(v.payBy, lang))}</Text> : null}
          {money.online ? <Button label={m.payOnline} size="lg" loading={busy} onPress={() => void act(() => openMedPayment(number))} /> : null}
          <Button label={m.payWallet(rs(money.wallet))} variant={money.online ? 'secondary' : 'primary'} size="lg" loading={busy} disabled={Number(money.wallet) < Number(v.total)} onPress={() => void act(() => api.post(`${path}/pay`, { method: 'WALLET' }))} />
        </View>
      ) : null}
      {v.otp ? (
        <View style={[styles.card, styles.hot]}>
          <Text style={styles.text}>{v.byRider ? w.codeRider : m.code}</Text>
          <Text style={styles.code}>{v.otp}</Text>
        </View>
      ) : null}
      {v.trip ? <TripCard lang={lang} v={v} busy={busy} onChat={chatOn && !store ? () => void act(async () => onChat((await api.post<{ id: number }>(`/chats/med-rider/${number}`, {})).id)) : undefined} /> : null}
      {store && v.ship && !v.byRider ? (
        <View style={styles.card}>
          <Text style={styles.strong}>{v.ship.name}</Text>
          <Text style={styles.text}>{[v.ship.line1, v.ship.landmark, v.ship.village].filter(Boolean).join(', ')}</Text>
          {v.ship.lat ? <Button label={m.map} variant="ghost" onPress={() => void Linking.openURL(`geo:${v.ship!.lat},${v.ship!.lng}?q=${v.ship!.lat},${v.ship!.lng}`).catch(() => undefined)} /> : null}
        </View>
      ) : null}
      {store && v.status === 'PLACED' ? (
        <View style={styles.card}>
          {v.rxUrl ? <Tick label={m.rxSeen} on={seen} onChange={setSeen} /> : null}
          <Button label={m.accept} size="lg" loading={busy} disabled={Boolean(v.rxUrl) && !seen} onPress={() => void act(() => api.post(`${desk}/accept`, { rxSeen: seen }))} />
        </View>
      ) : null}
      {store && v.status === 'ACCEPTED' ? <PackForm m={m} lines={v.lines} busy={busy} label={v.byRider ? w.ready : m.sendOut} oath onSend={(lines) => void act(() => api.post(`${desk}/out`, { lines, consent: true }))} /> : null}
      {store && v.status === 'OUT' && !v.byRider ? (
        <View style={styles.card}>
          <Input label={m.deliverTitle} keyboardType="number-pad" maxLength={4} value={otp} onChangeText={(x) => setOtp(x.replace(/\D/g, ''))} />
          <Button label={m.deliver} size="lg" loading={busy} disabled={otp.length !== 4} onPress={() => void act(() => api.post(`${desk}/deliver`, { otp }))} />
        </View>
      ) : null}
      {err ? <Text style={styles.err} accessibilityRole="alert">{err}</Text> : null}

      <Returns m={m} v={v} busy={busy} act={act} />
      {v.returnBy ? <AskReturn lang={lang} v={v} busy={busy} onSend={(b) => act(() => api.post(`${path}/return`, b))} /> : null}
      {chatOn && v.chat ? <Button label={m.chat} variant="secondary" disabled={busy} onPress={() => void act(async () => onChat((await api.post<{ id: number }>(`/chats/med/${number}`, {})).id))} /> : null}
      {canCancel ? (
        sure ? (
          <View style={styles.card}>
            {Number(v.amountPaid) > 0 && !store ? <Text style={styles.text}>{m.cancelBack}</Text> : null}
            <Input label={m.cancelWhy} maxLength={255} value={why} onChangeText={setWhy} />
            <Button label={store ? m.refuse : m.cancelYes} variant="danger" loading={busy} disabled={why.trim().length < 3} onPress={() => void act(() => api.post(`${path}/cancel`, { reason: why.trim() })).then((ok) => ok && setSure(false))} />
            <Button label={m.close} variant="ghost" onPress={() => setSure(false)} />
          </View>
        ) : (
          <Button label={store ? m.refuse : m.cancel} variant="ghost" onPress={() => setSure(true)} />
        )
      ) : null}
    </ScrollView>
  );
}

/** C245 — who fetches or brings it, and where he is right now (same as the website). */
function TripCard({ lang, v, busy, onChat }: { lang: L; v: MedOrderView; busy: boolean; onChat?: () => void }): React.JSX.Element {
  const w = medTripWords[lang];
  const t = v.trip!;
  const name = t.riderName ?? w.rider;
  if (t.status === 'SEARCHING')
    return (
      <View style={styles.card}>
        <Text style={styles.text}>{t.escalated ? w.slow : w.looking}</Text>
      </View>
    );
  const back = t.kind !== 'DELIVER';
  const gone = t.status === 'PICKED';
  const text = v.side === 'STORE' ? (gone ? w.shopGone(name) : t.kind === 'RETURN' ? w.fetching(name) : w.shopWait(name)) : back ? (gone && t.kind === 'RETURN' ? w.carrying(name) : w.fetching(name)) : gone ? w.onWay(name) : w.coming(name);
  const at = t.riderAt;
  return (
    <View style={styles.card} accessibilityLiveRegion="polite">
      <Text style={styles.strong}>{text}</Text>
      {at ? (
        <>
          <Text style={at.stale ? styles.help : styles.ok}>{at.stale ? w.old : `● ${w.live}`}</Text>
          <LiveMap label={w.where} height={260} markers={[...(v.ship?.lat && v.ship.lng ? [{ lat: v.ship.lat, lng: v.ship.lng, kind: 'pin' as const, label: w.home }] : []), { lat: at.lat, lng: at.lng, kind: 'rider', label: name, stale: at.stale }]} trip={v.side === 'CUSTOMER' ? { kind: 'MED', no: v.medNumber, leg: t.status } : undefined} />
        </>
      ) : null}
      {onChat ? <Button label={w.talkRider} variant="secondary" disabled={busy} onPress={onChat} /> : null}
    </View>
  );
}

function Bill({ m, v }: { m: MedWords; v: MedOrderView }): React.JSX.Element {
  const row = (a: string, b: string, big = false): React.JSX.Element => (
    <View style={styles.between}>
      <Text style={big ? styles.h2 : styles.text}>{a}</Text>
      <Text style={big ? styles.h2 : styles.text}>₹{rs(b)}</Text>
    </View>
  );
  return (
    <View style={styles.card}>
      <Text style={styles.h2}>{m.billTitle}</Text>
      {v.store ? (
        <>
          <Text style={styles.strong}>{v.store.name}</Text>
          {v.store.address ? <Text style={styles.help}>{v.store.address}</Text> : null}
          <Text style={styles.help}>
            {m.licence} {v.store.licenceNo}
          </Text>
          <Text style={styles.help}>
            {m.pharmacist} {v.store.pharmacist} · {m.regNo} {v.store.pharmacistReg}
          </Text>
        </>
      ) : null}
      {v.lines.map((l) => (
        <View key={l.id} style={styles.line}>
          <View style={styles.between}>
            <Text style={[styles.strong, { flex: 1 }]}>{l.name}</Text>
            <Text style={styles.strong}>₹{rs(l.lineTotal)}</Text>
          </View>
          <Text style={styles.help}>{[l.company, l.pack, `${l.quantity} × ₹${rs(l.price)}`].filter(Boolean).join(' · ')}</Text>
          {l.batchNo && l.expiry ? (
            <Text style={styles.help}>
              {m.batch} {l.batchNo} · {m.exp(mmYyyy(l.expiry))}
            </Text>
          ) : null}
        </View>
      ))}
      <View style={styles.line}>
        {row(m.fee, v.deliveryFee)}
        {row(m.total, v.total ?? '0', true)}
      </View>
      {v.earning && v.side === 'STORE' ? <Text style={styles.ok}>{m.earn(rs(v.earning))}</Text> : null}
    </View>
  );
}

type Stamp = { batchNo: string; expiry: string };
function PackForm({ m, lines, busy, label, oath = false, onSend }: { m: MedWords; lines: { id: number; name: string; quantity: number }[]; busy: boolean; label: string; oath?: boolean; onSend: (x: ({ id: number } & Stamp)[]) => void }): React.JSX.Element {
  const [f, setF] = useState<Record<number, Stamp>>({});
  const [yes, setYes] = useState(!oath);
  const at = (id: number): Stamp => f[id] ?? { batchNo: '', expiry: '' };
  const ok = yes && lines.every((l) => at(l.id).batchNo.trim().length >= 2 && monthOk(at(l.id).expiry));
  return (
    <View style={styles.card}>
      <Text style={styles.h2}>{m.packTitle}</Text>
      {lines.map((l) => (
        <View key={l.id} style={styles.line}>
          <Text style={styles.strong}>
            {l.name} × {l.quantity}
          </Text>
          <Input label={m.batchNo} maxLength={40} value={at(l.id).batchNo} onChangeText={(x) => setF({ ...f, [l.id]: { ...at(l.id), batchNo: x.toUpperCase() } })} />
          <MonthInput label={m.expMonth} value={at(l.id).expiry} onChange={(expiry) => setF({ ...f, [l.id]: { ...at(l.id), expiry } })} />
        </View>
      ))}
      {oath ? <Tick label={m.packOath} on={yes} onChange={setYes} /> : null}
      <Button label={label} size="lg" loading={busy} disabled={!ok} onPress={() => onSend(lines.map((l) => ({ id: l.id, batchNo: at(l.id).batchNo.trim(), expiry: at(l.id).expiry })))} />
    </View>
  );
}

type Line = { itemId?: number; name: string; company: string; pack: string; quantity: string; price: string };
const BLANK: Line = { name: '', company: '', pack: '', quantity: '1', price: '' };
function BillForm({ lang, v, busy, onSend, onPass }: { lang: L; v: MedOrderView; busy: boolean; onSend: (lines: unknown[]) => Promise<boolean>; onPass: () => void }): React.JSX.Element {
  const m = medDict[lang];
  const [open, setOpen] = useState(v.status !== 'UNPAID');
  const [mine, setMine] = useState<MedItemMine[]>([]);
  const [pick, setPick] = useState<number | null>(null);
  const [rows, setRows] = useState<Line[]>(v.lines.length ? v.lines.map((l) => ({ name: l.name, company: l.company ?? '', pack: l.pack, quantity: String(l.quantity), price: rs(l.price) })) : [BLANK]);
  useEffect(() => {
    void api.get<MedStoreMine>('/seller/med/store').then((s) => setMine(s.items.filter((i) => i.isOn && i.status !== 'REJECTED')), () => undefined);
  }, []);
  if (!open)
    return (
      <>
        <Text style={[styles.card, styles.hot, styles.text]}>{m.billSent}</Text>
        <Bill m={m} v={v} />
        <Button label={m.billFix} variant="ghost" onPress={() => setOpen(true)} />
      </>
    );
  const set = (n: number, x: Partial<Line>): void => setRows(rows.map((r, i) => (i === n ? { ...r, ...x } : r)));
  const ok = rows.every((r) => r.name.trim().length >= 2 && r.pack.trim() && Number(r.quantity) >= 1 && Number(r.price) >= 1);
  const total = rows.reduce((a, r) => a + Number(r.quantity) * Number(r.price || 0), 0);
  return (
    <View style={styles.card}>
      <Text style={styles.h2}>{m.makeBill}</Text>
      {rows.map((r, n) => (
        <View key={n} style={[styles.line, { gap: space[2] }]}>
          {mine.length ? <Button label={m.fromMine} variant="ghost" onPress={() => setPick(pick === n ? null : n)} /> : null}
          {pick === n
            ? mine.map((i) => (
                <Choice
                  key={i.id}
                  label={`${i.name} · ${i.pack}`}
                  on={r.itemId === i.id}
                  onPress={() => {
                    set(n, { itemId: i.id, name: i.name, company: i.company, pack: i.pack, price: rs(i.price) });
                    setPick(null);
                  }}
                />
              ))
            : null}
          <Input label={m.medName} maxLength={120} value={r.name} onChangeText={(name) => set(n, { name, itemId: undefined })} />
          <Input label={m.company} maxLength={100} value={r.company} onChangeText={(company) => set(n, { company })} />
          <Input label={m.pack} maxLength={60} value={r.pack} onChangeText={(pack) => set(n, { pack })} />
          <View style={{ flexDirection: 'row', gap: space[2] }}>
            <View style={{ flex: 1 }}>
              <Input label={m.qty} keyboardType="number-pad" maxLength={3} value={r.quantity} onChangeText={(x) => set(n, { quantity: x.replace(/\D/g, '') })} />
            </View>
            <View style={{ flex: 1 }}>
              <Input label={m.price} keyboardType="decimal-pad" value={r.price} onChangeText={(x) => set(n, { price: moneyText(x) })} />
            </View>
          </View>
          {rows.length > 1 ? <Button label={m.dropLine} variant="ghost" onPress={() => setRows(rows.filter((_, i) => i !== n))} /> : null}
        </View>
      ))}
      {rows.length < 30 ? <Button label={`+ ${m.addLine}`} variant="ghost" onPress={() => setRows([...rows, BLANK])} /> : null}
      <Button
        label={m.sendBill(rs(total))}
        size="lg"
        loading={busy}
        disabled={!ok}
        onPress={() => void onSend(rows.map((r) => ({ itemId: r.itemId, name: r.name.trim(), company: r.company.trim() || undefined, pack: r.pack.trim(), quantity: Number(r.quantity), price: Number(r.price) }))).then((done) => done && setOpen(false))}
      />
      <Button label={m.passAfter} variant="ghost" disabled={busy} onPress={onPass} />
    </View>
  );
}

function Returns({ m, v, busy, act }: { m: MedWords; v: MedOrderView; busy: boolean; act: Act }): React.JSX.Element {
  const [no, setNo] = useState('');
  const store = v.side === 'STORE';
  return (
    <>
      {v.returns.map((r) => (
        <View key={r.id} style={styles.card}>
          <Text style={styles.strong}>
            {m.retKind[r.kind]} · {m.retSt[r.status]}
          </Text>
          <Text style={styles.text}>{r.lines.map((l) => `${l.name} × ${l.quantity}`).join(', ')}</Text>
          <Text style={styles.help}>
            {m.retReason[r.reason]}
            {r.note ? ` · ${r.note}` : ''}
          </Text>
          {Number(r.fee) > 0 ? (
            <Text style={styles.help}>
              {m.fee}: ₹{rs(r.fee)}
            </Text>
          ) : null}
          {r.decideNote ? <Text style={styles.help}>{r.decideNote}</Text> : null}
          {store && r.status === 'ASKED' ? (
            <>
              <Button label={m.retYes} loading={busy} onPress={() => void act(() => api.post(`/seller/med/returns/${r.id}/decide`, { ok: true }))} />
              <Input label={m.retNoWhy} maxLength={255} value={no} onChangeText={setNo} />
              <Button label={m.retNo} variant="ghost" disabled={busy || no.trim().length < 3} onPress={() => void act(() => api.post(`/seller/med/returns/${r.id}/decide`, { ok: false, note: no.trim() }))} />
            </>
          ) : null}
          {store && r.status === 'ACCEPTED' ? (
            r.kind === 'RETURN' ? (
              <Button label={m.retGot} loading={busy} onPress={() => void act(() => api.post(`/seller/med/returns/${r.id}/done`, {}))} />
            ) : (
              <PackForm m={m} lines={r.lines} busy={busy} label={m.retGave} onSend={(lines) => void act(() => api.post(`/seller/med/returns/${r.id}/done`, { lines }))} />
            )
          ) : null}
        </View>
      ))}
    </>
  );
}

function AskReturn({ lang, v, busy, onSend }: { lang: L; v: MedOrderView; busy: boolean; onSend: (b: unknown) => Promise<boolean> }): React.JSX.Element {
  const m = medDict[lang];
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<MedReturnKind>('RETURN');
  const [reason, setReason] = useState<MedReturnReason | null>(null);
  const [n, setN] = useState<Record<number, number>>({});
  const [note, setNote] = useState('');
  const items = Object.entries(n).filter(([, q]) => q > 0).map(([id, quantity]) => ({ id: Number(id), quantity }));
  const fee = Number(v.returnFee) > 0;
  return (
    <View style={styles.card}>
      <Text style={styles.h2}>{m.retTitle}</Text>
      <Text style={styles.help}>{m.retLead(istWhen(v.returnBy!, lang))}</Text>
      {open ? (
        <>
          <View style={styles.row}>
            {(['RETURN', 'REPLACE'] as const).map((k) => (
              <Choice key={k} label={m.retKind[k]} on={kind === k} onPress={() => setKind(k)} />
            ))}
          </View>
          <Text style={styles.strong}>{m.retWhat}</Text>
          {v.lines.map((l) => (
            <View key={l.id} style={styles.between}>
              <Text style={[styles.text, { flex: 1 }]}>{l.name}</Text>
              <Stepper label={l.name} m={m} n={n[l.id] ?? 0} max={l.quantity} onChange={(q) => setN({ ...n, [l.id]: q })} />
            </View>
          ))}
          <Text style={styles.strong}>{m.retWhy}</Text>
          {MED_RETURN_REASONS.map((r) => (
            <Choice key={r} label={m.retReason[r]} on={reason === r} onPress={() => setReason(r)} />
          ))}
          <TextInput accessibilityLabel={m.note} placeholder={m.note} maxLength={300} value={note} onChangeText={setNote} style={styles.choice} />
          <Text style={fee ? styles.warn : styles.ok}>{fee ? `${m.retFee(rs(v.returnFee))} ${kind === 'REPLACE' ? m.retFeeWallet : m.retFeeCut}` : m.retFree}</Text>
          <Button label={m.retSend} size="lg" loading={busy} disabled={!reason || !items.length} onPress={() => void onSend({ kind, reason, items, note: note.trim() || undefined }).then((ok) => ok && setOpen(false))} />
        </>
      ) : (
        <Button label={m.retOpen} variant="secondary" onPress={() => setOpen(true)} />
      )}
    </View>
  );
}

export function Stepper({ label, m, n, max = 50, onChange }: { label: string; m: MedWords; n: number; max?: number; onChange: (n: number) => void }): React.JSX.Element {
  return (
    <View style={styles.stepper}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${m.less}: ${label}`} onPress={() => onChange(Math.max(0, n - 1))} style={styles.step}>
        <Text style={styles.stepText}>−</Text>
      </Pressable>
      <Text style={styles.strong}>{n}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`${m.plus}: ${label}`} onPress={() => onChange(Math.min(max, n + 1))} style={styles.step}>
        <Text style={styles.stepText}>+</Text>
      </Pressable>
    </View>
  );
}
