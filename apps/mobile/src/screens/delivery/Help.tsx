import React from 'react';
import { CareBox } from '../../components/CareBox';
import { ChatThreadView } from '../../components/ChatThreadView';
import { useSettings } from '../../store/settings';
import { useLang, useRiderDict } from '../../store/lang';

/** v2 P6a — a rider's, shop's, worker's or doctor's chat with customer care (C28: Hindi by default, his own switch). */
export default function RiderHelpScreen(): React.JSX.Element {
  const en = useRiderDict();
  const { support } = useSettings();
  const isEn = useLang().staffLang === 'en';
  return (
    <CareBox title={en.support.care}>
      <ChatThreadView boxed w={en.support} source="/chats/support" welcome={isEn ? support.welcomeEn : support.welcomeHi} hours={support.hours} />
    </CareBox>
  );
}
