import React, { useEffect, useState } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { CareBox } from '../../components/CareBox';
import { ChatThreadView } from '../../components/ChatThreadView';
import { GuestChatView } from '../../components/GuestChatView';
import { api } from '../../services/api';
import { getCareKey, setCareKey } from '../../services/storage';
import { useAuth } from '../../store/auth';
import { useSettings } from '../../store/settings';
import { useLang, useT } from '../../store/lang';

/** v2 P6a — chat with customer care; C232 — a visitor without an account writes under his name, and signing in brings it along. */
export default function HelpScreen({ route, navigation }: NativeStackScreenProps<CustomerStackParamList, 'Help'>): React.JSX.Element | null {
  const hi = useT();
  const { user } = useAuth();
  const { support } = useSettings();
  const en = useLang().lang === 'en';
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!user) return;
    void (async () => {
      const key = await getCareKey();
      if (key) await api.get('/chats/support', { 'X-Guest-Key': key }).then(() => setCareKey(null), () => undefined);
      setReady(true);
    })();
  }, [user]);
  const common = { welcome: en ? support.welcomeEn : support.welcomeHi, hours: support.hours, initialText: (route.params?.prefill ?? '').slice(0, 300) };
  return (
    <CareBox title={hi.support.care}>
      {user ? ready ? <ChatThreadView boxed w={hi.support} source="/chats/support" {...common} /> : null : <GuestChatView {...common} onLogin={() => navigation.replace('Phone', { then: { name: 'Help', params: route.params } })} />}
    </CareBox>
  );
}
