import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, PermissionsAndroid, Platform, StyleSheet, Text, View } from 'react-native';
import { launchCamera, launchImageLibrary, type CameraOptions } from 'react-native-image-picker';
import type { ListPhotoView } from '@fb/shared-types';
import { photoListDict } from '../i18n/photoList';
import { api, errText } from '../services/api';
import { filePart } from '../services/filePart';
import { readList } from '../services/reader';
import { useAuth } from '../store/auth';
import { useSettings } from '../store/settings';
import { colors, font, radius, space, type as t } from '../theme/tokens';
import { Button } from './Button';

type Shot = { uri: string; name: string; type: string };
const OPTIONS: CameraOptions = { mediaType: 'photo', quality: 0.8, maxWidth: 1800, maxHeight: 1800 };

async function mayUseCamera(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  return (await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA)) === PermissionsAndroid.RESULTS.GRANTED;
}

/**
 * v2 P11e (C170, A46) — photo of a written list. The phone reads it itself and the words go into the list box; only when he
 * asks does the photo go to customer care, whose text opens in the same box.
 */
export function PhotoList({ lang, bulk, openId, onText, onLogin }: { lang: 'hi' | 'en'; bulk: boolean; openId: number | null; onText: (s: string) => void; onLogin: () => void }): React.JSX.Element {
  const d = photoListDict[lang];
  const { status } = useAuth();
  const { photoMinutes, photoDays } = useSettings();
  const signedIn = status === 'authenticated';
  const [mine, setMine] = useState<ListPhotoView[]>([]);
  const [shot, setShot] = useState<Shot | null>(null);
  const [busy, setBusy] = useState<'READ' | 'SEND' | null>(null);
  const [note, setNote] = useState<{ bad: boolean; text: string } | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const load = useCallback((): void => {
    api.get<ListPhotoView[]>('/list-photos/mine').then((r) => alive.current && setMine(r.filter((x) => x.bulk === bulk).slice(0, 3)), () => undefined);
  }, [bulk]);
  const open = (p: ListPhotoView): void => {
    if (!p.text) return setNote({ bad: true, text: p.status === 'NEW' ? d.waiting : d.gone });
    onText(p.text);
    setNote({ bad: false, text: d.opened });
  };
  useEffect(() => {
    if (!signedIn) return;
    load();
    if (openId) api.get<ListPhotoView>(`/list-photos/${openId}`).then((p) => alive.current && open(p), () => alive.current && setNote({ bad: true, text: d.gone }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn, openId]);

  const take = async (camera: boolean): Promise<void> => {
    setNote(null);
    if (camera && !(await mayUseCamera())) return setNote({ bad: true, text: d.denied });
    const r = await (camera ? launchCamera(OPTIONS) : launchImageLibrary({ ...OPTIONS, selectionLimit: 1 })).catch(() => null);
    const a = r?.assets?.[0];
    if (!a?.uri || !alive.current) return;
    setShot({ uri: a.uri, name: a.fileName ?? 'list.jpg', type: a.type ?? 'image/jpeg' });
    setBusy('READ');
    const got = await readList(a.uri);
    if (!alive.current) return;
    setBusy(null);
    if (typeof got === 'string') return setNote({ bad: true, text: got === 'WAIT' ? d.readWait : d.readNone });
    onText(got.text);
    setNote({ bad: false, text: d.readOk });
  };
  const send = async (): Promise<void> => {
    if (!shot) return;
    if (!signedIn) return onLogin();
    setBusy('SEND');
    try {
      const fd = new FormData();
      if (bulk) fd.append('bulk', '1');
      fd.append('photo', (await filePart(shot.uri, shot.name, shot.type)) as Blob);
      await api.upload('/list-photos', fd);
      if (!alive.current) return;
      setShot(null);
      setNote({ bad: false, text: d.sent });
      load();
    } catch (e) {
      if (alive.current) setNote({ bad: true, text: errText(e, lang === 'en') });
    } finally {
      if (alive.current) setBusy(null);
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.h}>{d.title}</Text>
      {mine.map((p) => (
        <View key={p.id} style={styles.row}>
          <Text style={styles.rowText}>
            {p.status === 'NEW' ? `${d.waiting}…` : p.status === 'READY' && p.text ? d.ready : d.closed}
            {p.status === 'CLOSED' && p.reason ? ` — ${p.reason}` : ''}
          </Text>
          {p.status === 'READY' && p.text ? <Button label={d.open} variant="secondary" fullWidth={false} onPress={() => open(p)} /> : null}
        </View>
      ))}
      <Text style={styles.text}>{d.tip}</Text>
      <Button label={d.camera} variant="secondary" size="lg" disabled={busy !== null} onPress={() => void take(true)} />
      <Button label={d.gallery} variant="ghost" disabled={busy !== null} onPress={() => void take(false)} />
      {busy ? (
        <View style={styles.row} accessibilityLiveRegion="polite">
          <ActivityIndicator color={colors.em700} />
          <Text style={styles.rowText}>{busy === 'READ' ? d.reading : d.sending}</Text>
        </View>
      ) : null}
      {note ? <Text accessibilityLiveRegion="polite" style={note.bad ? styles.bad : styles.good}>{note.text}</Text> : null}
      {shot && !busy ? (
        <>
          <Button label={!signedIn ? d.login : note?.bad ? d.send : d.sendAnyway} variant={note?.bad ? 'primary' : 'ghost'} onPress={() => void send()} />
          <Text style={styles.text}>{d.how(photoMinutes)}</Text>
        </>
      ) : null}
      <Text style={styles.small}>{d.keep(photoDays)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: space[2], backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, padding: space[3] },
  h: { fontSize: t.md, fontFamily: font.bodySemi, color: colors.ink },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 48 },
  rowText: { flex: 1, fontSize: t.base, color: colors.ink },
  text: { fontSize: t.base, color: colors.ink2 },
  small: { fontSize: t.sm, color: colors.ink3 },
  good: { fontSize: t.base, fontFamily: font.bodySemi, color: colors.em700 },
  bad: { fontSize: t.base, fontFamily: font.bodySemi, color: colors.danger },
});
