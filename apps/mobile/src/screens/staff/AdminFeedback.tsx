import React, { useCallback, useEffect, useState } from 'react';
import { Image, Linking, StyleSheet, Text, TextInput, View } from 'react-native';
import { youtubeWatchUrl } from '@fb/shared-types';
import { assetUrl } from '../../config';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Btn, Card, Pill } from '../../components/admin/AdminKit';
import { type as t, colors, radius, space } from '../../theme/tokens';

type PhotoRow = { id: number; subject: string; name: string; url: string; by: string | null };
type VideoRow = { id: number; subject: string; name: string; youtubeId: string; by: string | null };
type ReviewRow = { id: number; source: 'SERVICE' | 'PRODUCT'; subject: string; about: string | null; what: string | null; rating: number; comment: string | null; shown: boolean; waiting: boolean; by: string | null };
const TABS = [
  ['PHOTOS', 1, 'Photos to check'],
  ['PHOTOS', 0, 'Photos shown'],
  ['VIDEOS', 1, 'Videos to check'],
  ['VIDEOS', 0, 'Videos shown'],
  ['REVIEWS', 1, 'Reviews to check'],
  ['REVIEWS', 0, 'All reviews'],
] as const;
const WHAT: Record<string, string> = { WORK_AD: 'Worker’s job', CARE_SERVICE: 'Test / hospital service', SELLER: 'Shop, store or centre', DOCTOR: 'Doctor', LISTING: 'School / coaching / library', VEHICLE: 'Vehicle', OFFER: 'Shop’s item', MED_ITEM: 'Medicine', WORKER: 'Worker', RIDER: 'Rider', PRODUCT: 'Product', ORDER: 'Order' };

/** C234, C235 — photos before customers see them, and every review (same API as the website /admin/feedback). */
export default function AdminFeedbackScreen(): React.JSX.Element {
  const [tab, setTab] = useState(0);
  const [what, waiting] = TABS[tab]!;
  const [rows, setRows] = useState<(PhotoRow | VideoRow | ReviewRow)[] | null>(null);
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(false);
  const [why, setWhy] = useState<Record<number, string>>({});
  const { busy, err, ok, setErr, run } = useAdminAction();
  const load = useCallback(
    async (p = 1) => {
      try {
        const r = await api.paged<PhotoRow | VideoRow | ReviewRow>('/admin/feedback', { what, waiting, page: p });
        setRows((old) => (p === 1 || !old ? r.items : [...old, ...r.items]));
        setMore(r.meta.hasMore);
        setPage(p);
      } catch (e) {
        setErr(errText(e, true));
        setRows((old) => old ?? []);
      }
    },
    [what, waiting, setErr],
  );
  useEffect(() => {
    setRows(null);
    void load();
  }, [load]);
  const again = (): void => void load();
  const show = (r: ReviewRow, on: boolean): void => void run(`${r.source}${r.id}`, () => (r.source === 'PRODUCT' ? api.patch(`/admin/reviews/${r.id}`, { approve: on }) : api.post(`/admin/feedback/reviews/${r.id}`, { show: on })), 'Saved', again);
  return (
    <AdminScreen title="Photos, videos and reviews" err={err} ok={ok} loading={rows === null} onRefresh={() => load()}>
      <View style={styles.row}>
        {TABS.map(([, , label], i) => (
          <Btn key={label} label={label} tone={tab === i ? 'primary' : 'secondary'} onPress={() => setTab(i)} />
        ))}
      </View>
      {rows?.length === 0 ? <Text style={styles.help}>Nothing here.</Text> : null}
      {(rows ?? []).map((x) =>
        'url' in x || 'youtubeId' in x ? (
          <Card key={`p${x.id}`}>
            {'url' in x ? <Image source={{ uri: assetUrl(x.url) }} accessibilityLabel={x.name} style={styles.photo} /> : <Btn label="Watch the video" tone="secondary" onPress={() => void Linking.openURL(youtubeWatchUrl(x.youtubeId)).catch(() => undefined)} />}
            <Text style={styles.h}>{x.name}</Text>
            <Text style={styles.help}>{[WHAT[x.subject] ?? x.subject, x.by].filter(Boolean).join(' · ')}</Text>
            <TextInput accessibilityLabel={`Reason: ${x.name}`} placeholder="Reason, if you refuse it" placeholderTextColor={colors.ink3} maxLength={200} value={why[x.id] ?? ''} onChangeText={(v) => setWhy((w) => ({ ...w, [x.id]: v }))} style={styles.input} />
            <View style={styles.row}>
              {waiting ? <Btn label="Show it" busy={busy === `p${x.id}`} onPress={() => void run(`p${x.id}`, () => api.post(`/admin/feedback/${'url' in x ? 'photos' : 'videos'}/${x.id}`, { ok: true }), 'Customers see it now', again)} /> : null}
              <Btn label={waiting ? 'Refuse' : 'Take down'} tone="secondary" disabled={(why[x.id] ?? '').trim().length < 3} busy={busy === `x${x.id}`} onPress={() => void run(`x${x.id}`, () => api.post(`/admin/feedback/${'url' in x ? 'photos' : 'videos'}/${x.id}`, { ok: false, reason: why[x.id]!.trim() }), 'Told the owner', again)} />
            </View>
          </Card>
        ) : (
          <Card key={`${x.source}${x.id}`}>
            <View style={styles.row}>
              <Text style={{ color: colors.au700, fontSize: t.md }} accessibilityLabel={`${x.rating} of 5`}>{'★'.repeat(x.rating)}</Text>
              <Text style={[styles.h, { flex: 1 }]}>{x.about ?? x.what ?? WHAT[x.subject] ?? x.subject}</Text>
              {x.waiting ? <Pill text="waiting" tone="warn" /> : x.shown ? null : <Pill text="hidden" />}
            </View>
            {x.comment ? <Text style={styles.body}>{x.comment}</Text> : null}
            <Text style={styles.help}>{[WHAT[x.source === 'PRODUCT' ? 'PRODUCT' : x.subject], x.about ? x.what : null, x.by].filter(Boolean).join(' · ')}</Text>
            <View style={styles.row}>
              {x.shown ? null : <Btn label="Show" busy={busy === `${x.source}${x.id}`} onPress={() => show(x, true)} />}
              {x.shown || x.waiting ? <Btn label="Hide" tone="secondary" busy={busy === `${x.source}${x.id}`} onPress={() => show(x, false)} /> : null}
            </View>
          </Card>
        ),
      )}
      {more ? <Btn label="More" tone="secondary" onPress={() => void load(page + 1)} /> : null}
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] },
  h: { fontSize: t.lg, fontWeight: '700', color: colors.ink },
  body: { fontSize: t.body, color: colors.ink },
  help: { fontSize: t.sm, color: colors.ink3 },
  input: { minHeight: 48, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.md, paddingHorizontal: space[3], fontSize: t.md, color: colors.ink, backgroundColor: colors.card },
  photo: { width: '100%', aspectRatio: 1, borderRadius: radius.md, backgroundColor: colors.paper2 },
});
