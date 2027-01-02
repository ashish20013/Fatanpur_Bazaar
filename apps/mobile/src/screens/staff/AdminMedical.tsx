import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { MedItemMine, MedOrderListItem, MedOrderView, MedStatus, MedStoreCard } from '@fb/shared-types';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Btn, Card, Chips, Empty, Pill, Row, TextField } from '../../components/admin/AdminKit';
import { ListedEdit } from '../../components/admin/ListedEdit';
import { RxView } from '../../components/medical/bits';
import { KycReview } from '../../components/admin/KycReview';
import { colors, space, type as t } from '../../theme/tokens';

type Store = MedStoreCard & { licenceTill: string; pharmacistReg: string; commissionPct: string; blockedReason: string | null; stopped: string | null };
const ST: Record<MedStatus, string> = { OPEN: 'Prescription, no store yet', TAKEN: 'Store making the bill', UNPAID: 'Waiting for payment', PLACED: 'Waiting for the store', ACCEPTED: 'Being packed', READY: 'Packed, waiting for a rider', OUT: 'On its way', DELIVERED: 'Delivered', CANCELLED: 'Cancelled' };
const TABS = [{ key: 'orders', label: 'Orders' }, { key: 'returns', label: 'Returns' }, { key: 'items', label: 'Medicines' }, { key: 'stores', label: 'Stores' }] as const;
type Tab = (typeof TABS)[number]['key'];

