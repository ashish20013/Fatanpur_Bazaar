import React, { useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, Text, View } from 'react-native';
import { launchImageLibrary, type Asset } from 'react-native-image-picker';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { addDays, BOARD_PATH, boardBody, boardDraft, boardFields, boardMissing, checkImage, needsPoster, type BoardField, type BoardPost, type BoardRights, type VillageOption } from '@fb/shared-types';
import { kit, Picks, useBoard } from '../../components/board/kit';
import { Button } from '../../components/Button';
import { DayPicker, istDay, longDay } from '../../components/DayPicker';
import { ErrorState } from '../../components/EmptyState';
import { Input } from '../../components/Input';
import { ListRowSkeleton } from '../../components/Skeleton';
import { assetUrl } from '../../config';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { filePart } from '../../services/filePart';
import { requestLocationPermission } from '../../services/location';
import { acquireFix, registerFix } from '../../services/pin';
import { useAuth } from '../../store/auth';
import { radius, space } from '../../theme/tokens';

/** The server wants 100 m or better and a reading of the last 15 minutes. */
const STANDING = { readings: 6, timeoutMs: 25_000, maxAgeMs: 30_000, thresholdM: 100 };

/** C273 — write a post or change one, in the customer's app and in the admin's panel. The questions come from shared-types, the same as on the website. */
export default function BoardEditScreen(): React.JSX.Element {
  const { kind, id } = useRoute<RouteProp<CustomerStackParamList, 'BoardEdit'>>().params;
  const nav = useNavigation();
  const go = nav as unknown as { replace: (screen: string, params?: object) => void; goBack: () => void };
  const { L, w } = useBoard();
  const { user } = useAuth();
  const staff = user?.role === 'ADMIN' || user?.role === 'SUPERVISOR';
  const [post, setPost] = useState<BoardPost | null>(null);
  const [ready, setReady] = useState(false);
  const [villages, setVillages] = useState<VillageOption[]>([]);
  const [d, setD] = useState(() => boardDraft(kind));
  const [photo, setPhoto] = useState<Asset | null>(null);
  const [fix, setFix] = useState<{ id: number; m: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [openDay, setOpenDay] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const load = async (): Promise<void> => {
    setFailed(null);
    try {
      const [v, rights, mine, one] = await Promise.all([
        api.get<{ villages: VillageOption[] }>('/service-area/villages'),
        api.get<BoardRights>('/board/rights'),
        kind === 'LAWYER' && !id ? api.get<BoardPost[]>('/board/mine') : [],
        id ? api.get<BoardPost>(`/board/posts/${id}`) : null,
      ]);
      if (needsPoster(kind) && !rights.canPost.includes(kind)) return go.replace('Csc');
      const p = one ?? mine.find((x) => x.kind === kind) ?? null; // a lawyer has one entry
      setVillages(v.villages ?? []);
      setPost(p);
      if (p) setD(boardDraft(kind, p));
      setReady(true);
    } catch (e) {
      setFailed(errText(e));
    }
  };
  useEffect(() => {
    nav.setOptions({ title: id ? `${w.edit}: ${w.name[kind]}` : w.add[kind] });
    if (!user) return go.replace('Phone', { then: { name: 'BoardEdit', params: { kind, id } } });
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opening
  }, []);
  if (failed) return <ErrorState message={failed} onRetry={() => void load()} />;
  if (!ready) return <ListRowSkeleton />;

  const fields = boardFields(kind, w, d, Boolean(post));
  const set = (k: string, v: string): void => {
    setErr(null);
    setD((x) => ({ ...x, [k]: v }));
  };
  const stand = async (): Promise<void> => {
    setErr(null);
    setLocating(true);
    try {
      if (!(await requestLocationPermission(w.standHere))) return setErr(w.placeDenied);
      const r = await acquireFix(STANDING);
      const fixId = r.ok ? await registerFix(r.reading, 'OTHER') : null;
      if (r.ok && fixId) setFix({ id: fixId, m: r.reading.accuracyM });
      else setErr(!r.ok && r.reason === 'DENIED' ? w.placeDenied : w.placeBad);
    } finally {
      setLocating(false);
    }
  };
  const pick = async (): Promise<void> => {
    const r = await launchImageLibrary({ mediaType: 'photo', quality: 0.8, maxWidth: 2000, maxHeight: 2000, selectionLimit: 1 });
    const a = r.assets?.[0];
    if (r.didCancel || !a?.uri) return;
    const bad = a.width && a.height ? checkImage('board', { bytes: a.fileSize ?? 0, width: a.width, height: a.height }) : null;
    if (bad) return setErr(bad[L]);
    setErr(null);
    setPhoto(a);
  };
  const dropPhoto = async (): Promise<void> => {
    setPhoto(null);
    if (!post?.photo) return;
    try {
      setPost(await api.delete<BoardPost>(`/board/posts/${post.id}/photo`));
    } catch (e) {
      setErr(errText(e));
    }
  };
  const send = async (): Promise<void> => {
    const missing = boardMissing(fields, d);
    if (missing) return setErr(w.fill(missing.label));
    if (kind === 'LAND' && !post && !fix) return setErr(w.standHere);
    setBusy(true);
    setErr(null);
    let saved = post;
    try {
      const body = { ...boardBody(fields, d), ...(fix && !post ? { deviceFixId: fix.id } : {}) };
      saved = post ? await api.patch<BoardPost>(`/board/posts/${post.id}`, body) : await api.post<BoardPost>(`/board/${BOARD_PATH[kind]}`, body);
      setPost(saved); // if the photo now fails, the next press changes this one instead of posting twice
      if (photo?.uri) {
        const fd = new FormData();
        fd.append('photo', (await filePart(photo.uri, photo.fileName ?? 'photo.jpg', photo.type ?? 'image/jpeg')) as Blob);
        saved = await api.upload<BoardPost>(`/board/posts/${saved.id}/photo`, fd);
      }
      if (staff) go.goBack();
      else go.replace('MyPosts', { done: saved.own?.status === 'PENDING' ? 'wait' : 'live' });
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const one = (f: BoardField): React.ReactNode => {
    const label = f.needed ? f.label : `${f.label} (${w.optional})`;
    if (f.kind === 'choice')
      return (
        <View key={f.key} style={{ gap: space[1] }}>
          <Text style={kit.h2}>{f.label}</Text>
          <Picks value={d[f.key] || null} all={f.options!.map((o) => o.value)} label={Object.fromEntries(f.options!.map((o) => [o.value, o.label]))} onPick={(v) => set(f.key, v ?? '')} />
        </View>
      );
    if (f.kind === 'village')
      return (
        <View key={f.key} style={{ gap: space[2] }}>
          <Text style={kit.h2}>{f.label}</Text>
          <Picks value={d.villageId || null} all={villages.map((v) => String(v.id))} label={Object.fromEntries(villages.map((v) => [String(v.id), L === 'hi' ? (v.nameHi ?? v.name) : v.name]))} onPick={(v) => set('villageId', d.villageId === v ? '' : (v ?? ''))} />
          {d.villageId ? null : <Input label={w.otherVillage} value={d.villageText ?? ''} maxLength={120} onChangeText={(v) => set('villageText', v)} />}
        </View>
      );
    if (f.kind === 'day') {
      const v = d[f.key] ?? '';
      return (
        <View key={f.key} style={{ gap: space[1] }}>
          <Text style={kit.h2}>{label}</Text>
          <View style={kit.wrapRow}>
            <Pressable accessibilityRole="button" accessibilityLabel={`${f.label}: ${v ? longDay(v, L) : '—'}`} onPress={() => setOpenDay(openDay === f.key ? null : f.key)} style={kit.chip}>
              <Text style={kit.chipText}>{v ? longDay(v, L) : L === 'hi' ? 'तारीख़ चुनें' : 'Choose the date'}</Text>
            </Pressable>
            {v && !f.needed ? <Button label={w.remove} variant="ghost" size="sm" fullWidth={false} onPress={() => set(f.key, '')} /> : null}
          </View>
          {openDay === f.key ? (
            <DayPicker value={v} min={post ? addDays(istDay(), -730) : istDay()} start={istDay()} lang={L} onChange={(x) => { set(f.key, x); setOpenDay(null); }} />
          ) : null}
        </View>
      );
    }
    return (
      <Input key={f.key} label={label} value={d[f.key] ?? ''} placeholder={f.hint} maxLength={f.max} multiline={f.kind === 'long'} keyboardType={f.kind === 'number' ? 'decimal-pad' : f.kind === 'link' ? 'url' : 'default'} onChangeText={(v) => set(f.key, f.kind === 'number' ? v.replace(/[^\d.]/g, '') : v)} />
    );
  };
  const preview = photo?.uri ?? (post?.photo ? assetUrl(post.photo.sm) : null);
  return (
    <ScrollView contentContainerStyle={kit.screen} keyboardShouldPersistTaps="handled">
      {kind === 'LAND' && !post ? (
        <View style={kit.card}>
          <Text style={kit.body}>{w.standHere}</Text>
          <Button label={locating ? w.takingPlace : w.takePlace} variant={fix ? 'secondary' : 'primary'} loading={locating} onPress={() => void stand()} />
          {fix ? <Text style={kit.good}>{w.placeTaken(fix.m)}</Text> : null}
        </View>
      ) : null}
      {fields.map(one)}
      {needsPoster(kind) ? null : (
        <View style={{ gap: space[2] }}>
          <Text style={kit.h2}>
            {w.photo} ({w.optional})
          </Text>
          <View style={kit.wrapRow}>
            {preview ? <Image source={{ uri: preview }} accessibilityLabel={w.photo} style={{ width: 80, height: 80, borderRadius: radius.md }} /> : null}
            <Button label={preview ? w.photoChange : w.photo} variant="secondary" size="sm" fullWidth={false} onPress={() => void pick()} />
            {preview ? <Button label={w.photoRemove} variant="ghost" size="sm" fullWidth={false} onPress={() => void dropPhoto()} /> : null}
          </View>
          <Text style={kit.small}>{w.photoHint}</Text>
        </View>
      )}
      {err ? <Text accessibilityRole="alert" style={kit.bad}>{err}</Text> : null}
      <Button label={post ? w.save : w.send} loading={busy} disabled={locating} onPress={() => void send()} />
    </ScrollView>
  );
}
