import React, { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { BulkAdminView, BulkListRow, BulkStatus, Permission } from '@fb/shared-types';
import type { StaffStackParamList } from '../../navigation/StaffStack';
import { AdminScreen, Btn, Card, Chips, Empty, Field, Pill, Row, TextField } from '../../components/admin/AdminKit';
import { DayPicker, istDay } from '../../components/DayPicker';
import { useAdminAction } from '../../hooks/useAdminAction';
import { api, errText } from '../../services/api';
import { startCall } from '../../services/callBus';
import { useAuth } from '../../store/auth';
import { colors, font, space, type as t } from '../../theme/tokens';

const STATUSES: BulkStatus[] = ['NEW', 'CONTACTED', 'QUOTED', 'PAID', 'DONE', 'CANCELLED'];
const LABEL: Record<BulkStatus, string> = { NEW: 'New', CONTACTED: 'Talked', QUOTED: 'Price sent', PAID: 'Accepted', DONE: 'Delivered', CANCELLED: 'Cancelled' };
type Line = { name: string; pack: string; quantity: string; price: string };
const paise = (s: string): number => Math.round((Number(s) || 0) * 100);
const num = (v: string): string => v.replace(/[^\d.]/g, '');

/** v2 P11d (C169) — big orders for staff, same API and steps as /admin/bulk on the website. */
export default function AdminBulkScreen({ route, navigation }: NativeStackScreenProps<StaffStackParamList, 'AdminBulk'>): React.JSX.Element {
  const [no, setNo] = useState<string | null>(route.params?.no ?? null);
  const [status, setStatus] = useState<BulkStatus>('NEW');
  const [rows, setRows] = useState<{ items: BulkListRow[]; counts: Record<string, number> } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (route.params?.no) setNo(route.params.no);
  }, [route.params?.no]);
  useEffect(() => {
    if (no) return;
    let on = true;
    setRows(null);
    setErr(null);
    api.get<{ items: BulkListRow[]; counts: Record<string, number> }>(`/admin/bulk-requests?status=${status}`).then((r) => on && setRows(r), (e: unknown) => on && setErr(errText(e, true)));
    return () => {
      on = false;
    };
  }, [status, no, tick]);
  if (no) return <One key={no} no={no} onBack={() => {
          navigation.setParams({ no: undefined }); // so that the same notification can open it again
          setNo(null);
        }} />;
  return (
    <AdminScreen title="Big orders" err={err} loading={rows === null && !err} onRefresh={() => setTick((n) => n + 1)}>
      <Chips<BulkStatus> value={status} onChange={setStatus} options={STATUSES.map((s) => ({ key: s, label: rows?.counts[s] ? `${LABEL[s]} · ${rows.counts[s]}` : LABEL[s] }))} />
      {rows && !rows.items.length ? <Empty text="Nothing here." /> : null}
      {rows?.items.map((r) => (
        <Pressable key={r.number} accessibilityRole="button" onPress={() => setNo(r.number)}>
          <Card>
            <Row label={r.number} value={r.finalTotal ? `₹${r.finalTotal}` : `about ₹${r.estTotal}`} strong />
            <Row label={r.customerName ?? 'Customer'} value={r.village ?? '—'} />
            <Row label={r.occasion} value={r.deliveryDate ? `delivery ${r.deliveryDate}` : `needed ${r.needDate}`} />
            {Number(r.due) > 0 ? <Row label="Due at delivery" value={`₹${r.due}`} strong /> : null}
            {r.late ? <Pill text="Nobody has talked to him yet" tone="danger" /> : null}
          </Card>
        </Pressable>
      ))}
    </AdminScreen>
  );
}

