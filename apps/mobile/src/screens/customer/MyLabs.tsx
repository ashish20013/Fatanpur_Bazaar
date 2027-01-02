import React, { useCallback, useState } from 'react';
import { ScrollView, Text } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { CareBookingListItem } from '@fb/shared-types';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { Button } from '../../components/Button';
import { ErrorState } from '../../components/EmptyState';
import { styles } from '../../components/medical/bits';
import { CareRows } from '../../components/care/CareRoom';
import { careDict } from '../../i18n/care';
import { useLang } from '../../store/lang';
import { useSettings } from '../../store/settings';
import { usePull } from '../../hooks/usePull';

/** v2 P14h — my tests and reports (same as the website /mera/jaanch). */
export default function MyLabsScreen({ navigation }: NativeStackScreenProps<CustomerStackParamList, 'MyLabs'>): React.JSX.Element {
  const lang = useLang().lang === 'en' ? 'en' : 'hi';
  const m = careDict[lang];
  const { labsOn, hospitalOn } = useSettings();
  const [items, setItems] = useState<CareBookingListItem[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => {
    api.get<CareBookingListItem[]>('/care/bookings').then(
      (x) => {
        setItems(x);
        setErr(null);
      },
      (e) => setErr(errText(e, lang === 'en')),
    );
  }, [lang]);
  const pull = usePull(load);
  useFocusEffect(load);
  if (err && !items) return <ErrorState message={err} onRetry={load} />;
  return (
    <ScrollView refreshControl={pull} style={styles.screen} contentContainerStyle={styles.pad}>
      <Text style={styles.h1}>{m.mine}</Text>
      {items && !items.length ? <Text style={[styles.card, styles.text]}>{m.noneMine}</Text> : null}
      <CareRows lang={lang} items={items ?? []} onOpen={(number) => navigation.navigate('LabBooking', { number })} />
      {labsOn ? <Button label={m.title} variant="secondary" onPress={() => navigation.navigate('Labs')} /> : null}
      {hospitalOn ? <Button label={m.hTitle} variant="secondary" onPress={() => navigation.navigate('Hospitals')} /> : null}
    </ScrollView>
  );
}
