import React, { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { roleWords, type Role, type Work } from '@fb/shared-types';
import { errText } from '../services/api';
import { useAppMode } from '../navigation/RoleNavigator';
import { useAuth } from '../store/auth';
import { useLang } from '../store/lang';
import { colors, font, radius, space, type as t } from '../theme/tokens';
import { Icon } from './Icon';

export const WORK_ICON: Partial<Record<Role, string>> = { ADMIN: 'layout-dashboard', SUPERVISOR: 'clipboard-list', DELIVERY_BOY: 'motorbike', SELLER: 'building-store', WORKER: 'tool', DOCTOR: 'stethoscope' };

/** C292 — his other kinds of work, one tap each. In the shop (`all`) every panel of his is listed. */
export function WorkSwitch({ all = false }: { all?: boolean }): React.JSX.Element | null {
  const { user, workAs } = useAuth();
  const { switchTo } = useAppMode();
  const w = roleWords[useLang().lang === 'en' ? 'en' : 'hi'];
  const [going, setGoing] = useState<Role | null>(null);
  const roles = (user?.roles ?? []).filter((r) => r !== 'CUSTOMER' && (all || r !== user?.role));
  if (!roles.length) return null;

  const go = async (r: Role): Promise<void> => {
    if (going) return;
    setGoing(r);
    try {
      if (r !== user?.role) await workAs(r);
      switchTo('staff');
    } catch (e) {
      Alert.alert(errText(e));
      setGoing(null);
    }
  };
  return (
    <View style={styles.box}>
      <Text style={styles.head}>{w.switchTo}</Text>
      {roles.map((r) => (
        <Pressable key={r} testID={`work-${r}`} accessibilityRole="button" style={[styles.row, going !== null && styles.busy]} onPress={() => void go(r)}>
          <Icon name={WORK_ICON[r] ?? 'briefcase'} size={20} color={colors.em700} />
          <Text style={styles.text}>{w.works[r as Work]}</Text>
          <Icon name="chevron-right" size={16} color={colors.ink3} />
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, paddingHorizontal: space[3] },
  head: { fontSize: t.sm, color: colors.ink3, paddingTop: space[2] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 48 },
  busy: { opacity: 0.5 },
  text: { flex: 1, fontSize: t.body, fontFamily: font.bodySemi, color: colors.ink },
});
