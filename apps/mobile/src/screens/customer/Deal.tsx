import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { DealRoom } from '../../components/deals';
import { useLang } from '../../store/lang';
import { useSettings } from '../../store/settings';

/** v2 P14d — a booking for later, the customer's side. */
export default function DealScreen({ route, navigation }: NativeStackScreenProps<CustomerStackParamList, 'Deal'>): React.JSX.Element {
  const { lang } = useLang();
  return <DealRoom lang={lang === 'en' ? 'en' : 'hi'} number={route.params.number} chatOn={useSettings().supportChatOn} onChat={(id) => navigation.navigate('Chat', { id })} />;
}
