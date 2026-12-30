import React from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { Role, JoinRole } from '@fb/shared-types';
import { joinDict } from '../i18n/join';
import { openJoin } from '../services/rail';
import { useAuth } from '../store/auth';
import { useLang } from '../store/lang';
import { useSettings } from '../store/settings';
import { colors, font, radius, type as t } from '../theme/tokens';
import { Icon } from './Icon';

/** C186 (owner 26 Dec) — "डॉक्टर रजिस्ट्रेशन": small, at the right end of a service screen's title. */
export function JoinButton({ role, category = null, label }: { role: JoinRole; category?: { slug: string; name: string } | null; label?: string }): React.JSX.Element | null {
  const { navigate } = useNavigation();
  const d = joinDict[useLang().lang === 'en' ? 'en' : 'hi'];
  const { joins } = useSettings();
  const { user } = useAuth();
  if (!joins.includes(role) || (role !== 'SELLER' && user?.roles.includes(role as Role))) return null;
  return (
    <Pressable accessibilityRole="button" hitSlop={6} style={styles.btn} onPress={() => openJoin(navigate, role, category, Boolean(user))}>
      <Icon name="user-plus" size={14} color={colors.em700} />
      <Text style={styles.text}>{label ?? d.small[role]}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: { flexDirection: 'row', alignSelf: 'flex-end', alignItems: 'center', gap: 4, minHeight: 40, paddingHorizontal: 12, borderRadius: radius.md, borderWidth: 1, borderColor: colors.em700, backgroundColor: colors.card },
  text: { fontSize: t.sm, fontFamily: font.bodySemi, color: colors.em800 },
});
