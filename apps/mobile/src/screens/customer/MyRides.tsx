import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { sayStamp, type RideView } from '@fb/shared-types';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api } from '../../services/api';
import { DealList } from '../../components/deals';
import { Button } from '../../components/Button';
import { useLang } from '../../store/lang';
import { ridesDict } from '../../i18n/rides';
import { colors, font, layout, radius, space, type as t } from '../../theme/tokens';

type Props = NativeStackScreenProps<CustomerStackParamList, 'MyRides'>;

/** v2 P10b — the customer's rides (same as the website /mera/rides). */
export default function MyRidesScreen({ navigation }: Props): React.JSX.Element {
  const { lang } = useLang();
  const r = ridesDict[lang === 'en' ? 'en' : 'hi'];
  const [list, setList] = useState<RideView[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => setList(await api.get<RideView[]>('/rides/mine').catch(() => [])), []);
  useEffect(() => void load(), [load]);
  return (
    <ScrollView style={styles.screen} contentContainerStyle={{ padding: space[4], paddingBottom: layout.bagBarH + space[8], gap: space[2] }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }} colors={[colors.g700]} />}>
      <Text style={styles.h1}>{r.mine}</Text>
      <DealList lang={lang === 'en' ? 'en' : 'hi'} side="CUSTOMER" onOpen={(number) => navigation.navigate('Deal', { number })} />
      {list && list.length === 0 ? (
        <>
          <Text style={styles.body}>{r.noneMine}</Text>
          <Button label={r.title} onPress={() => navigation.navigate('RideBook')} />
        </>
      ) : null}
      {(list ?? []).map((v) => (
        <Pressable key={v.rideNumber} accessibilityRole="button" onPress={() => navigation.navigate('RideDetail', { number: v.rideNumber })} style={styles.card}>
          <Text style={styles.strong}>
            {r.kind[v.kind]} · ₹{v.fare} · {r.status[v.status]}
          </Text>
          <Text style={styles.help} numberOfLines={1}>
            {v.pickup.label} → {v.drop.label}
          </Text>
          {v.startsAt ? <Text style={styles.body}>{sayStamp(v.startsAt, lang === 'en' ? 'en' : 'hi')}</Text> : null}
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  h1: { fontFamily: font.bodySemi, fontSize: t.xl, color: colors.ink },
  body: { fontSize: t.body, color: colors.ink },
  strong: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ink },
  help: { fontSize: t.sm, color: colors.ink3 },
  card: { minHeight: 48, gap: space[1], borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, padding: space[3], backgroundColor: colors.card },
});