/** v2 P14g — medical stores on the phone (medstore.manage), same as the website /admin/medical. */
export default function AdminMedicalScreen(): React.JSX.Element {
  const [tab, setTab] = useState<Tab>('orders');
  const [orders, setOrders] = useState<MedOrderListItem[] | null>(null);
  const [items, setItems] = useState<MedItemMine[]>([]);
  const [stores, setStores] = useState<Store[]>([]);
  const [open, setOpen] = useState<MedOrderView | null>(null);
  const [why, setWhy] = useState<Record<string, string>>({});
  const admin = useAdminAction();
  const { busy, err, ok, setErr, run } = admin;
  const load = useCallback(async (which: Tab) => {
    try {
      if (which === 'items') setItems((await api.get<{ items: MedItemMine[] }>('/admin/med/items')).items);
      else if (which === 'stores') setStores(await api.get<Store[]>('/admin/med/stores'));
      else setOrders((await api.get<{ items: MedOrderListItem[] }>(`/admin/med/orders${which === 'returns' ? '?status=RETURN' : ''}`)).items);
    } catch (e) {
      setErr(errText(e, true));
      setOrders((o) => o ?? []);
    }
  }, [setErr]);
  useEffect(() => void load(tab), [load, tab]);
  const reason = (k: string): string => (why[k] ?? '').trim();
  const look = (no: string): void => void run(no, () => api.get<MedOrderView>(`/admin/med/orders/${no}`), undefined, setOpen);
  const act = (path: string, body: unknown, msg: string): void =>
    void run(path, () => api.post(path, body), msg, () => {
      void load(tab);
      if (open) look(open.medNumber);
    });
  const saveStore = (s: Store, blockedReason: string | null, msg: string): void => void run(`s${s.id}`, () => api.put(`/admin/med/stores/${s.id}`, { licenceNo: s.licenceNo, licenceTill: s.licenceTill, pharmacist: s.pharmacist, pharmacistReg: s.pharmacistReg, blockedReason }), msg, () => void load('stores'));
  const field = (k: string, label: string): React.JSX.Element => <TextField label={label} placeholder={label} value={why[k] ?? ''} onChangeText={(x) => setWhy({ ...why, [k]: x })} />;
  return (
    <AdminScreen title="Medical stores" err={err} ok={ok} loading={orders === null} onRefresh={() => load(tab)}>
      <Chips options={TABS} value={tab} onChange={setTab} />
      {tab === 'orders' || tab === 'returns' ? (
        <>
          {orders?.length === 0 ? <Empty text="Nothing here." /> : null}
          {orders?.map((o) => (
            <Card key={o.medNumber}>
              <Row label={o.medNumber} value={<Pill text={o.returnOpen ? 'Return open' : ST[o.status]} tone={o.late || o.returnOpen ? 'warn' : o.status === 'DELIVERED' ? 'ok' : 'muted'} />} />
              <Text style={styles.text}>
                {o.storeName ?? 'no store'} · {o.customerName ?? '—'}
                {o.total ? ` · ₹${o.total}` : ''}
              </Text>
              {open?.medNumber !== o.medNumber ? (
                <Btn label="Open" tone="secondary" busy={busy === o.medNumber} onPress={() => look(o.medNumber)} />
              ) : (
                <View style={styles.part}>
                  {open.rxUrl ? <RxView lang="en" url={open.rxUrl} web="/admin/medical" /> : null}
                  {open.lines.map((l) => (
                    <Text key={l.id} style={styles.text}>
                      {l.name} · {l.pack} · {l.quantity} × ₹{l.price}
                      {l.batchNo ? ` · batch ${l.batchNo}, exp ${l.expiry}` : ''}
                    </Text>
                  ))}
                  <Text style={styles.muted}>
                    Paid ₹{open.amountPaid} · returned ₹{open.refunded}
                    {open.cancelReason ? ` · ${open.cancelReason}` : ''}
                  </Text>
                  {open.trip ? <Trip key={`${open.trip.id}${open.trip.status}`} o={open} busy={busy !== null} act={act} /> : null}
                  {field('o', 'Reason (both sides see it)')}
                  {open.returns.map((r) => (
                    <View key={r.id} style={styles.part}>
                      <Text style={styles.text}>
                        {r.kind === 'RETURN' ? 'Money back' : 'Replace'} · {r.reason.toLowerCase().replace('_', ' ')} · {r.lines.map((l) => `${l.name} × ${l.quantity}`).join(', ')} · ₹{r.amount} · charge ₹{r.fee} · {r.status}
                      </Text>
                      {r.status !== 'DONE' ? <Btn label="Accept return" busy={busy !== null} onPress={() => act(`/admin/med/returns/${r.id}/decide`, { ok: true }, 'Accepted')} /> : null}
                      {r.status !== 'DONE' && Number(r.fee) > 0 ? <Btn label="Accept, no charge" tone="secondary" busy={busy !== null} onPress={() => act(`/admin/med/returns/${r.id}/decide`, { ok: true, waive: true }, 'Accepted without the charge')} /> : null}
                      {r.status !== 'DONE' && r.status !== 'REFUSED' ? <Btn label="Refuse" tone="danger" disabled={reason('o').length < 3} busy={busy !== null} onPress={() => act(`/admin/med/returns/${r.id}/decide`, { ok: false, note: reason('o') }, 'Refused')} /> : null}
                    </View>
                  ))}
                  {!['DELIVERED', 'CANCELLED'].includes(open.status) ? <Btn label="Cancel and refund" tone="danger" disabled={reason('o').length < 3} busy={busy !== null} onPress={() => act(`/admin/med/orders/${open.medNumber}/cancel`, { reason: reason('o') }, 'Cancelled, all money returned')} /> : null}
                  {open.status === 'OUT' ? <Btn label="Mark delivered (no code)" tone="secondary" disabled={reason('o').length < 3} busy={busy !== null} onPress={() => act(`/admin/med/orders/${open.medNumber}/finish`, { reason: reason('o') }, 'Marked delivered')} /> : null}
                  <Btn label="Close" tone="secondary" onPress={() => setOpen(null)} />
                </View>
              )}
            </Card>
          ))}
        </>
      ) : tab === 'items' ? (
        <>
          <Text style={styles.muted}>A medicine listed as “no prescription” waits here until you have checked that it may be sold that way.</Text>
          {items.length === 0 ? <Empty text="No medicines yet." /> : null}
          {items.map((i) => (
            <Card key={i.id}>
              <Row label={i.name} value={<Pill text={i.status === 'PENDING' ? 'To check' : i.status === 'LIVE' ? 'Shown' : 'Hidden'} tone={i.status === 'PENDING' ? 'warn' : i.status === 'LIVE' ? 'ok' : 'muted'} />} />
              <Text style={styles.text}>
                {i.salt} · {i.company} · {i.pack} · ₹{i.price}
              </Text>
              <Text style={styles.muted}>
                {i.storeName} · stock {i.stockQty} · exp {i.expiry} · {i.rxRequired ? 'prescription needed' : 'NO prescription'}
                {i.reason ? ` · ${i.reason}` : ''}
              </Text>
              {i.status !== 'LIVE' ? <Btn label="Allow" busy={busy === `i${i.id}`} onPress={() => void run(`i${i.id}`, () => api.post(`/admin/med/items/${i.id}/decide`, { ok: true, reason: null }), 'Shown to customers', () => void load('items'))} /> : null}
              {i.status !== 'REJECTED' ? (
                <>
                  {field(`i${i.id}`, 'Reason to hide')}
                  <Btn label="Hide" tone="secondary" disabled={reason(`i${i.id}`).length < 3} busy={busy === `i${i.id}`} onPress={() => void run(`i${i.id}`, () => api.post(`/admin/med/items/${i.id}/decide`, { ok: false, reason: reason(`i${i.id}`) }), 'Hidden', () => void load('items'))} />
                </>
              ) : null}
              <ListedEdit it={{ subject: 'MED_ITEM', id: i.id, name: i.name, price: i.price, stockQty: i.stockQty, rxRequired: i.rxRequired }} act={admin} onDone={() => void load('items')} />
            </Card>
          ))}
        </>
      ) : (
        <>
          {stores.length === 0 ? <Empty text="No medical stores yet." /> : null}
          {stores.map((s) => (
            <Card key={s.id}>
              <Row label={s.name} value={<Pill text={s.stopped ? 'Stopped' : s.isOpen ? 'Open' : 'Closed'} tone={s.stopped ? 'warn' : s.isOpen ? 'ok' : 'muted'} />} />
              <Text style={styles.text}>
                Licence {s.licenceNo} until {s.licenceTill}
              </Text>
              <Text style={styles.muted}>
                Pharmacist {s.pharmacist} ({s.pharmacistReg}) · commission {s.commissionPct}% · delivery ₹{s.deliveryFee}
              </Text>
              {s.stopped ? <Text style={styles.bad}>{s.stopped}</Text> : null}
              {s.blockedReason ? (
                <Btn label="Start again" tone="secondary" busy={busy === `s${s.id}`} onPress={() => saveStore(s, null, 'The store is running again')} />
              ) : (
                <>
                  {field(`s${s.id}`, 'Reason to stop (the store sees it)')}
                  <Btn label="Stop this store" tone="danger" disabled={reason(`s${s.id}`).length < 3} busy={busy === `s${s.id}`} onPress={() => saveStore(s, reason(`s${s.id}`), 'Stopped. Its medicines are hidden')} />
                </>
              )}
              <KycReview path={`/admin/sellers/${s.id}/documents`} />
              <Text style={styles.muted}>The licence date is changed on the website: Admin → Medical stores.</Text>
            </Card>
          ))}
        </>
      )}
    </AdminScreen>
  );
}

