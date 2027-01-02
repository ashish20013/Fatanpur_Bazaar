import React, { useCallback, useEffect, useState } from 'react';
import { Linking, ScrollView, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { BoardPost } from '@fb/shared-types';
import { PostTalk } from '../../components/board/PostTalk';
import { kit, placeOf, priceOf, useBoard, when } from '../../components/board/kit';
import { Button } from '../../components/Button';
import { longDay } from '../../components/DayPicker';
import { ErrorState } from '../../components/EmptyState';
import { CardPhoto } from '../../components/ServiceFeedback';
import { ListRowSkeleton } from '../../components/Skeleton';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { useSettings } from '../../store/settings';
import { usePull } from '../../hooks/usePull';

/** C273 — one scheme, one vacancy, one piece of land. */
export default function BoardPostScreen({ route, navigation }: NativeStackScreenProps<CustomerStackParamList, 'BoardPost'>): React.JSX.Element {
  const { L, w } = useBoard();
  const { supportChatOn: chatOn } = useSettings();
  const [p, setP] = useState<BoardPost | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    setErr(null);
    try {
      const r = await api.get<BoardPost>(`/board/posts/${route.params.id}`);
      setP(r);
      navigation.setOptions({ title: w.name[r.kind] });
    } catch (e) {
      setErr(errText(e));
    }
  }, [route.params.id, navigation, w]);
  useEffect(() => void load(), [load]);
  const pull = usePull(load);
  if (err && !p) return <ErrorState message={err} onRetry={() => void load()} />;
  if (!p) return <ListRowSkeleton />;

  const closed = Boolean(p.stage && p.stage !== 'OPEN');
  const day = (d: string | null): string | null => (d ? longDay(d, L) : null);
  const facts: [string, string | null][] = [
    [w.area, p.land ? `${p.land.area} ${w.unit[p.land.unit]}` : null],
    [p.kind === 'JOB' ? w.place : w.village, placeOf(p, L)],
    [w.org, p.org],
    [w.lastDate, p.lastDate ? `${day(p.lastDate)}${closed ? ` (${w.closed})` : ''}` : null],
    [w.admitDate, day(p.admitDate)],
    [w.examDate, day(p.examDate)],
    [w.resultDate, day(p.resultDate)],
    [w.details, p.body],
    [p.kind === 'JOB' ? w.eligibility.JOB : w.eligibility.SCHEME, p.eligibility],
    [w.papersNeeded, p.papers],
  ];
  const out = (url: string | null, label: string, main: boolean): React.ReactNode => (url ? <Button label={label} variant={main ? 'primary' : 'secondary'} onPress={() => void Linking.openURL(url).catch(() => undefined)} /> : null);
  return (
    <ScrollView refreshControl={pull} contentContainerStyle={kit.screen}>
      {p.own && p.own.status !== 'LIVE' ? <Text style={kit.warn}>{w.status[p.own.status]}</Text> : null}
      <CardPhoto photo={p.photo ?? undefined} alt={p.title} big />
      <Text style={kit.h1}>{p.title}</Text>
      {p.land ? <Text style={kit.strong}>{priceOf(p, w, L)}</Text> : null}
      <Text style={kit.body}>{[p.part ? w.part[p.part] : null, p.topic ? w.topic[p.topic] : null, closed ? w.stage[p.stage!] : null].filter(Boolean).join(' · ')}</Text>
      {p.land ? null : <Text style={kit.warn}>{w.notGovt}</Text>}
      <View style={kit.card}>
        {facts.map(([k, v]) =>
          v ? (
            <View key={k}>
              <Text style={kit.small}>{k}</Text>
              <Text style={kit.body}>{v}</Text>
            </View>
          ) : null,
        )}
      </View>
      {p.land ? (
        <>
          <Text style={kit.good}>{w.gpsProof(p.land.accuracyM)}</Text>
          {out(`https://www.google.com/maps/search/?api=1&query=${p.land.lat},${p.land.lng}`, w.onMap, false)}
          <Text style={kit.warn}>{w.landWarn}</Text>
        </>
      ) : (
        <>
          {out(p.resultUrl, w.seeResult, true)}
          {out(p.admitUrl, w.admitCard, !p.resultUrl)}
          {out(p.linkUrl, w.official, !p.resultUrl && !p.admitUrl)}
          {chatOn ? <Button label={w.ask} variant="ghost" onPress={() => navigation.navigate('Help', { prefill: p.title })} /> : null}
        </>
      )}
      {p.kind === 'JOB' && p.part === 'PRIVATE' ? <Text style={kit.bad}>{w.noMoney}</Text> : null}
      <PostTalk p={p} />
      <Text style={kit.small}>
        {w.by}: {[p.by, when(p.createdAt, L)].filter(Boolean).join(' · ')}
        {p.expiresAt ? ` · ${w.goes(longDay(p.expiresAt, L))}` : ''}
      </Text>
    </ScrollView>
  );
}
