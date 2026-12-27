import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { MedRoom } from '../../components/medical/MedRoom';
import { useLang } from '../../store/lang';
import { useSettings } from '../../store/settings';

/** v2 P14g — one medicine order, the customer's side (same as the website /mera/dawa/…). */
export default function MedOrderScreen({ route, navigation }: NativeStackScreenProps<CustomerStackParamList, 'MedOrder'>): React.JSX.Element {
  return <MedRoom lang={useLang().lang === 'en' ? 'en' : 'hi'} number={route.params.number} chatOn={useSettings().supportChatOn} onChat={(id) => navigation.navigate('Chat', { id })} onLeave={() => navigation.goBack()} />;
}