function One({ no, onBack }: { no: string; onBack: () => void }): React.JSX.Element {
  const { user } = useAuth();
  const can = (p: Permission): boolean => user?.isGlobalAdmin === true || (user?.permissions ?? []).includes(p);
  const { busy, err, ok, setErr, run } = useAdminAction();
  const [r, setR] = useState<BulkAdminView | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [f, setF] = useState({ fee: '0', discount: '0', advance: '', date: '', time: '', note: '', msg: '', reason: '', reference: '', amount: '' });
  const [utr, setUtr] = useState<Record<number, string>>({});
  const set = (p: Partial<typeof f>): void => setF((x) => ({ ...x, ...p }));
  const show = useCallback((v: BulkAdminView): void => {
    setR(v);
    setLines(v.items.map((i) => ({ name: i.name, pack: i.pack ?? '', quantity: String(i.quantity), price: i.price ?? '' })));
    setF({ fee: v.deliveryFee, discount: v.discount, advance: '', date: v.deliveryDate ?? v.needDate, time: v.deliveryTime ?? '', note: v.quoteNote ?? '', msg: '', reason: '', reference: '', amount: '' });
  }, []);
  useEffect(() => {
    api.get<BulkAdminView>(`/admin/bulk-requests/${no}`).then(show, (e: unknown) => setErr(errText(e, true)));
  }, [no, show, setErr]);
  const back = <Btn label="All big orders" tone="secondary" onPress={onBack} />;
  if (!r)
    return (
      <AdminScreen title={no} err={err} loading={!err}>
        {back}
      </AdminScreen>
    );
  const act = (key: string, path: string, body: unknown, done: string, put = false): void => void run(key, () => (put ? api.put<BulkAdminView>(path, body) : api.post<BulkAdminView>(path, body)), done, show);
  const line = (i: number, p: Partial<Line>): void => setLines((ls) => ls.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const total = lines.reduce((s, x) => s + paise(x.price) * (Number(x.quantity) || 0), 0) + paise(f.fee) - paise(f.discount);
  const priced = lines.length > 0 && lines.every((x) => x.name.trim() && Number(x.quantity) > 0 && x.price.trim() !== '');
  const due = Number(r.due) > 0;
  const open = ['NEW', 'CONTACTED', 'QUOTED'].includes(r.status);
  const left = (paise(r.amountPaid) - paise(r.refunded)) / 100;
  const why = f.reason.trim().length >= 3;
  return (
    <AdminScreen title={r.number} err={err} ok={ok}>
      {back}
      <Card>
        <Pill text={LABEL[r.status]} tone={r.status === 'CANCELLED' ? 'danger' : r.status === 'QUOTED' ? 'warn' : 'ok'} />
        <Row label={r.customerName ?? 'Customer'} value={`${r.occasion}${r.people ? ` · ${r.people} people` : ''}`} strong />
        <Row label="Needed" value={r.needDate} />
        <Text style={styles.text}>{[r.ship.name, r.ship.line1, r.ship.landmark, r.ship.village].filter(Boolean).join(', ')}</Text>
        {r.lat && r.lng ? <Btn label="Open his pin on the map" tone="secondary" onPress={() => void Linking.openURL(`https://www.openstreetmap.org/?mlat=${r.lat}&mlon=${r.lng}#map=17/${r.lat}/${r.lng}`)} /> : null}
        {r.note ? <Text style={styles.text}>“{r.note}”</Text> : null}
        {Number(r.amountPaid) > 0 ? <Row label="Paid" value={`₹${r.amountPaid} (${r.payMethod}${r.payReference ? ` · ${r.payReference}` : ''}${r.balanceMethod ? `; the rest ${r.balanceMethod}${r.balanceReference ? ` · ${r.balanceReference}` : ''}` : ''})`} strong /> : null}
        {due ? <Row label="Still due" value={`₹${r.due}`} strong /> : null}
        {Number(r.refunded) > 0 ? <Row label="Given back" value={`₹${r.refunded}`} /> : null}
        {r.cancelReason ? <Text style={styles.bad}>{r.cancelReason}</Text> : null}
        <Text style={styles.head}>His own list</Text>
        {r.asked.map((i, k) => (
          <Text key={k} style={styles.text}>
            • {i.name}
            {i.price === null ? ' — not in our shop' : ` · ${i.quantity} × ${i.pack ?? ''}`}
          </Text>
        ))}
      </Card>
      {can('support.manage') ? (
        <Card>
          <Btn label="Call in the app" onPress={() => startCall({ userId: r.customerId })} />
          <Field label="Message (goes to his customer care chat)">
            <TextField label="Message" multiline value={f.msg} onChangeText={(msg) => set({ msg: msg.slice(0, 1000) })} />
          </Field>
          <Btn label="Send message" tone="secondary" busy={busy === 'msg'} disabled={!f.msg.trim()} onPress={() => void run('msg', () => api.post(`/admin/support/users/${r.customerId}/messages`, { body: f.msg.trim() }), 'Message sent', () => set({ msg: '' }))} />
        </Card>
      ) : null}
      {r.status === 'NEW' ? <Btn label="I have talked to him" busy={busy === 'contacted'} onPress={() => act('contacted', `/admin/bulk-requests/${no}/contacted`, {}, 'Marked: you have talked to him')} /> : null}
      {open ? (
        <Card>
          <Text style={styles.head}>{r.quoteVersion ? `Price list ${r.quoteVersion} is with him — sending again replaces it` : 'Final price'}</Text>
          {lines.map((x, i) => (
            <View key={i} style={styles.line}>
              <TextField label={`Item ${i + 1} name`} value={x.name} onChangeText={(name) => line(i, { name: name.slice(0, 160) })} />
              <View style={styles.three}>
                <View style={styles.cell}>
                  <TextField label={`Item ${i + 1} pack`} placeholder="Pack" value={x.pack} onChangeText={(pack) => line(i, { pack: pack.slice(0, 60) })} />
                </View>
                <View style={styles.cell}>
                  <TextField label={`Item ${i + 1} count`} keyboardType="number-pad" value={x.quantity} onChangeText={(q) => line(i, { quantity: q.replace(/\D/g, '').slice(0, 6) })} />
                </View>
                <View style={styles.cell}>
                  <TextField label={`Item ${i + 1} price`} placeholder="₹ each" keyboardType="decimal-pad" value={x.price} onChangeText={(p) => line(i, { price: num(p).slice(0, 10) })} />
                </View>
              </View>
              <Btn label="Remove" tone="secondary" onPress={() => setLines((ls) => ls.filter((_, k) => k !== i))} />
            </View>
          ))}
          <Btn label="+ Add an item" tone="secondary" onPress={() => setLines((ls) => [...ls, { name: '', pack: '', quantity: '1', price: '' }])} />
          <Field label="Delivery charge (₹)">
            <TextField label="Delivery charge" keyboardType="decimal-pad" value={f.fee} onChangeText={(v) => set({ fee: num(v) })} />
          </Field>
          <Field label="Discount (₹)">
            <TextField label="Discount" keyboardType="decimal-pad" value={f.discount} onChangeText={(v) => set({ discount: num(v) })} />
          </Field>
          <Field label="Advance (₹) — empty: the usual percent. The rest is taken at delivery">
            <TextField label="Advance" placeholder={r.quoteVersion && r.advance ? `last time ${r.advance}` : 'automatic'} keyboardType="decimal-pad" value={f.advance} onChangeText={(v) => set({ advance: num(v) })} />
          </Field>
          <Field label={`Delivery date: ${f.date}`}>
            <DayPicker value={f.date} min={istDay()} lang="en" onChange={(date) => set({ date })} />
          </Field>
          <Field label="Time (as he will read it)">
            <TextField label="Time" value={f.time} onChangeText={(v) => set({ time: v.slice(0, 40) })} />
          </Field>
          <Field label="Note for the customer">
            <TextField label="Note" multiline value={f.note} onChangeText={(v) => set({ note: v.slice(0, 500) })} />
          </Field>
          <Text style={styles.total}>Total ₹{(total / 100).toFixed(2)}</Text>
          {priced ? null : <Text style={styles.text}>Every item needs a name, a count and a price.</Text>}
          <Btn
            label="Send the price"
            busy={busy === 'quote'}
            disabled={!priced || !f.date}
            onPress={() => act('quote', `/admin/bulk-requests/${no}/quote`, { lines: lines.map((x) => ({ name: x.name.trim(), pack: x.pack.trim() || undefined, quantity: Number(x.quantity), price: x.price })), deliveryFee: f.fee || '0', discount: f.discount || '0', advance: f.advance || undefined, deliveryDate: f.date, deliveryTime: f.time.trim() || undefined, note: f.note.trim() || undefined }, 'Price sent to the customer', true)}
          />
        </Card>
      ) : (
        <Card>
          <Text style={styles.head}>Price list {r.quoteVersion}</Text>
          {r.items.map((i, k) => (
            <Row key={k} label={`${i.name} · ${i.quantity} × ${i.pack ?? ''} ₹${i.price ?? '—'}`} value={`₹${i.lineTotal ?? '—'}`} />
          ))}
          {r.finalTotal ? <Row label="Total" value={`₹${r.finalTotal}`} strong /> : null}
          {r.advance && r.advance !== r.finalTotal ? <Row label="Advance" value={`₹${r.advance}`} /> : null}
        </Card>
      )}
      {r.status === 'QUOTED' && r.finalTotal ? <Row label="With him: advance now / at delivery" value={`₹${r.advance} / ₹${((paise(r.finalTotal) - paise(r.advance ?? '0')) / 100).toFixed(2)}`} strong /> : null}
      {r.payPart && can('payments.verify') ? (
        <Card>
          <Field label={`He paid ${r.payPart === 'ADVANCE' ? 'the advance' : 'the rest'} in cash or by bank: who took ₹${r.payAmount} / UTR (exactly this amount)`}>
            <TextField label="Reference" value={f.reference} onChangeText={(v) => set({ reference: v.slice(0, 80) })} />
          </Field>
          <Btn label={`Record ₹${r.payAmount} received`} busy={busy === 'paid'} disabled={f.reference.trim().length < 3} onPress={() => act('paid', `/admin/bulk-requests/${no}/paid-by-hand`, { version: r.quoteVersion, part: r.payPart, reference: f.reference.trim() }, 'Payment recorded')} />
        </Card>
      ) : null}
      {r.status === 'PAID' ? (
        <Card>
          <Text style={styles.head}>
            Delivery {r.deliveryDate} {r.deliveryTime ?? ''}
          </Text>
          {due ? <Text style={styles.text}>Take ₹{r.due} at delivery. He can also pay it from his phone{can('payments.verify') ? '' : '; cash is recorded by somebody who may verify payments'}. “Delivered” opens after that.</Text> : null}
          <Btn label="Delivered" disabled={due} busy={busy === 'done'} onPress={() => act('done', `/admin/bulk-requests/${no}/done`, {}, 'Marked delivered')} />
        </Card>
      ) : null}
      {r.refunds.length ? (
        <Card>
          <Text style={styles.head}>Money back</Text>
          {r.refunds.map((x) => {
            const hand = (x.method === 'MANUAL' && x.status === 'PENDING') || x.status === 'FAILED';
            return (
              <View key={x.id} style={styles.line}>
                <Row label={x.method === 'WALLET' ? 'To his wallet' : x.method === 'ONLINE' ? 'To the account he paid from' : 'By hand (bank / UPI)'} value={`₹${x.amount}`} strong />
                <Text style={x.status === 'FAILED' ? styles.bad : styles.text}>{x.status === 'SENT' ? `Sent${x.reference ? ` · ${x.reference}` : ''}` : x.status === 'FAILED' ? 'Cashfree refused' : hand ? 'You must send it' : 'On its way'}</Text>
                {hand && can('payments.refund') ? (
                  <>
                    {x.status === 'FAILED' ? <Btn label="Try Cashfree again" busy={busy === 'retry'} onPress={() => act('retry', `/admin/bulk-requests/${no}/refunds/${x.id}/retry`, {}, 'Sent to Cashfree again')} /> : null}
                    <Field label={x.status === 'FAILED' ? 'Or sent from the bank: reference (UTR). Check the Cashfree dashboard first' : 'After sending it: bank reference (UTR)'}>
                      <TextField label="Bank reference" value={utr[x.id] ?? ''} onChangeText={(v) => setUtr((u) => ({ ...u, [x.id]: v.slice(0, 80) }))} />
                    </Field>
                    <Btn label="Sent" tone="secondary" busy={busy === 'sent'} disabled={(utr[x.id] ?? '').trim().length < 3} onPress={() => act('sent', `/admin/bulk-requests/${no}/refunds/${x.id}/sent`, { reference: (utr[x.id] ?? '').trim() }, 'Written down — he has been told')} />
                  </>
                ) : null}
              </View>
            );
          })}
        </Card>
      ) : null}
      {r.status !== 'CANCELLED' && (r.status !== 'DONE' || (can('payments.refund') && left > 0)) ? (
        <Card>
          <Field label="Reason (the customer reads it)">
            <TextField label="Reason" value={f.reason} onChangeText={(v) => set({ reason: v.slice(0, 255) })} />
          </Field>
          {r.status === 'PAID' ? (
            <>
              <DayPicker value={f.date} min={istDay()} lang="en" onChange={(date) => set({ date })} />
              <Btn label={`Change delivery to ${f.date}`} tone="secondary" busy={busy === 'move'} disabled={!why || !f.date} onPress={() => act('move', `/admin/bulk-requests/${no}/delivery`, { deliveryDate: f.date, deliveryTime: f.time.trim() || undefined, reason: f.reason.trim() }, 'Delivery changed', true)} />
            </>
          ) : null}
          {can('payments.refund') && left > 0 ? (
            <>
              <Field label={`Give back a part (up to ₹${left.toFixed(2)}, the way it came)`}>
                <TextField label="Amount" keyboardType="decimal-pad" value={f.amount} onChangeText={(v) => set({ amount: num(v) })} />
              </Field>
              <Btn label="Give back" tone="secondary" busy={busy === 'refund'} disabled={!why || !(Number(f.amount) > 0)} onPress={() => act('refund', `/admin/bulk-requests/${no}/refund`, { amount: f.amount, reason: f.reason.trim() }, 'Going back the way it came — see “Money back”')} />
            </>
          ) : null}
          {r.status !== 'DONE' && (left <= 0 || can('payments.refund')) ? <Btn label={left > 0 ? `Cancel and give back ₹${left.toFixed(2)}` : 'Cancel this order'} tone="danger" busy={busy === 'cancel'} disabled={!why} onPress={() => act('cancel', `/admin/bulk-requests/${no}/cancel`, { reason: f.reason.trim() }, 'Cancelled')} /> : null}
        </Card>
      ) : null}
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  text: { fontSize: t.base, color: colors.ink2 },
  bad: { fontSize: t.base, color: colors.danger },
  head: { fontSize: t.md, fontFamily: font.bodySemi, color: colors.ink, marginTop: space[2] },
  total: { fontSize: t.lg, fontFamily: font.bodySemi, color: colors.ink },
  line: { gap: space[2], borderBottomWidth: 1, borderBottomColor: colors.line, paddingBottom: space[3] },
  three: { flexDirection: 'row', gap: space[2] },
  cell: { flex: 1 },
});