type Rider = { id: number; name: string | null; onDuty: boolean; rideOnly: boolean };
/** C245 — which rider brings (or fetches) it; nobody took it → give it to one, or ask the store. */
function Trip({ o, busy, act }: { o: MedOrderView; busy: boolean; act: (path: string, body: unknown, msg: string) => void }): React.JSX.Element {
  const t0 = o.trip!;
  const [riders, setRiders] = useState<Rider[]>([]);
  const [pick, setPick] = useState<string>(t0.riderId ? String(t0.riderId) : '');
  const free = t0.status === 'SEARCHING' || t0.status === 'TAKEN';
  useEffect(() => {
    if (free) void api.get<Rider[]>('/admin/med/riders').then(setRiders, () => undefined);
  }, [free]);
  return (
    <View style={styles.part}>
      <Text style={styles.text}>
        {{ DELIVER: 'Delivery', RETURN: 'Fetching a return', REPLACE: 'Swap' }[t0.kind]} · {t0.status === 'SEARCHING' ? (t0.escalated ? 'No rider took it' : 'Riders are being rung') : `${t0.riderName ?? 'Rider'} ${t0.status === 'PICKED' ? 'has the packet' : 'took it'}`}
      </Text>
      {free ? (
        <>
          <Chips options={riders.map((r) => ({ key: String(r.id), label: `${r.name ?? `#${r.id}`}${r.onDuty ? '' : ' (off duty)'}${r.rideOnly ? ' (rides)' : ''}` }))} value={pick} onChange={setPick} />
          <Btn label="Give to this rider" disabled={!pick || pick === String(t0.riderId)} busy={busy} onPress={() => act(`/admin/med/trips/${t0.id}/assign`, { riderId: Number(pick) }, 'Given to the rider; his phone rings')} />
          {o.status === 'READY' ? <Btn label="Ask the store to bring it" tone="secondary" busy={busy} onPress={() => act(`/admin/med/orders/${o.medNumber}/store-brings`, {}, 'The store brings it and gets the delivery charge')} /> : null}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  muted: { fontSize: t.sm, color: colors.ink2 },
  text: { fontSize: t.body, color: colors.ink },
  bad: { fontSize: t.sm, color: colors.danger },
  part: { gap: space[2], borderTopWidth: 1, borderTopColor: colors.line, paddingTop: space[2] },
});
