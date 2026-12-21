import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { launchImageLibrary } from 'react-native-image-picker';
import type { KycDocKind, KycDocument } from '@fb/shared-types';
import { api, errText } from '../services/api';
import { filePart } from '../services/filePart';
import { shopKycDict } from '../i18n/shopKyc';
import { colors, font, radius, space, type as t } from '../theme/tokens';
import { Button } from './Button';

const KINDS: KycDocKind[] = ['SHOP_PHOTO', 'GST', 'FSSAI', 'BANK_PROOF', 'PAN', 'LICENCE', 'OTHER'];

/**
 * v2 P7c-2 (C148) — a partner's KYC photos from the phone. The system photo picker (no storage permission on
 * Android 13+); the server sniffs, re-encodes and keeps them private. Same list + status as the website.
 */
export function KycDocs({ lang }: { lang: 'hi' | 'en' }): React.JSX.Element {
  const k = shopKycDict[lang];
  const [docs, setDocs] = useState<KycDocument[] | null>(null);
  const [kind, setKind] = useState<KycDocKind>('SHOP_PHOTO');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => {
    api.get<KycDocument[]>('/partners/documents').then(setDocs).catch(() => setDocs([]));
  }, []);
  useEffect(load, [load]);

  const pick = async (): Promise<void> => {
    setErr(null);
    setMsg(null);
    const r = await launchImageLibrary({ mediaType: 'photo', quality: 0.8, maxWidth: 2000, maxHeight: 2000, selectionLimit: 1 });
    const a = r.assets?.[0];
    if (r.didCancel || !a?.uri) return;
    if ((a.fileSize ?? 0) > 5 * 1024 * 1024) return setErr('5 MB');
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('kind', kind);
      fd.append('file', (await filePart(a.uri, a.fileName ?? 'photo.jpg', a.type ?? 'image/jpeg')) as Blob);
      await api.upload('/partners/documents', fd);
      setMsg(k.docSent);
      load();
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.h}>{k.docsTitle}</Text>
      <Text style={styles.help}>{k.docsHelp}</Text>
      <View style={styles.kinds}>
        {KINDS.map((x) => (
          <Pressable key={x} accessibilityRole="radio" accessibilityState={{ selected: kind === x }} onPress={() => setKind(x)} style={[styles.kind, kind === x && styles.kindOn]}>
            <Text style={[styles.kindText, kind === x && styles.kindTextOn]}>{k.kinds[x]}</Text>
          </Pressable>
        ))}
      </View>
      <Button label={k.docUpload} variant="secondary" loading={busy} onPress={() => void pick()} />
      {err ? <Text style={styles.err}>{err}</Text> : null}
      {msg ? <Text style={styles.ok}>{msg}</Text> : null}
      {docs && docs.length === 0 ? <Text style={styles.help}>{k.noDocs}</Text> : null}
      {(docs ?? []).map((d) => (
        <View key={d.id} style={styles.row}>
          <Text style={[styles.body, { flex: 1 }]}>{k.kinds[d.kind]}</Text>
          <Text style={[styles.help, d.status === 'REJECTED' && { color: colors.danger }, d.status === 'ACCEPTED' && { color: colors.ok }]}>{k.docStatus[d.status]}</Text>
          {d.reviewNote ? <Text style={[styles.help, { width: '100%' }]}>{d.reviewNote}</Text> : null}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: space[2], borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, padding: space[3], backgroundColor: colors.card },
  h: { fontFamily: font.bodySemi, fontSize: t.lg, color: colors.ink },
  help: { fontSize: t.sm, color: colors.ink3 },
  body: { fontSize: t.body, color: colors.ink },
  err: { fontSize: t.body, color: colors.danger },
  ok: { fontSize: t.body, color: colors.ok },
  kinds: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  kind: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space[3], borderRadius: radius.full, borderWidth: 1, borderColor: colors.line },
  kindOn: { backgroundColor: colors.g700, borderColor: colors.g700 },
  kindText: { fontSize: t.sm, color: colors.ink2 },
  kindTextOn: { color: '#FFFFFF', fontFamily: font.bodySemi },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2], borderTopWidth: 1, borderTopColor: colors.line, paddingTop: space[2] },
});
