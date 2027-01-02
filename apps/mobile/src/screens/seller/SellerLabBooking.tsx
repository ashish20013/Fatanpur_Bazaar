import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { SellerStackParamList } from '../../navigation/SellerStack';
import { CareRoom } from '../../components/care/CareRoom';
import { useLang } from '../../store/lang';
import { useSettings } from '../../store/settings';

/** v2 P14h — one test booking, the centre's side. */
export default function SellerLabBookingScreen({ route, navigation }: NativeStackScreenProps<SellerStackParamList, 'SellerLabBooking'>): React.JSX.Element {
  return <CareRoom lang={useLang().staffLang === 'en' ? 'en' : 'hi'} number={route.params.number} chatOn={useSettings().supportChatOn} onChat={(id) => navigation.navigate('SellerChat', { id })} />;
}
