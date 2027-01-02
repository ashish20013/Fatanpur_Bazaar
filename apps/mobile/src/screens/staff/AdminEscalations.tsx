import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Card, Empty } from '../../components/admin/AdminKit';
import { type as t, colors, font, radius, space } from '../../theme/tokens';

type Kind = 'ORDER_RIDER' | 'SELLER_PACK' | 'WORKER_ACCEPT' | 'RIDE' | 'BULK_CONTACT' | 'WORK_REPLY' | 'MED_STORE' | 'MED_RIDER' | 'CARE_ACCEPT' | 'CARE_GO' | 'CARE_REPORT' | 'CHAT_REPLY';
type Stats = {
  series: { date: string; counts: Record<Kind, number> }[];
  kinds: { kind: Kind; count: number; open: number; avgWaitSec: number | null; avgResolveSec: number | null }[];
};
type Row = { id: number; kind: Kind; refLabel: string; cause: string; openedAt: string; waitSec: number; resolvedAt: string | null; resolution: string | null; resolveSec: number | null };

// same fixed categorical order + colours as the website chart (validated palette slots 1–5)
const KINDS: { kind: Kind; label: string; color: string }[] = [
  { kind: 'ORDER_RIDER', label: 'Order waiting for a rider', color: '#257de0' },
  { kind: 'SELLER_PACK', label: 'Shop not packing', color: '#f47230' },
  { kind: 'WORKER_ACCEPT', label: 'Worker not accepting', color: '#00b894' },
  { kind: 'RIDE', label: 'Ride not accepted', color: '#f2a600' },
  { kind: 'BULK_CONTACT', label: 'Big order not contacted', color: '#ee7fac' },
  { kind: 'WORK_REPLY', label: 'Worker did not answer', color: '#8a5a2b' },
  { kind: 'MED_STORE', label: 'Medical store did not answer', color: '#0f7c8a' },
  { kind: 'MED_RIDER', label: 'No rider for a medicine', color: '#a8456b' },
  { kind: 'CARE_ACCEPT', label: 'Test centre / hospital did not answer', color: '#7b6fd0' },
  { kind: 'CARE_GO', label: 'Vehicle or sample taker did not leave', color: '#a3a200' },
  { kind: 'CARE_REPORT', label: 'Test report late', color: '#5c6b73' },
  { kind: 'CHAT_REPLY', label: 'Chat not answered', color: '#0b7285' },
];
const mins = (s: number | null): string => (s === null ? '—' : s < 90 ? `${s}s` : s < 5400 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`);
const name = (k: string): string => KINDS.find((x) => x.kind === k)?.label ?? k;

/** v2 P9c (C155) — escalation record + chart on the phone (same API as /admin/escalations). */
export default function AdminEscalationsScreen(): React.JSX.Element {
  const [days, setDays] = useState(14);
  const [stats, setStats] = useState<Stats | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [open, setOpen] = useState(false);
  const { err, setErr } = useAdminAction();
  const load = useCallback(async () => {
    try {
      const [s, r] = await Promise.all([api.get<Stats>(`/admin/escalations/stats?days=${days}`), api.get<Row[]>(`/admin/escalations?perPage=50${open ? '&open=1' : ''}`)]);
      setStats(s);
      setRows(r);
    } catch (e) {
      setErr(errText(e));
    }
  }, [days, open, setErr]);
  useEffect(() => {
    void load();
  }, [load]);
  const totals = stats?.series.map((d) => KINDS.reduce((a, k) => a + (d.counts[k.kind] ?? 0), 0)) ?? [];
  const max = Math.max(1, ...totals);
  return (
    <AdminScreen title="Escalations" err={err} ok={null} loading={stats === null} onRefresh={load}>
      <View style={styles.chips}>
        {[7, 14, 30].map((d) => (
          <Pressable key={d} accessibilityRole="tab" accessibilityState={{ selected: d === days }} onPress={() => setDays(d)} style={[styles.chip, d === days && styles.chipOn]}>
            <Text style={[styles.chipText, d === days && styles.chipTextOn]}>{d} days</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.legend}>
        {KINDS.map((k) => (
          <View key={k.kind} style={styles.legendItem}>
            <View style={[styles.swatch, { backgroundColor: k.color }]} />
            <Text style={styles.meta}>{k.label}</Text>
          </View>
        ))}
      </View>
      <View style={styles.chart} accessibilityLabel={`Escalations per day, last ${days} days`}>
        {(stats?.series ?? []).map((d, i) => (
          <View key={d.date} style={styles.col} accessibilityLabel={`${d.date}: ${totals[i]}`}>
            <View style={{ height: 140 * (totals[i]! / max), width: '70%', gap: 2, flexDirection: 'column-reverse' }}>
              {KINDS.filter((k) => (d.counts[k.kind] ?? 0) > 0).map((k) => (
                <View key={k.kind} style={{ flex: d.counts[k.kind], backgroundColor: k.color, borderRadius: 2 }} />
              ))}
            </View>
          </View>
        ))}
      </View>
      {(stats?.kinds ?? []).map((k) => (
        <Card key={k.kind}>
          <Text style={styles.name}>{name(k.kind)}</Text>
          <Text style={styles.meta}>
            Escalated {k.count} · open {k.open} · waited {mins(k.avgWaitSec)} · solved in {mins(k.avgResolveSec)}
          </Text>
        </Card>
      ))}
      <Pressable accessibilityRole="button" onPress={() => setOpen(!open)} style={styles.toggle}>
        <Text style={styles.link}>{open ? 'Show all' : 'Only open'}</Text>
      </Pressable>
      {rows.length === 0 ? <Empty text={open ? 'Nothing is waiting — good.' : 'No escalations yet.'} /> : null}
      {rows.map((r) => (
        <Card key={r.id}>
          <Text style={styles.name}>
            {name(r.kind)} · {r.refLabel}
          </Text>
          <Text style={styles.meta}>
            {r.cause.replace(/_/g, ' ').toLowerCase()} · waited {mins(r.waitSec)}
            {r.resolvedAt ? ` · ${String(r.resolution).toLowerCase()} after ${mins(r.resolveSec)}` : ''}
          </Text>
          {!r.resolvedAt ? <Text style={styles.bad}>Still waiting</Text> : null}
        </Card>
      ))}
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', gap: space[2] },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space[3], borderRadius: radius.md, borderWidth: 1, borderColor: colors.line },
  chipOn: { backgroundColor: colors.g700, borderColor: colors.g700 },
  chipText: { fontSize: t.md, fontFamily: font.bodySemi, color: colors.ink2 },
  chipTextOn: { color: colors.card },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  swatch: { width: 12, height: 12, borderRadius: 2 },
  chart: { flexDirection: 'row', alignItems: 'flex-end', height: 150, borderBottomWidth: 1, borderBottomColor: colors.line, backgroundColor: colors.card, paddingTop: space[2] },
  col: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
  name: { fontSize: t.md, fontFamily: font.bodySemi, color: colors.ink },
  meta: { fontSize: t.sm, fontFamily: font.body, color: colors.ink3 },
  bad: { fontSize: t.sm, color: colors.danger },
  toggle: { minHeight: 44, justifyContent: 'center' },
  link: { fontSize: t.md, fontFamily: font.bodySemi, color: colors.g700 },
});
