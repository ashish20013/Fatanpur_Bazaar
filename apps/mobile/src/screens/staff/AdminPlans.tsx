import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import type { PlanView, SubscriptionView } from '@fb/shared-types';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Btn, Card, Field, Pill, TextField } from '../../components/admin/AdminKit';
import { rupees as rs } from '../../utils/format';

const rupees = (v: string | number | null | undefined): string => `₹${rs(v)}`;
/** "1.000" + "kg" → "1 kg" */
const qty = (v: string | null, u: string | null): string => `${v === null ? '' : String(Number(v))} ${u ?? ''}`.trim();
import { colors, space, type as t } from '../../theme/tokens';

type Item = { productId: number; name: string; quantity: number };
type Found = { id: number; name: string; nameHi: string | null; price: string };
const ddmm = (ymd: string | null): string => (ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}` : '—');

/** v2 P5d — plans on the phone (same API as the website's /admin/plans): make/edit plans, stop plans, refunds. */
export default function AdminPlansScreen(): React.JSX.Element {
  const [tab, setTab] = useState<'plans' | 'active' | 'refunds'>('plans');
  const [plans, setPlans] = useState<PlanView[] | null>(null);
  const [subs, setSubs] = useState<SubscriptionView[]>([]);
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const { busy, err, ok, setErr, run } = useAdminAction();
  const load = useCallback(async () => {
    try {
      setPlans(await api.get<PlanView[]>('/admin/plans'));
      if (tab !== 'plans') setSubs((await api.paged<SubscriptionView>('/admin/subscriptions', tab === 'active' ? { status: 'ACTIVE' } : { refund: '1' })).items);
    } catch (e) {
      setErr(errText(e));
    }
  }, [tab, setErr]);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <AdminScreen title="Weekly / monthly plans" err={err} ok={ok} loading={plans === null}>
      <View style={styles.row}>
        {(['plans', 'active', 'refunds'] as const).map((k) => (
          <Btn key={k} label={k === 'plans' ? 'Plans' : k === 'active' ? 'Active' : 'Refunds due'} tone={tab === k ? 'primary' : 'secondary'} onPress={() => setTab(k)} />
        ))}
      </View>
      {tab === 'plans' ? (
        <View style={{ gap: space[3] }}>
          <Text style={styles.help}>Delivery is free on plans. The customer pays the whole plan first, picks morning/evening and how often. Price is locked when they buy.</Text>
          {editing === 'new' ? (
            <PlanEditor busy={busy === 'new'} onCancel={() => setEditing(null)} save={(b) => void run('new', () => api.post('/admin/plans', b), 'Plan saved', () => { setEditing(null); void load(); })} />
          ) : (
            <Btn label="+ New plan" onPress={() => setEditing('new')} />
          )}
          {(plans ?? []).map((p) => (
            <Card key={p.id}>
              <View style={styles.row}>
                <Text style={styles.h}>{p.nameHi}</Text>
                <Pill text={p.isActive ? 'On sale' : 'Hidden'} tone={p.isActive ? 'ok' : 'muted'} />
                <Pill text={`${p.period === 'WEEKLY' ? 'Weekly' : 'Monthly'} · ${p.days} days`} tone="info" />
              </View>
              <Text style={styles.label}>{p.items.map((i) => `${i.nameHi ?? i.name} × ${i.quantity}`).join(', ') || 'No items'}</Text>
              <Text style={styles.label}>One delivery {rupees(p.perDelivery)}</Text>
              {editing === p.id ? (
                <PlanEditor plan={p} busy={busy === `p${p.id}`} onCancel={() => setEditing(null)} save={(b) => void run(`p${p.id}`, () => api.patch(`/admin/plans/${p.id}`, b), 'Plan saved', () => { setEditing(null); void load(); })} />
              ) : (
                <Btn label="Edit" tone="secondary" onPress={() => setEditing(p.id)} />
              )}
            </Card>
          ))}
        </View>
      ) : (
        <View style={{ gap: space[3] }}>
          {subs.length ? subs.map((s) => <SubCard key={s.subNumber} s={s} busy={busy} run={run} reload={() => void load()} />) : <Text style={styles.label}>Nothing here.</Text>}
        </View>
      )}
    </AdminScreen>
  );
}

function SubCard({ s, busy, run, reload }: { s: SubscriptionView; busy: string | null; run: ReturnType<typeof useAdminAction>['run']; reload: () => void }): React.JSX.Element {
  const [reason, setReason] = useState('');
  const [ref, setRef] = useState('');
  return (
    <Card>
      <View style={styles.row}>
        <Text style={styles.h}>{s.planNameHi}</Text>
        <Pill text={s.status} tone={s.status === 'ACTIVE' ? 'ok' : 'muted'} />
      </View>
      <Text style={styles.label}>{s.subNumber} · {s.customer?.name ?? '—'} · {s.customer?.village ?? ''}</Text>
      <Text style={styles.label}>{s.slot === 'MORNING' ? 'Morning' : 'Evening'} · every {s.everyDays}d · {s.deliveriesDone}/{s.deliveriesTotal} · next {ddmm(s.nextDate)}</Text>
      <Text style={styles.label}>Paid {rupees(s.amountPaid)} · used {rupees(s.amountUsed)}{s.refundStatus === 'PENDING' ? ` · to return ${rupees(s.refundDue)}` : ''}</Text>
      {s.status === 'ACTIVE' || s.status === 'PENDING_PAYMENT' ? (
        <View style={{ gap: space[2] }}>
          <Field label="Reason to stop (customer sees it)"><TextField label="Stop reason" value={reason} onChangeText={setReason} /></Field>
          <Btn label="Stop plan" tone="danger" busy={busy === `c${s.subNumber}`} disabled={reason.trim().length < 2} onPress={() => void run(`c${s.subNumber}`, () => api.post(`/admin/subscriptions/${s.subNumber}/cancel`, { reason: reason.trim() }), 'Plan stopped', reload)} />
        </View>
      ) : null}
      {s.refundStatus === 'PENDING' ? (
        <View style={{ gap: space[2] }}>
          <Btn label={`Refund ${rupees(s.refundDue)} to wallet`} busy={busy === `w${s.subNumber}`} onPress={() => void run(`w${s.subNumber}`, () => api.post(`/admin/subscriptions/${s.subNumber}/refund`, { method: 'WALLET' }), 'Refund sent to wallet', reload)} />
          <Field label="Or: bank / UPI reference of money you sent"><TextField label="Refund reference" value={ref} onChangeText={setRef} /></Field>
          <Btn label="Record bank/UPI refund" tone="secondary" disabled={!ref.trim()} busy={busy === `m${s.subNumber}`} onPress={() => void run(`m${s.subNumber}`, () => api.post(`/admin/subscriptions/${s.subNumber}/refund`, { method: 'MANUAL', reference: ref.trim() }), 'Refund recorded', reload)} />
        </View>
      ) : null}
    </Card>
  );
}

function PlanEditor({ plan, busy, save, onCancel }: { plan?: PlanView; busy: boolean; save: (b: Record<string, unknown>) => void; onCancel: () => void }): React.JSX.Element {
  const [nameHi, setNameHi] = useState(plan?.nameHi ?? '');
  const [nameEn, setNameEn] = useState(plan?.nameEn ?? '');
  const [monthly, setMonthly] = useState(plan?.period === 'MONTHLY');
  const [days, setDays] = useState(String(plan?.days ?? 7));
  const [active, setActive] = useState(plan?.isActive ?? false);
  const [items, setItems] = useState<Item[]>(plan?.items.map((i) => ({ productId: i.productId, name: i.nameHi ?? i.name, quantity: i.quantity })) ?? []);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Found[]>([]);
  const search = async (): Promise<void> => {
    if (q.trim().length < 2) return;
    setFound((await api.paged<Found>('/admin/products', { q: q.trim(), perPage: 10 }).catch(() => ({ items: [] as Found[] }))).items);
  };
  return (
    <View style={{ gap: space[2] }}>
      <Field label="Name (Hindi)"><TextField label="Plan name Hindi" value={nameHi} onChangeText={setNameHi} /></Field>
      <Field label="Name (English)"><TextField label="Plan name English" value={nameEn} onChangeText={setNameEn} /></Field>
      <View style={styles.row}>
        <Text style={styles.label}>Monthly</Text>
        <Switch value={monthly} onValueChange={(v) => { setMonthly(v); setDays(v ? '30' : '7'); }} accessibilityLabel="Monthly plan" />
        <Text style={styles.label}>On sale</Text>
        <Switch value={active} onValueChange={setActive} accessibilityLabel="Plan on sale" />
      </View>
      <Field label="Days the plan runs"><TextField label="Plan days" keyboardType="number-pad" value={days} onChangeText={(v) => setDays(v.replace(/\D/g, ''))} /></Field>
      <Text style={styles.h}>Items in every delivery</Text>
      {items.map((i, n) => (
        <View key={i.productId} style={styles.row}>
          <Text style={[styles.label, { flex: 1 }]}>{i.name}</Text>
          <View style={{ width: 64 }}><TextField label={`Quantity ${i.name}`} keyboardType="number-pad" value={String(i.quantity)} onChangeText={(v) => setItems(items.map((x, m) => (m === n ? { ...x, quantity: Math.max(1, Number(v.replace(/\D/g, '')) || 1) } : x)))} /></View>
          <Btn label="Remove" tone="secondary" onPress={() => setItems(items.filter((_, m) => m !== n))} />
        </View>
      ))}
      <Field label="Add item — search"><TextField label="Search product" value={q} onChangeText={setQ} placeholder="aloo, tamatar…" /></Field>
      <Btn label="Search" tone="secondary" onPress={() => void search()} />
      {found.map((p) => (
        <View key={p.id} style={styles.row}>
          <Text style={[styles.label, { flex: 1 }]}>{p.nameHi ?? p.name} · {rupees(p.price)}</Text>
          <Btn label="Add" tone="secondary" disabled={items.some((i) => i.productId === p.id)} onPress={() => setItems([...items, { productId: p.id, name: p.nameHi ?? p.name, quantity: 1 }])} />
        </View>
      ))}
      <Btn
        label="Save plan"
        busy={busy}
        disabled={nameHi.trim().length < 2}
        onPress={() => save({ nameHi: nameHi.trim(), nameEn: nameEn.trim() || null, descriptionHi: plan?.descriptionHi ?? null, descriptionEn: plan?.descriptionEn ?? null, period: monthly ? 'MONTHLY' : 'WEEKLY', days: Number(days) || 7, isActive: active, sortOrder: plan?.sortOrder ?? 0, items: items.map((i) => ({ productId: i.productId, quantity: i.quantity })) })}
      />
      <Btn label="Close" tone="secondary" onPress={onCancel} />
    </View>
  );
}

const styles = StyleSheet.create({
  help: { fontSize: t.sm, color: colors.ink3 },
  h: { fontSize: t.md, fontWeight: '700', color: colors.ink },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[2], flexWrap: 'wrap' },
  label: { fontSize: t.base, color: colors.ink2 },
});
