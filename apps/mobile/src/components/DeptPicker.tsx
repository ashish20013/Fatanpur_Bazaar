import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { DoctorDept } from '@fb/shared-types';
import { api } from '../services/api';
import { type as t, colors, font, radius, space } from '../theme/tokens';

/** v2 P14f (C199) — broad department → its small ones; the first picked is the main one, `max` at most (same as the website). */
export function DeptPicker({ lang, label, first, value, onChange, depts: given, path = '/doctors/depts', max = 5 }: { path?: '/doctors/depts' | '/care/depts'; max?: number; lang: 'hi' | 'en'; label: string; first: string; value: number[]; onChange: (ids: number[]) => void; depts?: DoctorDept[] }): React.JSX.Element {
  const [depts, setDepts] = useState<DoctorDept[]>(given ?? []);
  const [top, setTop] = useState<number | null>(null);
  useEffect(() => {
    if (!given) void api.get<DoctorDept[]>(path).then(setDepts, () => undefined);
  }, [given, path]);
  const name = (d: DoctorDept): string => (lang === 'hi' ? d.nameHi : d.nameEn);
  const chip = (d: DoctorDept, on: boolean, press: () => void, role: 'radio' | 'checkbox'): React.JSX.Element => (
    <Pressable key={d.id} accessibilityRole={role} accessibilityState={role === 'radio' ? { selected: on } : { checked: on }} onPress={press} style={[styles.chip, on && (role === 'radio' ? styles.open : styles.on)]}>
      <Text style={[styles.text, on && role === 'checkbox' && styles.onText]}>{name(d)}</Text>
    </Pressable>
  );
  const toggle = (id: number): void => {
    if (value.includes(id)) onChange(value.filter((x) => x !== id));
    else if (value.length < max) onChange([...value, id]);
  };
  const inside = depts.filter((d) => d.id === top || d.parentId === top);
  const elsewhere = depts.filter((d) => value.includes(d.id) && !(top !== null && inside.includes(d)));
  return (
    <View style={{ gap: space[2] }}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.help}>{first}</Text>
      <View style={styles.row}>{depts.filter((d) => d.parentId === null).map((d) => chip(d, d.id === top, () => setTop(d.id === top ? null : d.id), 'radio'))}</View>
      {(top !== null && inside.length) || elsewhere.length ? (
        <View style={[styles.row, styles.box]}>
          {elsewhere.map((d) => chip(d, true, () => toggle(d.id), 'checkbox'))}
          {top !== null ? inside.map((d) => chip(d, value.includes(d.id), () => toggle(d.id), 'checkbox')) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ink },
  help: { fontSize: t.sm, color: colors.ink3 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  box: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: space[2] },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space[3], borderRadius: radius.md, borderWidth: 1, borderColor: colors.line2, backgroundColor: colors.card },
  open: { borderColor: colors.g700, backgroundColor: colors.g50 },
  on: { borderColor: colors.g700, backgroundColor: colors.g700 },
  onText: { color: colors.white, fontFamily: font.bodySemi },
  text: { fontSize: t.body, color: colors.ink },
});
