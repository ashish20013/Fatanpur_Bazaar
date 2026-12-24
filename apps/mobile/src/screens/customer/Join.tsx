import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { CategoryTiles } from '../../components/CategoryTiles';
import { Button } from '../../components/Button';
import { joinDict } from '../../i18n/join';
import { openJoin, useRail } from '../../services/rail';
import { useAuth } from '../../store/auth';
import { useLang, useName } from '../../store/lang';
import { useSettings } from '../../store/settings';
import { colors, font, space, type as t } from '../../theme/tokens';

/** v2 P12c (C177) — registration by category, the same page as the website's /judein. The role that was tapped comes first. */
export default function JoinScreen({ navigation, route }: NativeStackScreenProps<CustomerStackParamList, 'Join'>): React.JSX.Element {
  const { lang } = useLang();
  const pick = useName();
  const { user } = useAuth();
  const { joins } = useSettings();
  const rail = useRail();
  const d = joinDict[lang === 'en' ? 'en' : 'hi'];
  const first = route.params?.role;
  const groups = [...joins].sort((a, b) => Number(b === first) - Number(a === first)).map((role) => ({ role, items: rail.filter((c) => c.joinRole === role) }));
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.pad}>
      <Text style={styles.h1}>{d.title}</Text>
      <Text style={styles.lead}>{groups.length ? d.lead : d.none}</Text>
      {user?.role === 'CUSTOMER' && groups.length ? <Button label={d.mine} variant="ghost" onPress={() => navigation.navigate('PartnerApply')} /> : null}
      {groups.map(({ role, items }) => (
        <View key={role} style={{ gap: space[2] }}>
          <Text style={styles.h2}>{d.role[role]}</Text>
          {items.length ? <CategoryTiles items={items} onPress={(c) => openJoin(navigation.navigate, role, { slug: c.slug, name: pick(c.name, c.nameHi) }, Boolean(user))} /> : null}
          {role === 'SCHOOL' && items.length ? null : <Button label={items.length ? d.other[role] : d.cta[role]} variant="secondary" onPress={() => openJoin(navigation.navigate, role, null, Boolean(user))} />}
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  pad: { padding: space[4], paddingBottom: space[10], gap: space[4] },
  h1: { fontFamily: font.display, fontSize: t.xl, color: colors.ink },
  h2: { fontFamily: font.bodySemi, fontSize: t.lg, color: colors.ink },
  lead: { fontSize: t.body, color: colors.ink2, lineHeight: 24 },
});
