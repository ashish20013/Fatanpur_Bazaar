import { sayWhen } from '@fb/shared-types';
import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { Button } from '../../components/Button';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { EmptyState, ErrorState } from '../../components/EmptyState';
import { colors, radius, space, type as t } from '../../theme/tokens';
import { useLang } from '../../store/lang';
import { consultDict } from '../../i18n/consult';
import type { ConsultView } from './Consultation';

type Props = NativeStackScreenProps<CustomerStackParamList, 'MyConsultations'>;

/** v2 P9d-2 — "मेरे परामर्श". */
export default function MyConsultationsScreen({ navigation }: Props): React.JSX.Element {
  const { lang } = useLang();
  const d = consultDict[lang === 'en' ? 'en' : 'hi'];
  const [rows, setRows] = useState<ConsultView[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => {
    try {
      setRows(await api.get<ConsultView[]>('/consultations/mine'));
      setErr(null);
    } catch (e) {
      setErr(errText(e));
    }
  }, []);
  useEffect(() => {
    const off = navigation.addListener('focus', () => void load());
    return off;
  }, [navigation, load]);
  if (err && !rows) return <ErrorState message={err} onRetry={() => void load()} />;
  return (
    <FlatList
      style={styles.screen}
      contentContainerStyle={styles.pad}
      data={rows ?? []}
      keyExtractor={(r) => r.number}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }} />}
      ListHeaderComponent={
        <View style={{ gap: space[2] }}>
          <Text style={styles.h1}>{d.mine}</Text>
          <Button variant="secondary" label={d.title} onPress={() => navigation.navigate('Doctors')} />
        </View>
      }
      ListEmptyComponent={rows ? <EmptyState icon="stethoscope" title={d.mineEmpty} /> : undefined}
      renderItem={({ item }) => (
        <Pressable accessibilityRole="button" onPress={() => navigation.navigate('Consultation', { number: item.number })} style={styles.card}>
          <Text style={styles.name}>{item.doctor.name}</Text>
          <Text style={styles.meta}>
            {sayWhen(item.date, item.start, lang === 'en' ? 'en' : 'hi')} · {d.status[item.status] ?? item.status}
          </Text>
        </Pressable>
      )}
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  pad: { padding: space[4], gap: space[3], paddingBottom: space[8] },
  h1: { fontSize: t.xl, fontWeight: '700', color: colors.ink },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: space[4], gap: space[1], borderWidth: 1, borderColor: colors.line },
  name: { fontSize: t.body, fontWeight: '700', color: colors.ink },
  meta: { fontSize: t.sm, color: colors.ink2, fontVariant: ['tabular-nums'] },
});
