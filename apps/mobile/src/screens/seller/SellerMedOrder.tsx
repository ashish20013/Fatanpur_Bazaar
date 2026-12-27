import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { SellerStackParamList } from '../../navigation/SellerStack';
import { MedRoom } from '../../components/medical/MedRoom';
import { useLang } from '../../store/lang';
import { useSettings } from '../../store/settings';

/** v2 P14g — one medicine order, the store's side. */
export default function SellerMedOrderScreen({ route, navigation }: NativeStackScreenProps<SellerStackParamList, 'SellerMedOrder'>): React.JSX.Element {
  return <MedRoom lang={useLang().staffLang === 'en' ? 'en' : 'hi'} number={route.params.number} chatOn={useSettings().supportChatOn} onChat={(id) => navigation.navigate('SellerChat', { id })} onLeave={() => navigation.goBack()} />;
}
