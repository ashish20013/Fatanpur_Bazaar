import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { launchImageLibrary } from 'react-native-image-picker';
import { KYC_WITH_NUMBER, kycNumberError, type KycDocKind, type KycDocument } from '@fb/shared-types';
import { api, errText } from '../services/api';
import { filePart } from '../services/filePart';
import { shopKycDict } from '../i18n/shopKyc';
import { colors, font, radius, space, type as t } from '../theme/tokens';
import { Button } from './Button';

const SHOP: KycDocKind[] = ['SHOP_PHOTO', 'GST', 'FSSAI', 'BANK_PROOF', 'PAN', 'LICENCE', 'OTHER'];

/**
 * v2 P7c-2 (C148) — a partner's KYC photos from the phone. The system photo picker (no storage permission on
 * Android 13+); the server sniffs, re-encodes and keeps them private. Same list + status as the website.
 */
export function KycDocs({ lang, kinds = SHOP, all = false }: { lang: 'hi' | 'en'; kinds?: KycDocKind[]; all?: boolean }): React.JSX.Element {
  const k = shopKycDict[lang];
  const [docs, setDocs] = useState<KycDocument[] | null>(null);
  const [kind, setKind] = useState<KycDocKind>(kinds[0]!);
  const [no, setNo] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => {
    api.get<KycDocument[]>('/partners/documents').then(setDocs).catch(() => setDocs([]));
  }, []);
  useEffect(load, [load]);
  // `all`: every one of these papers is needed → say what is left and move to the next by itself
  const left = all && docs ? kinds.filter((x) => !docs.some((d) => d.kind === x && d.status !== 'REJECTED')) : [];
  const next = left[0];
  useEffect(() => {
    if (next) setKind(next);
  }, [next]);

  const pick = async (): Promise<void> => {
    setErr(null);
    setMsg(null);
    const wrong = kycNumberError(kind, no);
    if (wrong) return setErr(lang === 'hi' ? wrong.hi : wrong.en);
    const r = await launchImageLibrary({ mediaType: 'photo', quality: 0.8, maxWidth: 2000, maxHeight: 2000, selectionLimit: 1 });
    const a = r.assets?.[0];
    if (r.didCancel || !a?.uri) return;
    if ((a.fileSize ?? 0) > 5 * 1024 * 1024) return setErr('5 MB');
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('kind', kind);
      fd.append('docNo', no);
      fd.append('file', (await filePart(a.uri, a.fileName ?? 'photo.jpg', a.type ?? 'image/jpeg')) as Blob);
      await api.upload('/partners/documents', fd);
      setMsg(k.docSent);
      setNo('');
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
      {kinds.includes('BAR_ID') ? null : <Text style={styles.help}>{kinds.includes('AADHAAR') ? k.docsHelpWorker : k.docsHelp}</Text>}
      {all && docs ? <Text style={left.length ? styles.body : styles.ok}>{left.length ? k.docLeft(left.map((x) => k.kinds[x]).join(', ')) : k.docAll}</Text> : null}
      <View style={styles.kinds}>
        {kinds.map((x) => (
          <Pressable key={x} accessibilityRole="radio" accessibilityState={{ selected: kind === x }} onPress={() => { setKind(x); setNo(''); }} style={[styles.kind, kind === x && styles.kindOn]}>
            <Text style={[styles.kindText, kind === x && styles.kindTextOn]}>{k.kinds[x]}</Text>
          </Pressable>
        ))}
      </View>
      {KYC_WITH_NUMBER.includes(kind) ? (
        <>
          <Text style={styles.body}>{kind === 'AADHAAR' ? k.docNoAadhaar : k.docNo}</Text>
          <TextInput style={styles.input} value={no} onChangeText={setNo} maxLength={kind === 'AADHAAR' ? 4 : 40} keyboardType={kind === 'AADHAAR' ? 'number-pad' : 'default'} autoCapitalize="characters" accessibilityLabel={kind === 'AADHAAR' ? k.docNoAadhaar : k.docNo} />
        </>
      ) : null}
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
  input: { minHeight: 48, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.md, paddingHorizontal: space[3], fontSize: t.body, color: colors.ink, backgroundColor: colors.card },
  kinds: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  kind: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space[3], borderRadius: radius.md, borderWidth: 1, borderColor: colors.line },
  kindOn: { backgroundColor: colors.g700, borderColor: colors.g700 },
  kindText: { fontSize: t.sm, color: colors.ink2 },
  kindTextOn: { color: '#FFFFFF', fontFamily: font.bodySemi },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2], borderTopWidth: 1, borderTopColor: colors.line, paddingTop: space[2] },
});
