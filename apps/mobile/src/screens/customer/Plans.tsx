import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { PlanSlot, PlanView, SubscriptionView } from '@fb/shared-types';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { openPlanPayment } from '../../services/gateway';
import { Button } from '../../components/Button';
import { PlanItems, asBody, perDelivery, type PlanLine } from '../../components/PlanItems';
import { planEditDict } from '../../i18n/planEdit';
import { Skeleton } from '../../components/Skeleton';
import { ErrorState } from '../../components/EmptyState';
import { useAuth } from '../../store/auth';
import { useSettings } from '../../store/settings';
import { useT, useLang } from '../../store/lang';
import { rupees as rs } from '../../utils/format';

const rupees = (v: string | number | null | undefined): string => `₹${rs(v)}`;
/** "1.000" + "kg" → "1 kg" */
const qty = (v: string | null, u: string | null): string => `${v === null ? '' : String(Number(v))} ${u ?? ''}`.trim();
import { colors, radius, space, type as t } from '../../theme/tokens';
import { usePull } from '../../hooks/usePull';

type Address = { id: number; line1: string; villageName: string | null; villageNameHi: string | null; isDefault?: boolean };

/** One plan: items, how often, morning/evening, one button (whole plan paid first, Cashfree in the browser). */
function PlanCard({ plan, loggedIn, addressId, onBought, onLogin }: { plan: PlanView; loggedIn: boolean; addressId: number | null; onBought: (subNo: string) => void; onLogin: () => void }): React.JSX.Element {
  const hi = useT();
  const p = hi.plans;
  const en = useLang().lang === 'en';
  const { planSlots } = useSettings();
  const [gap, setGap] = useState(plan.options[0]?.everyDays ?? 1);
  const [slot, setSlot] = useState<PlanSlot>('MORNING');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const opt = plan.options.find((o) => o.everyDays === gap) ?? plan.options[0];
  const d = planEditDict[en ? 'en' : 'hi'];
  // C180 — null = the plan as it is; otherwise the customer's own list
  const [own, setOwn] = useState<PlanLine[] | null>(null);
  const per = own ? perDelivery(own) : Number(plan.perDelivery);
  const unavailable = own ? !own.length : plan.items.some((i) => !i.available);

  const buy = async (): Promise<void> => {
    if (!loggedIn) return onLogin();
    if (!addressId) return setErr(p.addressFirst);
    if (!opt) return;
    setBusy(true);
    setErr(null);
    try {
      const sub = await api.post<SubscriptionView>(`/plans/${plan.id}/subscribe`, { addressId, slot, everyDays: opt.everyDays, items: own ? asBody(own) : undefined });
      // only open the checkout when online payment is on; otherwise the plan waits with a "pay" button
      const m = await api.get<{ gateway: boolean }>('/payments/methods').catch(() => ({ gateway: false }));
      if (m.gateway) await openPlanPayment(sub.subNumber).catch(() => undefined);
      onBought(sub.subNumber);
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text style={styles.name}>{en ? (plan.nameEn ?? plan.nameHi) : plan.nameHi}</Text>
        <Text style={styles.tag}>{plan.period === 'WEEKLY' ? p.weekly : p.monthly} · {p.days(plan.days)}</Text>
      </View>
      {(en ? (plan.descriptionEn ?? plan.descriptionHi) : plan.descriptionHi) ? <Text style={styles.muted}>{en ? (plan.descriptionEn ?? plan.descriptionHi) : plan.descriptionHi}</Text> : null}
      <Text style={styles.label}>{p.items}</Text>
      {own ? <PlanItems items={own} onChange={setOwn} /> : plan.items.map((i) => (
        <Text key={i.productId} style={styles.body}>
          {en ? i.name : (i.nameHi ?? i.name)} · {qty(i.unitValue, i.unit)} × {i.quantity}{i.available ? '' : `  (${p.outOfStock})`}
        </Text>
      ))}
      <Text style={styles.muted}>{p.perDelivery}: {rupees(per)} · {p.freeDelivery}</Text>
      <Button label={own ? d.close : d.change} variant="secondary" onPress={() => setOwn(own ? null : plan.items.filter((i) => i.available))} />

      <Text style={styles.label}>{p.how}</Text>
      <View style={styles.chips}>
        {plan.options.map((o) => (
          <Pressable key={o.everyDays} onPress={() => setGap(o.everyDays)} accessibilityRole="radio" aria-checked={o.everyDays === gap} style={[styles.chip, o.everyDays === gap && styles.chipOn]}>
            <Text style={styles.chipText}>{p.gap(o.everyDays)}</Text>
            <Text style={styles.chipSub}>{p.deliveries(o.deliveries)} · {rupees(own ? per * o.deliveries : o.total)}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.label}>{p.when}</Text>
      <View style={styles.chips}>
        {(['MORNING', 'EVENING'] as const).map((s) => (
          <Pressable key={s} onPress={() => setSlot(s)} accessibilityRole="radio" aria-checked={s === slot} style={[styles.chip, s === slot && styles.chipOn]}>
            <Text style={styles.chipText}>{s === 'MORNING' ? `${p.morning} · ${planSlots.morning}` : `${p.evening} · ${planSlots.evening}`}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.muted}>{p.priceLocked}</Text>
      {err ? <Text style={styles.err} accessibilityRole="alert">{err}</Text> : null}
      <Button label={loggedIn ? p.buy(rupees(own ? per * (opt?.deliveries ?? 0) : (opt?.total ?? '0'))) : p.loginFirst} onPress={() => void buy()} loading={busy} disabled={unavailable || !opt} />
    </View>
  );
}

/** v2 P5d — the plans the admin made (MASTER §9). */
export default function PlansScreen({ navigation }: NativeStackScreenProps<CustomerStackParamList, 'Plans'>): React.JSX.Element {
  const hi = useT();
  const { status } = useAuth();
  const loggedIn = status === 'authenticated';
  const [plans, setPlans] = useState<PlanView[] | null>(null);
  const [addressId, setAddressId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try {
      setPlans(await api.get<PlanView[]>('/plans'));
      if (loggedIn) {
        const rows = await api.get<Address[]>('/users/me/addresses').catch(() => [] as Address[]);
        setAddressId((rows.find((r) => r.isDefault) ?? rows[0])?.id ?? null);
      }
    } catch (e) {
      setError(errText(e));
    }
  }, [loggedIn]);
  const pull = usePull(load);
  useEffect(() => {
    void load();
  }, [load]);
  if (error && !plans) return <ErrorState message={error} onRetry={() => void load()} />;
  if (!plans) return <View style={styles.screen}><Skeleton height={260} /></View>;
  return (
    <ScrollView refreshControl={pull} style={styles.screen} contentContainerStyle={{ paddingBottom: space[8], gap: space[4] }}>
      <Text style={styles.h}>{hi.plans.title}</Text>
      <Text style={styles.muted}>{hi.plans.intro}</Text>
      {plans.length ? plans.map((p) => <PlanCard key={p.id} plan={p} loggedIn={loggedIn} addressId={addressId} onLogin={() => navigation.navigate('Phone')} onBought={(subNo) => navigation.navigate('PlanDetail', { subNumber: subNo })} />) : <Text style={styles.body}>{hi.plans.none}</Text>}
    </ScrollView>
  );
}

export const planStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper, padding: space[4] },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, padding: space[4], gap: space[2] },
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: space[2] },
  h: { fontSize: t.lg, fontWeight: '700', color: colors.ink },
  name: { fontSize: t.md, fontWeight: '700', color: colors.ink, flexShrink: 1 },
  tag: { fontSize: t.sm, fontWeight: '600', color: colors.g800 },
  label: { marginTop: space[2], fontSize: t.sm, fontWeight: '700', color: colors.ink3 },
  body: { fontSize: t.base, color: colors.ink },
  muted: { fontSize: t.sm, color: colors.ink2 },
  err: { fontSize: t.base, fontWeight: '600', color: colors.danger },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: { minHeight: 48, justifyContent: 'center', paddingHorizontal: space[3], paddingVertical: space[1], borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card },
  chipOn: { borderColor: colors.g700, backgroundColor: colors.g50 },
  chipText: { fontSize: t.base, fontWeight: '600', color: colors.ink },
  chipSub: { fontSize: t.sm, color: colors.ink2 },
});
const styles = planStyles;
