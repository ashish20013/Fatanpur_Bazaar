import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { WorkerStackParamList } from '../../navigation/WorkerStack';
import { DealRoom } from '../../components/deals';
import { useLang } from '../../store/lang';
import { useSettings } from '../../store/settings';

/** v2 P14e — one service booking, the worker's side. */
export default function WorkerDealScreen({ route, navigation }: NativeStackScreenProps<WorkerStackParamList, 'WorkerDeal'>): React.JSX.Element {
  const { staffLang } = useLang();
  return <DealRoom lang={staffLang === 'en' ? 'en' : 'hi'} number={route.params.number} chatOn={useSettings().supportChatOn} onChat={(id) => navigation.navigate('WorkerChat', { id })} />;
}
