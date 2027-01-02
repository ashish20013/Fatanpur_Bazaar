import React, { useCallback, useEffect, useState } from 'react';
import { Text } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { CareCentreCard } from '@fb/shared-types';
import { CardPhoto, CardVideo, ServiceReviews } from '../../components/ServiceFeedback';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { ErrorState } from '../../components/EmptyState';
import { CareShop } from '../../components/care/CareShop';
import { styles } from '../../components/medical/bits';
import { useLang } from '../../store/lang';
import { HospitalFacts } from './Hospitals';

/** v2 P14i (C218, C219) — one hospital: what it has, what it costs, and booking it (same as the website /hospital/[id]). */
export default function HospitalScreen({ route }: NativeStackScreenProps<CustomerStackParamList, 'Hospital'>): React.JSX.Element {
  const lang = useLang().lang === 'en' ? 'en' : 'hi';
  const { id } = route.params;
  const [h, setH] = useState<CareCentreCard | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => {
    setErr(null);
    api.get<CareCentreCard>(`/care/centres/${id}`).then(setH, (e) => setErr(errText(e, lang === 'en')));
  }, [id, lang]);
  useEffect(load, [load]);
  if (err) return <ErrorState message={err} onRetry={load} />;
  if (!h) return <Text style={[styles.text, styles.pad]}>…</Text>;
  return (
    <CareShop
      hospital={h}
      head={
        <>
          <CardPhoto photo={h.photo} alt={h.name} big />
          <CardVideo video={h.video} lang={lang} />
          <Text style={styles.h1}>{h.name}</Text>
          <HospitalFacts h={h} lang={lang} />
          <ServiceReviews lang={lang} subject="SELLER" id={h.id} rating={h.rating} />
        </>
      }
    />
  );
}
