import React from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { JoinRole } from '@fb/shared-types';
import { joinDict } from '../i18n/join';
import { openJoin, useRail } from '../services/rail';
import { useAuth } from '../store/auth';
import { useLang, useName } from '../store/lang';
import { useSettings } from '../store/settings';
import { colors, font, radius, space, type as t } from '../theme/tokens';
import { Button } from './Button';
import { Icon } from './Icon';

/** v2 P12c (C177) — at the end of a category: the registration that belongs to it. Nothing while it is switched off. */
export function JoinCard({ slug, style }: { slug: string; style?: StyleProp<ViewStyle> }): React.JSX.Element | null {
  const { navigate } = useNavigation();
  const { lang } = useLang();
  const { joins } = useSettings();
  const { user } = useAuth();
  const pick = useName();
  const c = useRail().find((x) => x.slug === slug);
  const role = c?.joinRole;
  if (!c || !role || !joins.includes(role) || (user && user.role !== 'CUSTOMER')) return null;
  const d = joinDict[lang === 'en' ? 'en' : 'hi'];
  const name = pick(c.name, c.nameHi);
  return (
    <View style={[styles.card, style]}>
      <Text style={styles.lead}>{d.cardLead[role](name)}</Text>
      <Button label={d.cardCta[role]} variant="secondary" onPress={() => openJoin(navigate, role, { slug: c.slug, name }, Boolean(user))} />
    </View>
  );
}

const ICON: Record<JoinRole, string> = { SELLER: 'building-store', DELIVERY_BOY: 'motorbike', WORKER: 'tool', DOCTOR: 'stethoscope', SCHOOL: 'article' };
/** Every open registration, one line each (menu, bottom of the home). */
export function JoinLinks(): React.JSX.Element | null {
  const { navigate } = useNavigation();
  const { lang } = useLang();
  const { joins } = useSettings();
  const { user } = useAuth();
  const rail = useRail();
  const d = joinDict[lang === 'en' ? 'en' : 'hi'];
  const open = joins.filter((r) => rail.some((c) => c.joinRole === r));
  if (!open.length || (user && user.role !== 'CUSTOMER')) return null;
  return (
    <View>
      <Text style={styles.head}>{d.title}</Text>
      {open.map((r) => (
        <Pressable key={r} accessibilityRole="button" style={styles.row} onPress={() => (navigate as (s: never, p: never) => void)('Join' as never, { role: r } as never)}>
          <Icon name={ICON[r]} size={20} color={colors.em700} />
          <Text style={styles.rowText}>{d.role[r]}</Text>
          <Icon name="chevron-right" size={16} color={colors.ink3} />
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: space[2], padding: space[3], marginTop: space[3], borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card },
  lead: { fontSize: t.body, color: colors.ink2 },
  head: { fontSize: t.lg, fontFamily: font.bodySemi, color: colors.ink, marginTop: space[4], marginBottom: space[1] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 48, borderBottomWidth: 1, borderBottomColor: colors.line },
  rowText: { flex: 1, fontSize: t.body, color: colors.ink },
});
