import React, { useCallback, useState } from 'react';
import { Image, Linking, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { boardWords, landPrice, type BoardPost, type BoardPosterRow } from '@fb/shared-types';
import { AdminScreen, Btn, Card, Chips, Empty, TextField } from '../../components/admin/AdminKit';
import { KycReview } from '../../components/admin/KycReview';
import { when } from '../../components/board/kit';
import { assetUrl } from '../../config';
import { useAdminAction } from '../../hooks/useAdminAction';
import { api, errText } from '../../services/api';
import { colors, radius, space, type as t } from '../../theme/tokens';

type Post = BoardPost & { userId: number; phone: string };
type Tab = 'PENDING' | 'LIVE' | 'REJECTED' | 'posters' | 'APPROVED' | 'STOPPED';
const TABS: { key: Tab; label: string }[] = [
  { key: 'PENDING', label: 'To check' },
  { key: 'LIVE', label: 'Showing' },
  { key: 'REJECTED', label: 'Refused' },
  { key: 'posters', label: 'Asking to post' },
  { key: 'APPROVED', label: 'May post' },
  { key: 'STOPPED', label: 'Stopped' },
];
const w = boardWords.en;

/** C273 — the notice board on the phone (same API as /admin/board). */
export default function AdminBoardScreen(): React.JSX.Element {
  const go = useNavigation().navigate as unknown as (screen: string, params: object) => void;
  const [tab, setTab] = useState<Tab>('PENDING');
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [people, setPeople] = useState<BoardPosterRow[] | null>(null);
  const [why, setWhy] = useState<Record<string, string>>({});
  const [sure, setSure] = useState<number | null>(null);
  const { busy, err, ok, setErr, run } = useAdminAction();
  const persons = tab === 'posters' || tab === 'APPROVED' || tab === 'STOPPED';
  const load = useCallback(async () => {
    try {
      if (persons) setPeople(await api.get<BoardPosterRow[]>(`/admin/board/posters?status=${tab === 'posters' ? 'PENDING' : tab}&perPage=100`));
      else setPosts(await api.get<Post[]>(`/admin/board?status=${tab}&perPage=100`));
    } catch (e) {
      setErr(errText(e, true));
    }
  }, [tab, persons, setErr]);
  useFocusEffect(useCallback(() => void load(), [load]));
  const act = (key: string, path: string, withReason: boolean): void => void run(key, () => api.post(path, withReason ? { reason: (why[key.slice(1)] ?? '').trim() } : {}), 'Done, the person was told.', () => void load());
  const reason = (k: string): React.JSX.Element => <TextField label="Reason (the person sees it)" placeholder="Reason (the person sees it)" value={why[k] ?? ''} onChangeText={(v) => setWhy({ ...why, [k]: v })} />;
  const short = (k: string): boolean => (why[k] ?? '').trim().length < 3;
  const rows = persons ? people : posts;
  return (
    <AdminScreen title="Notice board" err={err} ok={ok} loading={rows === null} onRefresh={load}>
      <View style={styles.row}>
        <Btn label={w.add.SCHEME} onPress={() => go('BoardEdit', { kind: 'SCHEME' })} />
        <Btn label={w.add.JOB} onPress={() => go('BoardEdit', { kind: 'JOB' })} />
      </View>
      <Chips value={tab} options={TABS} onChange={(k) => { setPosts(null); setPeople(null); setTab(k); }} />
      {rows?.length === 0 ? <Empty text="Nothing here." /> : null}
      {persons
        ? people?.map((p) => (
            <Card key={p.id}>
              <Text style={styles.name}>{p.name}</Text>
              <Text style={styles.meta}>{[p.kind === 'CSC' ? `CSC ID ${p.centreNo ?? ''}` : 'Other person', p.villageText, p.phone, `${p.posts} posts`].join(' · ')}</Text>
              {p.about ? <Text style={styles.body}>{p.about}</Text> : null}
              {p.reason ? <Text style={styles.bad}>Reason given: {p.reason}</Text> : null}
              <KycReview path={`/admin/board/papers/${p.userId}`} reviewBase={`/admin/board/papers/${p.userId}`} />
              {p.status !== 'APPROVED' ? <Btn label="Approve" busy={busy === `ac${p.id}`} onPress={() => act(`ac${p.id}`, `/admin/board/posters/${p.id}/approve`, false)} /> : null}
              {p.status === 'APPROVED' || p.status === 'PENDING' ? (
                <>
                  {reason(`c${p.id}`)}
                  <Btn label={p.status === 'APPROVED' ? 'Stop him from posting' : 'Refuse'} tone="danger" disabled={short(`c${p.id}`)} busy={busy === `rc${p.id}`} onPress={() => act(`rc${p.id}`, `/admin/board/posters/${p.id}/${p.status === 'APPROVED' ? 'stop' : 'reject'}`, true)} />
                </>
              ) : null}
            </Card>
          ))
        : posts?.map((p) => (
            <Card key={p.id}>
              {p.photo ? <Image source={{ uri: assetUrl(p.photo.sm) }} accessibilityLabel={p.title} style={styles.photo} /> : null}
              <Text style={styles.name}>{p.title}</Text>
              <Text style={styles.meta}>{[w.name[p.kind], p.part ? w.part[p.part] : null, p.villageText, when(p.createdAt, 'en'), `${p.by ?? ''} ${p.phone}`.trim()].filter(Boolean).join(' · ')}</Text>
              {p.own?.reports ? <Text style={styles.bad}>Said to be wrong: {p.own.reports}</Text> : null}
              {p.own?.reason && p.own.reason !== 'REPORTED' ? <Text style={styles.bad}>Reason given: {p.own.reason}</Text> : null}
              {[p.org, p.body, p.land ? `${p.land.area} ${w.unit[p.land.unit]}, ${p.land.price === null ? 'no price' : landPrice(p.land.price, 'en')}, location right to ${p.land.accuracyM} m` : null, p.lawyer ? `${p.lawyer.enrolNo}, ${p.lawyer.council}\n${p.lawyer.court}; ${p.lawyer.tehsil}, ${p.lawyer.district}\n${p.lawyer.qualification}\n${p.lawyer.practice}` : null]
                .filter(Boolean)
                .map((x) => (
                  <Text key={x} style={styles.body}>{x}</Text>
                ))}
              {p.linkUrl ? <Text style={styles.link} onPress={() => void Linking.openURL(p.linkUrl!)}>{p.linkUrl}</Text> : null}
              {p.land ? <Text style={styles.link} onPress={() => void Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${p.land!.lat},${p.land!.lng}`)}>Open on the map</Text> : null}
              {p.kind === 'LAWYER' ? <KycReview path={`/admin/board/papers/${p.userId}`} reviewBase={`/admin/board/papers/${p.userId}`} /> : null}
              {p.own?.status !== 'LIVE' ? <Btn label={p.own?.reports ? 'It is fine, show it again' : 'Approve and show'} busy={busy === `ap${p.id}`} onPress={() => act(`ap${p.id}`, `/admin/board/${p.id}/approve`, false)} /> : null}
              {p.own?.status !== 'REJECTED' ? (
                <>
                  {reason(`p${p.id}`)}
                  <Btn label="Refuse" tone="secondary" disabled={short(`p${p.id}`)} busy={busy === `rp${p.id}`} onPress={() => act(`rp${p.id}`, `/admin/board/${p.id}/reject`, true)} />
                </>
              ) : null}
              <View style={styles.row}>
                <Btn label="Edit" tone="secondary" onPress={() => go('BoardEdit', { kind: p.kind, id: p.id })} />
                <Btn label={sure === p.id ? 'Remove for good' : 'Remove'} tone="danger" busy={busy === `x${p.id}`} onPress={() => (sure === p.id ? void run(`x${p.id}`, () => api.delete(`/board/posts/${p.id}`), 'Removed.', () => void load()) : setSure(p.id))} />
              </View>
            </Card>
          ))}
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  name: { fontSize: t.md, fontWeight: '700', color: colors.ink },
  meta: { fontSize: t.sm, color: colors.ink3 },
  body: { fontSize: t.md, color: colors.ink2 },
  bad: { fontSize: t.sm, color: colors.danger },
  link: { fontSize: t.md, color: colors.em700, fontWeight: '600', paddingVertical: space[1] },
  photo: { width: 96, height: 96, borderRadius: radius.md },
});
