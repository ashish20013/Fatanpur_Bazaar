import React, { useCallback, useState } from 'react';
import { ScrollView, Text } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { MedOrderListItem } from '@fb/shared-types';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { Button } from '../../components/Button';
import { ErrorState } from '../../components/EmptyState';
import { styles } from '../../components/medical/bits';
import { MedOrderRows } from '../../components/medical/MedRoom';
import { medDict } from '../../i18n/medical';
import { useLang } from '../../store/lang';

/** v2 P14g — my medicine orders (same as the website /mera/dawa). */
export default function MyMedicinesScreen({ navigation }: NativeStackScreenProps<CustomerStackParamList, 'MyMedicines'>): React.JSX.Element {
  const lang = useLang().lang === 'en' ? 'en' : 'hi';
  const m = medDict[lang];
  const [items, setItems] = useState<MedOrderListItem[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => {
    api.get<MedOrderListItem[]>('/med/orders').then(
      (x) => {
        setItems(x);
        setErr(null);
      },
      (e) => setErr(errText(e, lang === 'en')),
    );
  }, [lang]);
  useFocusEffect(load);
  if (err && !items) return <ErrorState message={err} onRetry={load} />;
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.pad}>
      <Text style={styles.h1}>{m.mine}</Text>
      {items && !items.length ? <Text style={[styles.card, styles.text]}>{m.noneMine}</Text> : null}
      <MedOrderRows lang={lang} items={items ?? []} onOpen={(number) => navigation.navigate('MedOrder', { number })} />
      <Button label={m.title} variant="secondary" onPress={() => navigation.navigate('Medical')} />
    </ScrollView>
  );
}
