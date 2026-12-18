import React, { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { SubscriptionView } from '@fb/shared-types';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { Button } from '../../components/Button';
import { Skeleton } from '../../components/Skeleton';
import { ErrorState } from '../../components/EmptyState';
import { useT } from '../../store/lang';
import { rupees as rs } from '../../utils/format';

const rupees = (v: string | number | null | undefined): string => `₹${rs(v)}`;
/** "1.000" + "kg" → "1 kg" */
const qty = (v: string | null, u: string | null): string => `${v === null ? '' : String(Number(v))} ${u ?? ''}`.trim();
import { space } from '../../theme/tokens';
import { planStyles as styles } from './Plans';

const ddmm = (ymd: string | null): string => (ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}` : '—');

export function SubLines({ sub }: { sub: SubscriptionView }): React.JSX.Element {
  const p = useT().plans;
  return (
    <View style={{ gap: space[1] }}>
      <View style={styles.row}>
        <Text style={styles.name}>{sub.planNameHi}</Text>
        <Text style={styles.tag}>{p.status[sub.status] ?? sub.status}</Text>
      </View>
      <Text style={styles.muted}>{sub.subNumber}</Text>
      <Text style={styles.body}>{p.gap(sub.everyDays)} · {sub.slot === 'MORNING' ? p.morning : p.evening} ({sub.slotLabel}) · {p.done(sub.deliveriesDone, sub.deliveriesTotal)}</Text>
      {sub.status === 'ACTIVE' ? <Text style={[styles.body, { fontWeight: '700' }]}>{p.next}: {ddmm(sub.nextDate)}</Text> : null}
      <Text style={styles.body}>{p.paid}: {rupees(sub.amountPaid)} · {p.used}: {rupees(sub.amountUsed)}</Text>
      {sub.refundStatus !== 'NONE' ? <Text style={[styles.body, { fontWeight: '700' }]}>{sub.refundStatus === 'DONE' ? p.refundDone : p.refundDue}: {rupees(sub.refundDue)}</Text> : null}
    </View>
  );
}

/** v2 P5d — "मेरे प्लान". */
export default function MyPlansScreen({ navigation }: NativeStackScreenProps<CustomerStackParamList, 'MyPlans'>): React.JSX.Element {
  const p = useT().plans;
  const [list, setList] = useState<SubscriptionView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try {
      setList(await api.get<SubscriptionView[]>('/users/me/plans'));
    } catch (e) {
      setError(errText(e));
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  if (error) return <ErrorState message={error} onRetry={() => void load()} />;
  if (!list) return <View style={styles.screen}><Skeleton height={160} /></View>;
  return (
    <ScrollView style={styles.screen} contentContainerStyle={{ paddingBottom: space[8], gap: space[3] }}>
      {list.length ? (
        list.map((s) => (
          <Pressable key={s.subNumber} style={styles.card} accessibilityRole="button" onPress={() => navigation.navigate('PlanDetail', { subNumber: s.subNumber })}>
            <SubLines sub={s} />
          </Pressable>
        ))
      ) : (
        <View style={{ gap: space[3] }}>
          <Text style={styles.body}>{p.mineEmpty}</Text>
          <Button label={p.seePlans} onPress={() => navigation.navigate('Plans')} />
        </View>
      )}
    </ScrollView>
  );
}
