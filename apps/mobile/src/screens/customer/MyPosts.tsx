import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { BoardPost, BoardRights } from '@fb/shared-types';
import { kit, placeOf, useBoard } from '../../components/board/kit';
import { Button } from '../../components/Button';
import { longDay } from '../../components/DayPicker';
import { ErrorState } from '../../components/EmptyState';
import { KycDocs } from '../../components/KycDocs';
import { CardPhoto } from '../../components/ServiceFeedback';
import { ListRowSkeleton } from '../../components/Skeleton';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { useAuth } from '../../store/auth';
import { colors } from '../../theme/tokens';
import { usePull } from '../../hooks/usePull';

/** C273 — everything I have put on the notice board, and where I add more. */
export default function MyPostsScreen({ route, navigation }: NativeStackScreenProps<CustomerStackParamList, 'MyPosts'>): React.JSX.Element {
  const { L, w } = useBoard();
  const { user } = useAuth();
  const done = route.params?.done;
  const [data, setData] = useState<{ posts: BoardPost[]; rights: BoardRights } | null>(null);
  const [ask, setAsk] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const [posts, rights] = await Promise.all([api.get<BoardPost[]>('/board/mine'), api.get<BoardRights>('/board/rights')]);
      setData({ posts, rights });
      setErr(null);
    } catch (e) {
      setErr(errText(e));
    }
  }, []);
  const pull = usePull(load);
  useEffect(() => navigation.setOptions({ title: w.mine }), [navigation, w]);
  useFocusEffect(
    useCallback(() => {
      if (user) void load();
      else navigation.replace('Phone', { then: { name: 'MyPosts' } });
    }, [load, navigation, user]),
  );
  if (err && !data) return <ErrorState message={err} onRetry={() => void load()} />;
  if (!data) return <ListRowSkeleton />;
  const { posts, rights } = data;
  const remove = async (id: number): Promise<void> => {
    setBusy(true);
    try {
      await api.delete(`/board/posts/${id}`);
      setAsk(null);
      await load();
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <ScrollView refreshControl={pull} contentContainerStyle={kit.screen}>
      {done ? <Text style={kit.good}>{done === 'wait' ? w.waiting : w.posted}</Text> : null}
      <View style={kit.wrapRow}>
        {rights.canPost
          .filter((k) => k !== 'LAWYER' || !posts.some((p) => p.kind === k))
          .map((k) => (
            <Button key={k} label={w.add[k]} variant="secondary" size="sm" fullWidth={false} onPress={() => navigation.navigate('BoardEdit', { kind: k })} />
          ))}
      </View>
      {err ? <Text style={kit.bad}>{err}</Text> : null}
      {posts.length ? null : <Text style={kit.body}>{w.noneMine}</Text>}
      {posts.map((p) => {
        const live = p.own?.status === 'LIVE';
        return (
          <View key={p.id} style={kit.card}>
            <View style={kit.row}>
              <CardPhoto photo={p.photo ?? undefined} alt={p.title} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={kit.h2}>{p.title}</Text>
                <Text style={kit.small}>{[w.name[p.kind], placeOf(p, L)].filter(Boolean).join(' · ')}</Text>
                <Text style={[kit.good, !live && { color: colors.a700 }]}>
                  {w.status[p.own!.status]}
                  {p.own!.reason ? `: ${p.own!.reason === 'REPORTED' ? w.reported : p.own!.reason}` : ''}
                </Text>
                {p.expiresAt && live ? <Text style={kit.small}>{w.goes(longDay(p.expiresAt, L))}</Text> : null}
              </View>
            </View>
            {ask === p.id ? (
              <View style={kit.wrapRow}>
                <Text style={kit.body}>{w.removeAsk}</Text>
                <Button label={w.remove} variant="danger" size="sm" fullWidth={false} loading={busy} onPress={() => void remove(p.id)} />
                <Button label={L === 'hi' ? 'नहीं' : 'No'} variant="ghost" size="sm" fullWidth={false} onPress={() => setAsk(null)} />
              </View>
            ) : (
              <View style={kit.wrapRow}>
                <Button label={w.edit} variant="secondary" size="sm" fullWidth={false} onPress={() => navigation.navigate('BoardEdit', { kind: p.kind, id: p.id })} />
                <Button label={p.kind === 'LAND' ? w.sold : w.remove} variant="ghost" size="sm" fullWidth={false} onPress={() => setAsk(p.id)} />
              </View>
            )}
          </View>
        );
      })}
      {posts.some((p) => p.kind === 'LAWYER' && p.own?.status !== 'LIVE') ? (
        <>
          <Text style={kit.body}>{w.barPapers}</Text>
          <KycDocs lang={L} kinds={['BAR_ID']} all />
        </>
      ) : null}
    </ScrollView>
  );
}
