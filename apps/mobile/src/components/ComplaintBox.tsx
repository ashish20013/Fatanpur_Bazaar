import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { launchImageLibrary } from 'react-native-image-picker';
import type { ComplaintReason, ComplaintWindow, OrderItemView } from '@fb/shared-types';
import { api, errText } from '../services/api';
import { filePart } from '../services/filePart';
import { complaintDict } from '../i18n/complaint';
import { colors, font, radius, space, type as t } from '../theme/tokens';
import { Button } from './Button';
import { Input } from './Input';

const REASONS: ComplaintReason[] = ['DAMAGED', 'WRONG_ITEM', 'MISSING', 'QUALITY', 'OTHER'];

/** v2 P8a (A42) — "शिकायत करें" inside the server's window (photo required); afterwards its outcome. */
export function ComplaintBox({ lang, orderNumber, items, policy }: { lang: 'hi' | 'en'; orderNumber: string; items: OrderItemView[]; policy: string }): React.JSX.Element | null {
  const k = complaintDict[lang];
  const [w, setW] = useState<ComplaintWindow | null>(null);
  const [pick, setPick] = useState<Record<number, number>>({});
  const [reason, setReason] = useState<ComplaintReason>('DAMAGED');
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<{ uri: string; name: string; type: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => {
    api.get<ComplaintWindow>(`/orders/${encodeURIComponent(orderNumber)}/complaint`).then(setW).catch(() => setW(null));
  }, [orderNumber]);
  useEffect(load, [load]);
  if (!w) return null;

  if (w.complaint) {
    const c = w.complaint;
    return (
      <View style={styles.card}>
        <Text style={styles.h}>
          {k.yourComplaint}: {k.reasons[c.reason]} · {k.status[c.status]}
        </Text>
        <Text style={styles.body}>{c.items.map((i) => `${i.name} × ${i.quantity}`).join(', ')}</Text>
        {c.status === 'REFUNDED' && c.refundAmount ? <Text style={styles.ok}>{k.refunded(c.refundAmount)}</Text> : null}
        {c.resolutionNote ? <Text style={styles.help}>{c.resolutionNote}</Text> : null}
      </View>
    );
  }
  const open = w.open && w.closesAt !== null && new Date(w.closesAt).getTime() > Date.now();
  if (!open) return w.closesAt ? <Text style={styles.help}>{k.closed}</Text> : null;

  const choose = async (): Promise<void> => {
    const r = await launchImageLibrary({ mediaType: 'photo', quality: 0.8, maxWidth: 1600, maxHeight: 1600, selectionLimit: 1 });
    const a = r.assets?.[0];
    if (!r.didCancel && a?.uri) setPhoto({ uri: a.uri, name: a.fileName ?? 'photo.jpg', type: a.type ?? 'image/jpeg' });
  };
  const send = async (): Promise<void> => {
    setErr(null);
    const chosen = Object.entries(pick).filter(([, q]) => q > 0).map(([id, q]) => ({ orderItemId: Number(id), quantity: q }));
    if (!chosen.length) return setErr(k.pickItem);
    if (!photo) return setErr(k.photoNeed);
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('data', JSON.stringify({ reason, note: note.trim() || undefined, items: chosen }));
      fd.append('photo', (await filePart(photo.uri, photo.name, photo.type)) as Blob);
      await api.upload(`/orders/${encodeURIComponent(orderNumber)}/complaint`, fd);
      load();
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const closes = new Date(w.closesAt!).toLocaleTimeString(lang === 'hi' ? 'hi-IN' : 'en-IN', { hour: 'numeric', minute: '2-digit' });
  return (
    <View style={styles.card}>
      <Text style={styles.h}>{k.title}</Text>
      <Text style={styles.warn}>{k.open(closes)}</Text>
      {policy ? <Text style={styles.help}>{policy}</Text> : null}
      <Text style={styles.label}>{k.which}</Text>
      {items
        .filter((i) => !i.isRemoved)
        .map((i) => {
          const have = Math.round(Number(i.finalQuantity ?? i.quantity));
          const q = pick[i.id] ?? 0;
          return (
            <Pressable key={i.id} accessibilityRole="checkbox" accessibilityState={{ checked: q > 0 }} onPress={() => setPick((p) => ({ ...p, [i.id]: q > 0 ? 0 : have }))} style={[styles.choice, q > 0 && styles.choiceOn]}>
              <Text style={styles.body}>
                {q > 0 ? '☑' : '☐'} {(lang === 'hi' && i.nameHi) || i.name} × {have}
              </Text>
            </Pressable>
          );
        })}
      <Text style={styles.label}>{k.reason}</Text>
      <View style={styles.wrap}>
        {REASONS.map((r) => (
          <Pressable key={r} accessibilityRole="radio" accessibilityState={{ selected: reason === r }} onPress={() => setReason(r)} style={[styles.pill, reason === r && styles.pillOn]}>
            <Text style={[styles.pillText, reason === r && styles.pillTextOn]}>{k.reasons[r]}</Text>
          </Pressable>
        ))}
      </View>
      <Input label={k.note} value={note} onChangeText={setNote} maxLength={500} multiline />
      <Button variant="secondary" label={photo ? k.photoOk : k.photo} onPress={() => void choose()} />
      {err ? <Text style={styles.err}>{err}</Text> : null}
      <Button label={k.send} loading={busy} onPress={() => void send()} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: space[2], borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, padding: space[3], backgroundColor: colors.card, marginTop: space[3] },
  h: { fontFamily: font.bodySemi, fontSize: t.lg, color: colors.ink },
  label: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ink },
  body: { fontSize: t.body, color: colors.ink },
  help: { fontSize: t.sm, color: colors.ink3 },
  warn: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.au700 },
  ok: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ok },
  err: { fontSize: t.body, color: colors.danger },
  choice: { minHeight: 48, justifyContent: 'center', paddingHorizontal: space[3], borderRadius: radius.md, borderWidth: 1, borderColor: colors.line },
  choiceOn: { borderColor: colors.g700, backgroundColor: colors.em50 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  pill: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space[3], borderRadius: radius.full, borderWidth: 1, borderColor: colors.line },
  pillOn: { backgroundColor: colors.g700, borderColor: colors.g700 },
  pillText: { fontSize: t.sm, color: colors.ink2 },
  pillTextOn: { color: '#FFFFFF', fontFamily: font.bodySemi },
});
