import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { ChatThreadView } from '../../components/ChatThreadView';
import { useSettings } from '../../store/settings';
import { useLang, useT } from '../../store/lang';

/** v2 P6a — customer / seller / worker chat with customer care. */
export default function HelpScreen({ route }: Partial<NativeStackScreenProps<CustomerStackParamList, 'Help'>>): React.JSX.Element {
  const hi = useT();
  const { support } = useSettings();
  const en = useLang().lang === 'en';
  return <ChatThreadView w={hi.support} source="/chats/support" welcome={en ? support.welcomeEn : support.welcomeHi} hours={support.hours} initialText={(route?.params?.prefill ?? '').slice(0, 300)} />;
}
