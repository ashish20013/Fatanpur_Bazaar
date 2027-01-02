import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { api, errText } from '../services/api';
import { getCurrentPosition } from '../services/geo';
import { ridesDict } from '../i18n/rides';
import { colors, font, radius, space, type as t } from '../theme/tokens';
import { Button } from './Button';

/** v2 P10c (C164) — SOS during a ride (customer or rider), same as the website: asks once, sends the note + position if any. */
export function RideSos({ lang, rideNumber }: { lang: 'hi' | 'en'; rideNumber: string }): React.JSX.Element {
  const r = ridesDict[lang];
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const send = async (): Promise<void> => {
    setBusy(true);
    setMsg(null);
    // the position helps but is never a condition: 5 s at most
    const here = await new Promise<{ lat: number; lng: number } | null>((res) => {
      const tm = setTimeout(() => res(null), 5000);
      try {
        getCurrentPosition(
          (p) => {
            clearTimeout(tm);
            res({ lat: p.coords.latitude, lng: p.coords.longitude });
          },
          () => {
            clearTimeout(tm);
            res(null);
          },
          { enableHighAccuracy: true, maximumAge: 30_000, timeout: 5000 },
        );
      } catch {
        clearTimeout(tm);
        res(null);
      }
    });
    try {
      await api.post(`/rides/${rideNumber}/sos`, { note: note.trim() || undefined, ...(here ?? {}) });
      setMsg({ ok: true, text: r.sosSent });
      setOpen(false);
    } catch (e) {
      setMsg({ ok: false, text: errText(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.card} accessibilityLabel="SOS">
      {open ? (
        <>
          <Text style={styles.label}>{r.sosNote}</Text>
          <TextInput style={styles.input} value={note} onChangeText={setNote} maxLength={255} accessibilityLabel={r.sosNote} />
          <Button label={r.sosSend} variant="danger" loading={busy} onPress={() => void send()} />
        </>
      ) : (
        <Button label={r.sos} variant="secondary" onPress={() => setOpen(true)} />
      )}
      <Text style={styles.help}>{r.sos112}</Text>
      {msg ? <Text style={msg.ok ? styles.ok : styles.err}>{msg.text}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: space[2], borderWidth: 1, borderColor: colors.danger, borderRadius: radius.lg, padding: space[3], backgroundColor: colors.card },
  label: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ink },
  help: { fontSize: t.sm, color: colors.ink2 },
  ok: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ok },
  err: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.danger },
  input: { minHeight: 48, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.md, paddingHorizontal: space[3], fontSize: t.body, color: colors.ink, backgroundColor: colors.card },
});
