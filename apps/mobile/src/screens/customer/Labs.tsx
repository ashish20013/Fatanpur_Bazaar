import React from 'react';
import { Text } from 'react-native';
import { JoinButton } from '../../components/JoinButton';
import { CareShop } from '../../components/care/CareShop';
import { styles } from '../../components/medical/bits';
import { careDict } from '../../i18n/care';
import { useLang } from '../../store/lang';

/** v2 P14h (C212, C213) — tests of verified centres (same as the website /jaanch). */
export default function LabsScreen(): React.JSX.Element {
  const m = careDict[useLang().lang === 'en' ? 'en' : 'hi'];
  return (
    <CareShop
      head={
        <>
          <JoinButton role="SELLER" category={{ slug: 'jaanch-kendra', name: m.title }} label={m.join} />
          <Text style={styles.h1}>{m.title}</Text>
          <Text style={styles.help}>{m.lead}</Text>
        </>
      }
    />
  );
}
