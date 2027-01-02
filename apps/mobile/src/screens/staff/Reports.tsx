import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { SalesReport } from '@fb/shared-types';
import { api, errText } from '../../services/api';
import { Money } from '../../components/Money';
import { Skeleton } from '../../components/Skeleton';
import { ErrorState } from '../../components/EmptyState';
import { colors, radius, space, type as t } from '../../theme/tokens';
import { useScrollBottomPad } from '../../navigation/useScrollPad';
import { usePull } from '../../hooks/usePull';

/*
 * v2 P4b — the website's Reports page on a phone: sales by product / shop / village / rider /
 * customer / hour / day, and the finance dashboard. Same API, same permissions (finance needs
 * payments.view, customers need customers.view — the screen just says so when refused).
 * Excel export is on the website (a file download is not something a shop phone needs).
 */
const BYS = [
  ['product', 'Product'],
  ['seller', 'Shop'],
  ['village', 'Village'],
  ['rider', 'Rider'],
  ['customer', 'Customer'],
  ['hour', 'Hour'],
  ['day', 'Day'],
] as const;
type By = (typeof BYS)[number][0];
const RANGES = [7, 30, 90] as const;
type Row = { key: string; label: string; orders: number; qty: number | null; amount: string; extra?: Record<string, string | null> };
type Breakdown = { rows: Row[]; totals: { orders: number; amount: string } };
type Finance = {
  collected: { method: string; payments: number; amount: string }[];
  refunds: { route: string; payments: number; amount: string }[];
  pending: Record<'upiToVerify' | 'refundQueue' | 'codNotMarked' | 'onlineUnpaid', { count: number; amount: string }>;
  sales: { orders: number; items: string; deliveryFees: string; discounts: string; walletUsed: string; total: string };
};
const ist = (d: Date): string => new Date(d.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
const METHOD: Record<string, string> = { COD: 'COD', GATEWAY: 'Online (Cashfree)', UPI: 'UPI (UTR)' };
const WAITING: [keyof Finance['pending'], string][] = [
  ['upiToVerify', 'UPI to verify'],
  ['refundQueue', 'Refunds pending'],
  ['codNotMarked', 'Cash — delivered, not recorded'],
  ['onlineUnpaid', 'Online — not received'],
];

export default function StaffReportsScreen(): React.JSX.Element {
  const bottomPad = useScrollBottomPad();
  const [tab, setTab] = useState<'sales' | 'finance'>('sales');
  const [by, setBy] = useState<By>('product');
  const [days, setDays] = useState<(typeof RANGES)[number]>(30);
  const [b, setB] = useState<Breakdown | null>(null);
  const [f, setF] = useState<Finance | null>(null);
  const [zero, setZero] = useState<SalesReport['zeroSearch']>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);

  const load = useCallback(async () => {
    setError(null);
    setBusy(true);
    const from = ist(new Date(Date.now() - (days - 1) * 86400_000));
    const to = ist(new Date());
    try {
      if (tab === 'sales') {
        const [br, legacy] = await Promise.all([api.get<Breakdown>(`/admin/reports/breakdown?by=${by}&from=${from}&to=${to}`), api.get<SalesReport>(`/admin/reports/sales?from=${from}&to=${to}`).catch(() => null)]);
        setB(br);
        setZero(legacy?.zeroSearch ?? []);
      } else {
        setF(await api.get<Finance>(`/admin/reports/finance?from=${from}&to=${to}`));
      }
    } catch (e) {
      setError(errText(e, true));
    } finally {
      setBusy(false);
    }
  }, [tab, by, days]);
  const pull = usePull(load);
  useEffect(() => {
    void load();
  }, [load]);

  const chip = (on: boolean, label: string, onPress: () => void): React.JSX.Element => (
    <Pressable key={label} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }} style={[styles.chip, on && styles.chipOn]}>
      <Text style={[styles.chipText, on && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
  const max = Math.max(1, ...(b?.rows ?? []).map((r) => Number(r.amount)));

  return (
    <ScrollView refreshControl={pull} style={styles.screen} contentContainerStyle={{ padding: space[4], paddingBottom: bottomPad, gap: space[3] }}>
      <View style={styles.chips}>
        {chip(tab === 'sales', 'Sales', () => setTab('sales'))}
        {chip(tab === 'finance', 'Finance', () => setTab('finance'))}
      </View>
      <View style={styles.chips}>{RANGES.map((d) => chip(days === d, `${d} days`, () => setDays(d)))}</View>
      {tab === 'sales' ? <View style={styles.chips}>{BYS.map(([k, label]) => chip(by === k, label, () => setBy(k)))}</View> : null}
      {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}
      {busy && !error ? <Skeleton height={160} radius={radius.md} /> : null}

      {!busy && !error && tab === 'sales' && b ? (
        <View style={{ gap: space[3] }}>
          <Text style={styles.total}>
            Total {b.totals.orders} orders · ₹{b.totals.amount} (delivered only)
          </Text>
          <View style={styles.card}>
            {b.rows.length === 0 ? <Text style={styles.empty}>Nothing in these dates.</Text> : null}
            {b.rows.map((r) => (
              <View key={r.key} style={{ gap: 4 }}>
                <View style={styles.rowBetween}>
                  <Text style={styles.itemName} numberOfLines={1}>
                    {r.label}
                    {by === 'customer' && r.extra?.last4 ? ` · …${r.extra.last4}` : ''}
                  </Text>
                  <Text style={styles.rowLabel}>{r.orders}</Text>
                  {r.qty !== null ? <Text style={styles.rowLabel}>×{r.qty}</Text> : null}
                  <Money value={r.amount} size={t.sm} />
                </View>
                {by === 'rider' ? <Text style={styles.rowLabel}>Earning ₹{r.extra?.earning ?? '0.00'} · cash taken ₹{r.extra?.cod ?? '0.00'}</Text> : null}
                <View style={[styles.bar, { width: `${Math.max(2, Math.round((Number(r.amount) / max) * 100))}%` }]} />
              </View>
            ))}
          </View>
          {zero.length ? (
            <View style={styles.card}>
              <Text style={styles.section}>Searches with no result</Text>
              {zero.map((z, i) => (
                <View key={`${z.query}-${i}`} style={styles.rowBetween}>
                  <Text style={styles.itemName}>{z.query}</Text>
                  <Text style={styles.rowLabel}>{z.times}×</Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}

      {!busy && !error && tab === 'finance' && f ? (
        <View style={{ gap: space[3] }}>
          <Text style={styles.section}>Money still waiting</Text>
          <View style={styles.card}>
            {WAITING.map(([k, label]) => (
              <View key={k} style={styles.rowBetween}>
                <Text style={styles.itemName}>{label}</Text>
                <Text style={styles.rowLabel}>{f.pending[k].count}</Text>
                <Money value={f.pending[k].amount} size={t.sm} />
              </View>
            ))}
          </View>
          <Text style={styles.section}>Money in (by the day it came)</Text>
          <View style={styles.card}>
            {f.collected.length === 0 ? <Text style={styles.empty}>Nothing in these dates.</Text> : null}
            {f.collected.map((c) => (
              <View key={c.method} style={styles.rowBetween}>
                <Text style={styles.itemName}>{METHOD[c.method] ?? c.method}</Text>
                <Text style={styles.rowLabel}>{c.payments}</Text>
                <Money value={c.amount} size={t.sm} />
              </View>
            ))}
          </View>
          <Text style={styles.section}>Money given back</Text>
          <View style={styles.card}>
            {f.refunds.length === 0 ? <Text style={styles.empty}>Nothing in these dates.</Text> : null}
            {f.refunds.map((r) => (
              <View key={r.route} style={styles.rowBetween}>
                <Text style={styles.itemName}>{r.route === 'GATEWAY' ? 'Cashfree' : r.route === 'WALLET' ? 'Wallet' : 'UPI / bank (manual)'}</Text>
                <Text style={styles.rowLabel}>{r.payments}</Text>
                <Money value={r.amount} size={t.sm} />
              </View>
            ))}
          </View>
          <Text style={styles.section}>Sales total (delivered orders)</Text>
          <View style={styles.card}>
            {([['Orders', String(f.sales.orders)], ['Items', f.sales.items], ['Delivery/visit fees', f.sales.deliveryFees], ['Discounts', f.sales.discounts], ['Paid from wallet', f.sales.walletUsed], ['Total', f.sales.total]] as const).map(([label, v], i) => (
              <View key={label} style={styles.rowBetween}>
                <Text style={styles.itemName}>{label}</Text>
                {i === 0 ? <Text style={styles.rowLabel}>{v}</Text> : <Money value={v} size={t.sm} />}
              </View>
            ))}
          </View>
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card },
  chipOn: { backgroundColor: colors.em700, borderColor: colors.em700 },
  chipText: { fontSize: t.sm, color: colors.ink2 },
  chipTextOn: { color: '#fff', fontWeight: '700' },
  total: { fontSize: t.base, fontWeight: '700', color: colors.ink },
  section: { fontSize: t.base, fontWeight: '700', color: colors.ink },
  card: { backgroundColor: colors.card, borderRadius: radius.md, padding: space[3], gap: space[3] },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[2] },
  rowLabel: { fontSize: t.sm, color: colors.ink2 },
  empty: { fontSize: t.base, color: colors.ink3, textAlign: 'center', paddingVertical: space[2] },
  itemName: { flex: 1, fontSize: t.sm, color: colors.ink2 },
  bar: { height: 6, borderRadius: 3, backgroundColor: colors.em600 },
});
