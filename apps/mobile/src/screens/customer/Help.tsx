import React from 'react';
import { ChatThreadView } from '../../components/ChatThreadView';
import { useSettings } from '../../store/settings';
import { useLang, useT } from '../../store/lang';

/** v2 P6a — customer / seller / worker chat with customer care. */
export default function HelpScreen(): React.JSX.Element {
  const hi = useT();
  const { support } = useSettings();
  const en = useLang().lang === 'en';
  return <ChatThreadView w={hi.support} source="/chats/support" welcome={en ? support.welcomeEn : support.welcomeHi} hours={support.hours} />;
}
