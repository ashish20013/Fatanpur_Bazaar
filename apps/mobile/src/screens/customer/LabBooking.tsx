import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { CareRoom } from '../../components/care/CareRoom';
import { useLang } from '../../store/lang';
import { useSettings } from '../../store/settings';

/** v2 P14h — one test booking, the customer's side (same as the website /mera/jaanch/…). */
export default function LabBookingScreen({ route, navigation }: NativeStackScreenProps<CustomerStackParamList, 'LabBooking'>): React.JSX.Element {
  return <CareRoom lang={useLang().lang === 'en' ? 'en' : 'hi'} number={route.params.number} chatOn={useSettings().supportChatOn} onChat={(id) => navigation.navigate('Chat', { id })} />;
}
