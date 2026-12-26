import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { DeliveryStackParamList } from '../../navigation/DeliveryStack';
import { DealRoom } from '../../components/deals';
import { useLang } from '../../store/lang';
import { useSettings } from '../../store/settings';

/** v2 P14d — a booking for later, the rider's side. */
export default function RiderDealScreen({ route, navigation }: NativeStackScreenProps<DeliveryStackParamList, 'RiderDeal'>): React.JSX.Element {
  const { staffLang } = useLang();
  return <DealRoom lang={staffLang === 'en' ? 'en' : 'hi'} number={route.params.number} chatOn={useSettings().supportChatOn} onChat={(id) => navigation.navigate('RiderChat', { id })} />;
}
