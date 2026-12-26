import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { ReturnReason } from '@fb/shared-types';
import { api, errText } from '../services/api';
import { complaintDict } from '../i18n/complaint';
import { colors, font, radius, space, type as t } from '../theme/tokens';
import { Button } from './Button';

const REASONS: ReturnReason[] = ['DAMAGED', 'WRONG_ITEM', 'NOT_WANTED', 'QUALITY'];

/** v2 P8a (A42) — rider, at the door before the OTP: items the customer hands back; the bill goes down. */
export function DoorReturn({ lang, assignmentId, items, onDone }: { lang: 'hi' | 'en'; assignmentId: number; items: { itemId?: number; name: string; quantity: string; unit: string }[]; onDone: () => void }): React.JSX.Element | null {
  const k = complaintDict[lang];
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState<Record<number, number>>({});
  const [reason, setReason] = useState<ReturnReason>('DAMAGED');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const rows = items.filter((i) => i.itemId);
  if (!rows.length) return null;
  if (!open) return <Button variant="secondary" label={k.doorTitle} onPress={() => setOpen(true)} />;
  const send = async (): Promise<void> => {
    const chosen = Object.entries(pick).filter(([, q]) => q > 0).map(([id, q]) => ({ itemId: Number(id), quantity: q }));
    if (!chosen.length) return setErr(k.pickItem);
    setBusy(true);
    setErr(null);
    try {
      const r = await api.post<{ finalGrandTotal?: string }>(`/delivery/assignments/${assignmentId}/return-items`, { items: chosen, reason });
      setMsg(k.doorDone(r.finalGrandTotal ?? ''));
      setPick({});
      onDone();
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.card}>
      <Text style={styles.h}>{k.doorTitle}</Text>
      <Text style={styles.help}>{k.doorHelp}</Text>
      {rows.map((i) => {
        const have = Math.round(Number(i.quantity));
        const q = pick[i.itemId!] ?? 0;
        return (
          <View key={i.itemId} style={styles.row}>
            <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: q > 0 }} onPress={() => setPick((p) => ({ ...p, [i.itemId!]: q > 0 ? 0 : 1 }))} style={[styles.choice, q > 0 && styles.choiceOn]}>
              <Text style={styles.body}>
                {q > 0 ? '☑' : '☐'} {i.name} — {i.unit} × {i.quantity}
              </Text>
            </Pressable>
            {q > 0 && have > 1 ? (
              <View style={styles.stepper}>
                <Button variant="secondary" label="−" onPress={() => setPick((p) => ({ ...p, [i.itemId!]: Math.max(1, q - 1) }))} />
                <Text style={styles.qty}>{q}</Text>
                <Button variant="secondary" label="+" onPress={() => setPick((p) => ({ ...p, [i.itemId!]: Math.min(have, q + 1) }))} />
              </View>
            ) : null}
          </View>
        );
      })}
      <View style={styles.wrap}>
        {REASONS.map((r) => (
          <Pressable key={r} accessibilityRole="radio" accessibilityState={{ selected: reason === r }} onPress={() => setReason(r)} style={[styles.pill, reason === r && styles.pillOn]}>
            <Text style={[styles.pillText, reason === r && styles.pillTextOn]}>{k.doorReasons[r]}</Text>
          </Pressable>
        ))}
      </View>
      {err ? <Text style={styles.err}>{err}</Text> : null}
      {msg ? <Text style={styles.ok}>{msg}</Text> : null}
      <Button label={k.doorSend} loading={busy} onPress={() => void send()} />
      <Button variant="ghost" label={k.cancel} onPress={() => setOpen(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: space[2], borderWidth: 1, borderColor: colors.au300, borderRadius: radius.lg, padding: space[3], backgroundColor: colors.au50, marginBottom: space[3] },
  h: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ink },
  help: { fontSize: t.sm, color: colors.ink2 },
  body: { fontSize: t.body, color: colors.ink },
  ok: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ok },
  err: { fontSize: t.body, color: colors.danger },
  row: { gap: space[1] },
  choice: { minHeight: 48, justifyContent: 'center', paddingHorizontal: space[3], borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card },
  choiceOn: { borderColor: colors.g700 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  qty: { fontSize: t.lg, fontFamily: font.bodySemi, minWidth: 32, textAlign: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  pill: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space[3], borderRadius: radius.full, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card },
  pillOn: { backgroundColor: colors.g700, borderColor: colors.g700 },
  pillText: { fontSize: t.sm, color: colors.ink2 },
  pillTextOn: { color: '#FFFFFF', fontFamily: font.bodySemi },
});
