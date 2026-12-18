import React from 'react';
import { SupportChatView } from '../../components/SupportChatView';
import { useSettings } from '../../store/settings';
import { useLang, useT } from '../../store/lang';

/** v2 P6a — customer / seller / worker chat with customer care. */
export default function HelpScreen(): React.JSX.Element {
  const hi = useT();
  const { support } = useSettings();
  const en = useLang().lang === 'en';
  return <SupportChatView w={hi.support} welcome={en ? support.welcomeEn : support.welcomeHi} hours={support.hours} />;
}
