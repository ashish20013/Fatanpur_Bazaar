import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { EmptyState, ErrorState } from '../../components/EmptyState';
import { JoinCard } from '../../components/JoinCard';
import { colors, radius, space, type as t } from '../../theme/tokens';
import { useLang } from '../../store/lang';
import { consultDict } from '../../i18n/consult';

type Props = NativeStackScreenProps<CustomerStackParamList, 'Doctors'>;
export type PublicDoctor = { id: number; name: string; qualification: string; speciality: string; regNo: string; council: string; experienceYears: number | null; languages: string | null; about: string | null; fee: string };

/** v2 P9d-2 (C158) — verified, listed doctors (doctor + doctor_app on). No phone numbers. */
export default function DoctorsScreen({ navigation }: Props): React.JSX.Element {
  const { lang } = useLang();
  const d = consultDict[lang === 'en' ? 'en' : 'hi'];
  const [rows, setRows] = useState<PublicDoctor[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => {
    try {
      setRows(await api.get<PublicDoctor[]>('/doctors'));
      setErr(null);
    } catch (e) {
      setErr(errText(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  if (err && !rows) return <ErrorState message={err} onRetry={() => void load()} />;
  return (
    <FlatList
      ListFooterComponent={<JoinCard slug="doctors" />}
      style={styles.screen}
      contentContainerStyle={styles.pad}
      data={rows ?? []}
      keyExtractor={(r) => String(r.id)}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }} />}
      ListHeaderComponent={
        <View style={{ gap: space[2] }}>
          <Text style={styles.h1}>{d.title}</Text>
          <Text style={styles.lead}>{d.lead}</Text>
          <Text style={styles.warn}>{d.emergency}</Text>
        </View>
      }
      ListEmptyComponent={rows ? <EmptyState icon="🩺" title={d.empty} /> : undefined}
      renderItem={({ item }) => (
        <Pressable accessibilityRole="button" onPress={() => navigation.navigate('DoctorBook', { id: item.id })} style={styles.card}>
          <Text style={styles.name}>{item.name}</Text>
          <Text style={styles.meta}>
            {item.qualification} · {item.speciality}
            {item.experienceYears ? ` · ${d.years(item.experienceYears)}` : ''}
          </Text>
          <Text style={styles.small}>{d.reg(item.council, item.regNo)}</Text>
          <View style={styles.row}>
            <Text style={styles.fee}>{d.fee(item.fee)}</Text>
            <Text style={styles.cta}>{d.see} ›</Text>
          </View>
        </Pressable>
      )}
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  pad: { padding: space[4], gap: space[3], paddingBottom: space[8] },
  h1: { fontSize: t.xl, fontWeight: '700', color: colors.ink },
  lead: { fontSize: t.body, color: colors.ink2 },
  warn: { fontSize: t.sm, color: colors.ink2, backgroundColor: colors.au50, padding: space[3], borderRadius: radius.md },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: space[4], gap: space[1], borderWidth: 1, borderColor: colors.line },
  name: { fontSize: t.body, fontWeight: '700', color: colors.ink },
  meta: { fontSize: t.sm, color: colors.ink2 },
  small: { fontSize: t.sm, color: colors.ink3 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: space[1] },
  fee: { fontSize: t.body, fontWeight: '700', color: colors.ink, fontVariant: ['tabular-nums'] },
  cta: { fontSize: t.body, fontWeight: '700', color: colors.em700 },
});
