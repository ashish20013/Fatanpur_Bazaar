import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Pressable, ScrollView, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { SubscriptionView } from '@fb/shared-types';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { openPlanPayment } from '../../services/gateway';
import { Button } from '../../components/Button';
import { Input } from '../../components/Input';
import { PlanChange } from '../../components/PlanChange';
import { Skeleton } from '../../components/Skeleton';
import { ErrorState } from '../../components/EmptyState';
import { useT } from '../../store/lang';
import { rupees as rs } from '../../utils/format';

const rupees = (v: string | number | null | undefined): string => `₹${rs(v)}`;
/** "1.000" + "kg" → "1 kg" */
const qty = (v: string | null, u: string | null): string => `${v === null ? '' : String(Number(v))} ${u ?? ''}`.trim();
import { space } from '../../theme/tokens';
import { planStyles as styles } from './Plans';
import { SubLines } from './MyPlans';
import { usePull } from '../../hooks/usePull';

/** v2 P5d — one plan: what comes, money, deliveries so far; pay / check / stop (reason asked). */
export default function PlanDetailScreen({ route, navigation }: NativeStackScreenProps<CustomerStackParamList, 'PlanDetail'>): React.JSX.Element {
  const p = useT().plans;
  const { subNumber } = route.params;
  const base = `/users/me/plans/${subNumber}`;
  const [sub, setSub] = useState<SubscriptionView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [reason, setReason] = useState('');
  const load = useCallback(async () => {
    setError(null);
    try {
      const s = await api.get<SubscriptionView>(base);
      // back from the browser: ask our server (which asks the gateway) — never trust the app
      setSub(s.status === 'PENDING_PAYMENT' || s.pendingChange ? await api.post<SubscriptionView>(`${base}/check`, {}).catch(() => s) : s);
    } catch (e) {
      setError(errText(e));
    }
  }, [base]);
  const pull = usePull(load);
  useEffect(() => {
    void load();
    const sub2 = AppState.addEventListener('change', (st) => {
      if (st === 'active') void load();
    });
    return () => sub2.remove();
  }, [load]);
  if (error && !sub) return <ErrorState message={error} onRetry={() => void load()} />;
  if (!sub) return <View style={styles.screen}><Skeleton height={220} /></View>;

  const pay = async (): Promise<void> => {
    setBusy(true);
    setMsg(null);
    try {
      const m = await api.get<{ gateway: boolean }>('/payments/methods');
      if (!m.gateway) throw new Error('off');
      await openPlanPayment(subNumber);
    } catch {
      setMsg(p.payOff);
    } finally {
      setBusy(false);
    }
  };
  const stop = async (): Promise<void> => {
    if (reason.trim().length < 2) return;
    setBusy(true);
    try {
      setSub(await api.post<SubscriptionView>(`${base}/cancel`, { reason: reason.trim() }));
      setMsg(p.cancelled);
      setStopping(false);
    } catch (e) {
      setMsg(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const open = sub.status === 'ACTIVE' || sub.status === 'PENDING_PAYMENT';
  return (
    <ScrollView refreshControl={pull} style={styles.screen} contentContainerStyle={{ paddingBottom: space[8], gap: space[3] }}>
      <View style={styles.card}>
        <SubLines sub={sub} />
      </View>
      {msg ? <Text style={styles.err} accessibilityRole="alert">{msg}</Text> : null}
      {sub.status === 'PENDING_PAYMENT' ? (
        <View style={{ gap: space[2] }}>
          <Button label={p.pay} onPress={() => void pay()} loading={busy} />
          <Button label={p.check} variant="secondary" onPress={() => void load()} />
        </View>
      ) : null}
      {sub.status === 'ACTIVE' ? <PlanChange sub={sub} onSaved={setSub} onCheck={() => void load()} /> : null}
      <View style={styles.card}>
        <Text style={styles.label}>{p.items}</Text>
        {sub.items.map((i, n) => (
          <Text key={n} style={styles.body}>{i.nameHi ?? i.name} · {qty(i.unitValue, i.unit)} × {i.quantity} · {rupees(i.unitPrice)}</Text>
        ))}
        <Text style={styles.muted}>{p.priceLocked}</Text>
      </View>
      {sub.deliveries?.length ? (
        <View style={styles.card}>
          <Text style={styles.label}>{p.history}</Text>
          {sub.deliveries.map((d) => (
            <Pressable key={d.orderNumber} accessibilityRole="link" onPress={() => navigation.navigate('OrderTracking', { orderNumber: d.orderNumber })}>
              <Text style={styles.body}>{d.orderNumber} · {rupees(d.total)}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {open ? (
        stopping ? (
          <View style={[styles.card, { gap: space[2] }]}>
            <Input label={p.cancelReason} value={reason} onChangeText={setReason} maxLength={255} />
            <Button label={p.cancelConfirm} variant="danger" onPress={() => void stop()} loading={busy} disabled={reason.trim().length < 2} />
          </View>
        ) : (
          <Button label={p.cancel} variant="secondary" onPress={() => setStopping(true)} />
        )
      ) : null}
    </ScrollView>
  );
}
