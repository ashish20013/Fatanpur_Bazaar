import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, RefreshControl, Text, TextInput, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { BOARD_PARTS, BOARD_PATH, BOARD_TOPICS, JOB_STAGES, needsPoster, type BoardPart, type BoardPost, type BoardRights, type BoardTopic, type JobStage, type VillageOption } from '@fb/shared-types';
import { PostTalk } from '../../components/board/PostTalk';
import { kit, Picks, placeOf, priceOf, useBoard, when } from '../../components/board/kit';
import { Button } from '../../components/Button';
import { longDay } from '../../components/DayPicker';
import { EmptyState, ErrorState } from '../../components/EmptyState';
import { Icon } from '../../components/Icon';
import { JoinButton } from '../../components/JoinButton';
import { CardPhoto } from '../../components/ServiceFeedback';
import { ListRowSkeleton } from '../../components/Skeleton';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { useAuth } from '../../store/auth';
import { colors, font, radius, space, type as t } from '../../theme/tokens';

/** C273 — one category of the notice board; the same lists as /khad, /yojana, /naukri, /vakil and /zameen. */
export default function BoardScreen({ route, navigation }: NativeStackScreenProps<CustomerStackParamList, 'Board'>): React.JSX.Element {
  const { kind } = route.params;
  const { L, w } = useBoard();
  const { user } = useAuth();
  const byVillage = kind === 'KHAD' || kind === 'LAND';
  const [f, setF] = useState<{ part: BoardPart | null; topic: BoardTopic | null; stage: JobStage | null; villageId: string | null; q: string }>({ part: null, topic: null, stage: null, villageId: null, q: '' });
  const [text, setText] = useState('');
  const [villages, setVillages] = useState<VillageOption[]>([]);
  const [rows, setRows] = useState<BoardPost[] | null>(null);
  const [page, setPage] = useState({ at: 1, more: false });
  const [err, setErr] = useState<string | null>(null);
  const [pulling, setPulling] = useState(false);
  const [mayPost, setMayPost] = useState(!needsPoster(kind));
  const asked = useRef(0);

  const load = useCallback(
    async (at: number) => {
      const turn = ++asked.current;
      try {
        const r = await api.paged<BoardPost>(`/board/${BOARD_PATH[kind]}`, { page: at, perPage: 24, part: f.part ?? undefined, topic: f.topic ?? undefined, stage: f.stage ?? undefined, villageId: f.villageId ?? undefined, q: f.q || undefined });
        if (turn !== asked.current) return; // he has chosen something else meanwhile
        setErr(null);
        setRows((old) => (at === 1 || !old ? r.items : [...old, ...r.items.filter((x) => !old.some((o) => o.id === x.id))]));
        setPage({ at, more: r.meta.hasMore });
      } catch (e) {
        if (turn === asked.current) setErr(errText(e));
      }
    },
    [kind, f],
  );
  useEffect(() => navigation.setOptions({ title: w.name[kind] }), [navigation, w, kind]);
  useEffect(() => {
    if (byVillage) void api.get<{ villages: VillageOption[] }>('/service-area/villages').then((r) => setVillages(r.villages ?? []), () => undefined);
  }, [byVillage]);
  useEffect(() => {
    if (user && needsPoster(kind)) void api.get<BoardRights>('/board/rights').then((r) => setMayPost(r.canPost.includes(kind)), () => undefined);
  }, [user, kind]);
  // also when he comes back from writing one
  useFocusEffect(useCallback(() => void load(1), [load]));

  if (err && !rows) return <ErrorState message={err} onRetry={() => void load(1)} />;
  const add = (): void => (user ? navigation.navigate('BoardEdit', { kind }) : navigation.navigate('Phone', { then: { name: 'BoardEdit', params: { kind } } }));
  return (
    <FlatList
      data={rows ?? []}
      keyExtractor={(p) => String(p.id)}
      contentContainerStyle={kit.screen}
      keyboardShouldPersistTaps="handled"
      onEndReachedThreshold={0.6}
      onEndReached={() => page.more && void load(page.at + 1)}
      refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => { setPulling(true); void load(1).finally(() => setPulling(false)); }} />}
      ListHeaderComponent={
        <View style={{ gap: space[3] }}>
          <Text style={kit.body}>{w.intro[kind]}</Text>
          {mayPost ? <Button label={w.add[kind]} onPress={add} /> : <JoinButton role="CSC" />}
          {BOARD_PARTS[kind].length ? <Picks value={f.part} all={BOARD_PARTS[kind] as readonly BoardPart[]} label={w.part} first={w.all} onPick={(part) => setF({ ...f, part })} /> : null}
          {kind === 'JOB' ? <Picks value={f.stage} all={JOB_STAGES} label={w.stage} first={w.all} onPick={(stage) => setF({ ...f, stage })} /> : null}
          {BOARD_TOPICS[kind].length ? <Picks value={f.topic} all={BOARD_TOPICS[kind] as readonly BoardTopic[]} label={w.topic} first={w.all} onPick={(topic) => setF({ ...f, topic })} /> : null}
          {byVillage && villages.length ? (
            <Picks value={f.villageId} all={villages.map((v) => String(v.id))} label={Object.fromEntries(villages.map((v) => [String(v.id), L === 'hi' ? (v.nameHi ?? v.name) : v.name]))} first={w.anyVillage} onPick={(villageId) => setF({ ...f, villageId })} />
          ) : null}
          {byVillage ? null : (
            <TextInput value={text} onChangeText={setText} onSubmitEditing={() => setF({ ...f, q: text.trim() })} onBlur={() => text.trim() !== f.q && setF({ ...f, q: text.trim() })} returnKeyType="search" maxLength={60} accessibilityLabel={w.search} placeholder={kind === 'LAWYER' ? `${w.tehsil}, ${w.court}…` : w.search} placeholderTextColor={colors.ink3} style={styles.search} />
          )}
          {needsPoster(kind) ? <Text style={kit.warn}>{w.notGovt}</Text> : null}
          {kind === 'LAWYER' ? <Text style={kit.small}>{w.lawyerNote}</Text> : null}
        </View>
      }
      ListEmptyComponent={rows === null ? <ListRowSkeleton /> : <EmptyState title={w.empty[kind]} />}
      renderItem={({ item: p }) => {
        if (kind === 'KHAD')
          return (
            <View style={kit.card}>
              <View style={kit.row}>
                <CardPhoto photo={p.photo ?? undefined} alt={p.title} />
                <View style={styles.main}>
                  <Text style={kit.h2}>{p.title}</Text>
                  {p.part ? <Text style={kit.tag}>{w.part[p.part]}</Text> : null}
                  <Text style={kit.small}>{[placeOf(p, L), when(p.createdAt, L), p.by].filter(Boolean).join(' · ')}</Text>
                </View>
              </View>
              {p.body ? <Text style={kit.body}>{p.body}</Text> : null}
              <PostTalk key={`${p.id}-${p.votes?.lastAt}`} p={p} />
            </View>
          );
        if (p.lawyer)
          return (
            <View style={[kit.card, kit.row]}>
              <CardPhoto photo={p.photo ?? undefined} alt={p.title} />
              <View style={styles.main}>
                <Text style={kit.h2}>{p.title}</Text>
                {([[w.enrolNo, `${p.lawyer.enrolNo}, ${p.lawyer.council}`], [w.court, p.lawyer.court], [w.tehsil, `${p.lawyer.tehsil}, ${p.lawyer.district}`], [w.qualification, p.lawyer.qualification], [w.practice, p.lawyer.practice]] as const).map(([k, v]) => (
                  <Text key={k} style={kit.body}>
                    <Text style={kit.small}>{k}: </Text>
                    {v}
                  </Text>
                ))}
              </View>
            </View>
          );
        const over = p.kind === 'JOB' && p.stage !== 'OPEN';
        const [label, day] = p.stage === 'RESULT' ? [w.resultDate, p.resultDate] : over && p.examDate ? [w.examDate, p.examDate] : [w.lastDate, p.lastDate];
        return (
          <Pressable accessibilityRole="link" onPress={() => navigation.navigate('BoardPost', { id: p.id })} style={[kit.card, kit.row, { alignItems: 'center' }]}>
            <CardPhoto photo={p.photo ?? undefined} alt={p.title} />
            <View style={styles.main}>
              <Text style={kit.h2}>{p.title}</Text>
              <Text style={kit.small}>{p.land ? `${p.land.area} ${w.unit[p.land.unit]} · ${placeOf(p, L)}` : [p.part ? w.part[p.part] : null, p.org].filter(Boolean).join(' · ')}</Text>
              {p.land ? <Text style={kit.strong}>{priceOf(p, w, L)}</Text> : day ? <Text style={over ? kit.small : kit.good}>{label}: {longDay(day, L)}</Text> : null}
              {over ? <Text style={kit.tag}>{w.stage[p.stage!]}</Text> : null}
            </View>
            <Icon name="chevron-right" size={18} color={colors.ink3} />
          </Pressable>
        );
      }}
    />
  );
}

const styles = {
  main: { flex: 1, gap: 2 },
  search: { minHeight: 48, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.md, paddingHorizontal: space[3], fontSize: t.body, fontFamily: font.body, color: colors.ink, backgroundColor: colors.card },
} as const;
