import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { JoinRole } from '@fb/shared-types';
import { joinDict } from '../i18n/join';
import { useAuth } from '../store/auth';
import { useLang } from '../store/lang';
import { useSettings } from '../store/settings';
import { colors, font, space, type as t } from '../theme/tokens';
import { Icon } from './Icon';

const ICON: Record<JoinRole, string> = { SELLER: 'building-store', DELIVERY_BOY: 'motorbike', WORKER: 'tool', DOCTOR: 'stethoscope', SCHOOL: 'article', CSC: 'building' };
/** Every open registration, one line each (menu, bottom of the home). */
export function JoinLinks(): React.JSX.Element | null {
  const { navigate } = useNavigation();
  const { lang } = useLang();
  const { joins } = useSettings();
  const { user } = useAuth();
  const d = joinDict[lang === 'en' ? 'en' : 'hi'];
  if (!joins.length || (user && user.role !== 'CUSTOMER')) return null;
  return (
    <View>
      <Text style={styles.head}>{d.title}</Text>
      {joins.map((r) => (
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
  head: { fontSize: t.lg, fontFamily: font.bodySemi, color: colors.ink, marginTop: space[4], marginBottom: space[1] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 48, borderBottomWidth: 1, borderBottomColor: colors.line },
  rowText: { flex: 1, fontSize: t.body, color: colors.ink },
});
