import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { WORK_GROUPS, type WorkType } from '@fb/shared-types';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { ErrorState } from '../../components/EmptyState';
import { Icon } from '../../components/Icon';
import { JoinButton } from '../../components/JoinButton';
import { workDict } from '../../i18n/work';
import { useLang } from '../../store/lang';
import { colors, font, layout, radius, space, type as t } from '../../theme/tokens';

/** v2 P14e (C195) — kinds of work, by group (same as the website /sevayen). */
export default function WorkScreen({ navigation }: NativeStackScreenProps<CustomerStackParamList, 'Work'>): React.JSX.Element {
  const lang = useLang().lang === 'en' ? 'en' : 'hi';
  const w = workDict[lang];
  const [types, setTypes] = useState<WorkType[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => {
    try {
      setTypes(await api.get<WorkType[]>('/work/types'));
      setErr(null);
    } catch (e) {
      setErr(errText(e));
    }
  }, []);
  useEffect(() => void load(), [load]);
  if (err && !types) return <ErrorState message={err} onRetry={() => void load()} />;
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.pad} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }} colors={[colors.g700]} />}>
      <JoinButton role="WORKER" category={{ slug: 'sevayen', name: w.title }} />
      <Text style={styles.h1}>{w.title}</Text>
      <Text style={styles.help}>{w.lead}</Text>
      {WORK_GROUPS.map((g) => {
        const list = (types ?? []).filter((x) => x.group === g);
        return list.length ? (
          <View key={g} style={{ gap: space[2] }}>
            <Text style={styles.h2}>{w.group[g]}</Text>
            {list.map((x) => {
              const hint = lang === 'hi' ? x.hintHi : x.hintEn;
              return (
                <Pressable key={x.id} accessibilityRole="button" onPress={() => navigation.navigate('WorkPeople', { slug: x.slug })} style={styles.row}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name}>{lang === 'hi' ? x.nameHi : x.nameEn}</Text>
                    {hint ? <Text style={styles.small}>{hint}</Text> : null}
                  </View>
                  <Text style={x.people ? styles.ok : styles.small}>{w.people(x.people)}</Text>
                  <Icon name="chevron-right" size={16} color={colors.ink3} />
                </Pressable>
              );
            })}
          </View>
        ) : null;
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  pad: { padding: space[4], paddingBottom: layout.bagBarH + space[8], gap: space[3] },
  h1: { fontFamily: font.bodySemi, fontSize: t.xl, color: colors.ink },
  h2: { fontFamily: font.bodySemi, fontSize: t.lg, color: colors.ink },
  help: { fontSize: t.body, color: colors.ink2 },
  name: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ink },
  small: { fontSize: t.sm, color: colors.ink3 },
  ok: { fontFamily: font.bodySemi, fontSize: t.sm, color: colors.ok },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: space[2], borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, paddingHorizontal: space[3], paddingVertical: space[2], backgroundColor: colors.card },
});
