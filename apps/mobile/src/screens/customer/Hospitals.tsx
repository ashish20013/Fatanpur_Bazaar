import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { sayTime, type CareCentreCard } from '@fb/shared-types';
import { CardPhoto, RatingLine } from '../../components/ServiceFeedback';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { Button } from '../../components/Button';
import { ErrorState } from '../../components/EmptyState';
import { Input } from '../../components/Input';
import { JoinButton } from '../../components/JoinButton';
import { Choice, styles, type L } from '../../components/medical/bits';
import { careDict } from '../../i18n/care';
import { useLang } from '../../store/lang';
import { space } from '../../theme/tokens';

type Dept = { id: number; parentId: number | null; slug: string; nameHi: string; nameEn: string };

/** v2 P14i (C218) — hospitals by department or name (same as the website /hospital). */
export default function HospitalsScreen({ navigation }: NativeStackScreenProps<CustomerStackParamList, 'Hospitals'>): React.JSX.Element {
  const lang: L = useLang().lang === 'en' ? 'en' : 'hi';
  const m = careDict[lang];
  const [list, setList] = useState<CareCentreCard[] | null>(null);
  const [depts, setDepts] = useState<Dept[]>([]);
  const [q, setQ] = useState('');
  const [asked, setAsked] = useState('');
  const [top, setTop] = useState<Dept | null>(null);
  const [dept, setDept] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => {
    try {
      setList(await api.get<CareCentreCard[]>(`/care/centres?kind=HOSPITAL${dept ? `&dept=${dept}` : ''}${asked ? `&q=${encodeURIComponent(asked)}` : ''}`));
      setErr(null);
    } catch (e) {
      setErr(errText(e, lang === 'en'));
    }
  }, [dept, asked, lang]);
  useEffect(() => void load(), [load]);
  useEffect(() => void api.get<Dept[]>('/care/depts').then(setDepts, () => undefined), []);
  const name = (d: { nameHi: string; nameEn: string }): string => (lang === 'hi' ? d.nameHi : d.nameEn);
  const pick = (d: Dept | null): void => {
    if (!d || d.parentId === null) setTop(d);
    setDept(d?.slug ?? '');
  };
  if (err && !list) return <ErrorState message={err} onRetry={() => void load()} />;
  const small = top ? depts.filter((d) => d.parentId === top.id) : [];
  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.pad, { paddingBottom: space[8] * 3 }]}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            void load().finally(() => setRefreshing(false));
          }}
        />
      }
    >
      <JoinButton role="SELLER" category={{ slug: 'aspatal', name: m.hTitle }} label={m.hJoin} />
      <Text style={styles.h1}>{m.hTitle}</Text>
      <Text style={styles.help}>{m.hLead}</Text>
      <Text style={[styles.card, styles.err]}>{m.sos}</Text>
      <Input label={m.hSearch} value={q} maxLength={60} onChangeText={setQ} />
      <Button label={m.find} variant="secondary" onPress={() => setAsked(q.trim())} />
      <Text style={styles.strong}>{m.hDept}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space[2] }}>
        <Choice label={m.hAllDepts} on={!top} onPress={() => pick(null)} />
        {depts.filter((d) => d.parentId === null).map((d) => (
          <Choice key={d.id} label={name(d)} on={top?.id === d.id} onPress={() => pick(d)} />
        ))}
      </ScrollView>
      {small.length ? (
        <View style={styles.row}>
          {small.map((d) => (
            <Choice key={d.id} label={name(d)} on={dept === d.slug} onPress={() => pick(dept === d.slug ? top : d)} />
          ))}
        </View>
      ) : null}
      {err ? <Text style={styles.err}>{err}</Text> : null}
      {list && !list.length ? <Text style={[styles.card, styles.text]}>{dept || asked ? m.hNone : m.hNoneYet}</Text> : null}
      {list?.map((h) => (
        <View key={h.id} style={styles.card}>
          <View style={{ flexDirection: 'row', gap: space[3] }}>
            <CardPhoto photo={h.photo} alt={h.name} />
            <View style={{ flex: 1 }}>
              <Text style={styles.h2}>{h.name}</Text>
              <RatingLine rating={h.rating} lang={lang} />
            </View>
          </View>
          <HospitalFacts h={h} lang={lang} short />
          <Button label={m.hOpen} variant="secondary" onPress={() => navigation.navigate('Hospital', { id: h.id })} />
        </View>
      ))}
    </ScrollView>
  );
}

/** Where, when, ambulance, departments: on the list and on its own screen. */
export function HospitalFacts({ h, lang, short = false }: { h: CareCentreCard; lang: L; short?: boolean }): React.JSX.Element {
  const m = careDict[lang];
  const depts = (short ? h.depts.slice(0, 6) : h.depts).map((d) => (lang === 'hi' ? d.nameHi : d.nameEn)).join(', ');
  return (
    <View style={{ gap: space[1] }}>
      {h.address ? <Text style={styles.help}>{h.address}</Text> : null}
      <Text style={styles.ok}>
        {[h.emergency ? m.hEmergency : m.hours(sayTime(h.openFrom, lang), sayTime(h.openTo, lang)), h.ambulanceFee !== null ? `${m.hAmbulance}${short ? '' : ` ₹${Number(h.ambulanceFee)}`}` : '', h.isOpen ? '' : m.shut].filter(Boolean).join(' · ')}
      </Text>
      {depts ? <Text style={styles.text}>{depts}</Text> : null}
      {h.about ? <Text style={styles.help}>{h.about}</Text> : null}
      {short ? null : (
        <Text style={styles.small}>
          {m.regNo} {h.regNo} · {h.doctor}
        </Text>
      )}
    </View>
  );
}
