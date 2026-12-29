import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import type { CardExtras, DoctorDept } from '@fb/shared-types';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { CardPhoto, RatingLine } from '../../components/ServiceFeedback';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { EmptyState, ErrorState } from '../../components/EmptyState';
import { JoinButton } from '../../components/JoinButton';
import { colors, radius, space, type as t } from '../../theme/tokens';
import { useLang } from '../../store/lang';
import { consultDict } from '../../i18n/consult';

type Props = NativeStackScreenProps<CustomerStackParamList, 'Doctors'>;
export type PublicDoctor = { id: number; name: string; qualification: string; speciality: string; depts?: { id: number; nameHi: string; nameEn: string }[]; regNo: string; council: string; experienceYears: number | null; languages: string | null; about: string | null; fee: string } & Partial<CardExtras>;

/** v2 P9d-2 (C158) — verified, listed doctors (doctor + doctor_app on). No phone numbers. P14f — by department; `dept` = one of them. */
export default function DoctorsScreen({ navigation, route }: Props): React.JSX.Element {
  const { lang } = useLang();
  const d = consultDict[lang === 'en' ? 'en' : 'hi'];
  const slug = route.params?.dept;
  const [depts, setDepts] = useState<DoctorDept[]>([]);
  const [rows, setRows] = useState<PublicDoctor[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([api.get<PublicDoctor[]>(`/doctors${slug ? `?dept=${slug}` : ''}`), api.get<DoctorDept[]>('/doctors/depts')]);
      setRows(a);
      setDepts(b);
      setErr(null);
    } catch (e) {
      setErr(errText(e));
    }
  }, [slug]);
  useEffect(() => {
    void load();
  }, [load]);
  const name = (x: { nameHi: string; nameEn: string }): string => (lang === 'en' ? x.nameEn : x.nameHi);
  const dept = slug ? depts.find((x) => x.slug === slug) : undefined;
  const few = !slug && rows !== null && rows.length > 0 && rows.length <= 6; // a handful: show them before twenty departments
  const top = dept ? (depts.find((x) => x.id === dept.parentId) ?? dept) : undefined;
  const tiles = (
    <View style={{ gap: space[2] }}>
              <Text style={styles.h2}>{d.depts}</Text>
              {depts.filter((x) => x.parentId === null).map((x) => {
                const hint = lang === 'en' ? x.hintEn : x.hintHi;
                return (
                  <Pressable key={x.id} accessibilityRole="button" onPress={() => navigation.push('Doctors', { dept: x.slug })} style={styles.dept}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.deptName}>{name(x)}</Text>
                      {hint ? <Text style={styles.small}>{hint}</Text> : null}
                    </View>
                    <Text style={x.doctors ? styles.cta : styles.small}>{d.inDept(x.doctors)}</Text>
                  </Pressable>
                );
              })}
    </View>
  );
  if (err && !rows) return <ErrorState message={err} onRetry={() => void load()} />;
  return (
    <FlatList
      style={styles.screen}
      contentContainerStyle={styles.pad}
      data={rows ?? []}
      keyExtractor={(r) => String(r.id)}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }} />}
      ListHeaderComponent={
        <View style={{ gap: space[2] }}>
          <JoinButton role="DOCTOR" />
          <Text style={styles.h1}>{dept ? name(dept) : d.title}</Text>
          {slug ? null : <Text style={styles.lead}>{d.lead}</Text>}
          {slug ? null : <Text style={styles.warn}>{d.emergency}</Text>}
          {top ? (
            <View style={styles.chips}>
              {[top, ...depts.filter((x) => x.parentId === top.id)].map((x) => (
                <Pressable key={x.id} accessibilityRole="tab" accessibilityState={{ selected: x.slug === slug }} onPress={() => navigation.setParams({ dept: x.slug })} style={[styles.chip, x.slug === slug && styles.chipOn]}>
                  <Text style={[styles.chipText, x.slug === slug && styles.chipTextOn]}>
                    {x.id === top.id ? d.whole : name(x)}
                    {x.doctors && x.id !== top.id ? ` · ${x.doctors}` : ''}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : (
            <>
              {few ? null : tiles}
              {rows?.length ? <Text style={styles.h2}>{d.allDocs}</Text> : null}
            </>
          )}
        </View>
      }
      ListFooterComponent={few ? tiles : undefined}
      ListEmptyComponent={rows ? <EmptyState icon="stethoscope" title={slug ? d.noneInDept : d.empty} /> : undefined}
      renderItem={({ item }) => (
        <Pressable accessibilityRole="button" onPress={() => navigation.navigate('DoctorBook', { id: item.id })} style={styles.card}>
          <View style={{ flexDirection: 'row', gap: space[3] }}>
            <CardPhoto photo={item.photo} alt={item.name} />
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{item.name}</Text>
              <RatingLine rating={item.rating} lang={lang === 'en' ? 'en' : 'hi'} />
              <Text style={styles.meta}>
                {item.qualification} · {item.depts?.length ? item.depts.map(name).join(', ') : item.speciality}
                {item.experienceYears ? ` · ${d.years(item.experienceYears)}` : ''}
              </Text>
            </View>
          </View>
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
  h2: { fontSize: t.lg, fontWeight: '700', color: colors.ink },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space[3], borderRadius: radius.md, borderWidth: 1, borderColor: colors.line2, backgroundColor: colors.card },
  chipOn: { borderColor: colors.g700, backgroundColor: colors.g700 },
  chipText: { fontSize: t.body, color: colors.ink },
  chipTextOn: { color: colors.white, fontWeight: '700' },
  dept: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: space[2], borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, paddingHorizontal: space[3], paddingVertical: space[2], backgroundColor: colors.card },
  deptName: { fontSize: t.body, fontWeight: '700', color: colors.ink },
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
