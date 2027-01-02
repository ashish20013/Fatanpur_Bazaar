import React from 'react';
import { ScrollView } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { DealList } from '../../components/deals';
import { workDict } from '../../i18n/work';
import { useLang } from '../../store/lang';
import { colors, layout, space } from '../../theme/tokens';
import { usePull } from '../../hooks/usePull';

/** v2 P14e — the customer's service bookings (same as the website /mera/sevayen). */
export default function MyWorkScreen({ navigation }: NativeStackScreenProps<CustomerStackParamList, 'MyWork'>): React.JSX.Element {
  const lang = useLang().lang === 'en' ? 'en' : 'hi';
  const w = workDict[lang];
  const pull = usePull(() => undefined); // the list below listens for the pull itself
  return (
    <ScrollView refreshControl={pull} style={{ flex: 1, backgroundColor: colors.paper }} contentContainerStyle={{ padding: space[4], paddingBottom: layout.bagBarH + space[8] }}>
      <DealList lang={lang} side="CUSTOMER" kind="WORK" title={w.mine} empty={w.noneMine} onOpen={(number) => navigation.navigate('Deal', { number })} />
    </ScrollView>
  );
}
