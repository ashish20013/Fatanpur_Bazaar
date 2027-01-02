import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Btn, Card, Field, Pill, TextField } from '../../components/admin/AdminKit';
import { colors, space, type as t } from '../../theme/tokens';

interface Slot {
  id: number;
  labelHi: string;
  labelEn: string;
  minMinutes: number;
  maxMinutes: number;
  fee: string | null;
  isDefault: boolean;
  isActive: boolean;
  requiresAdmin: boolean;
  sortOrder: number;
}
interface SlotSet {
  id: number;
  code: string;
  nameHi: string;
  nameEn: string;
  isDefault: boolean;
  slots: Slot[];
}

/** v2 P5a — delivery slots on the phone (same API as the website's /admin/slots). Category sets: website. */
export default function AdminSlotsScreen(): React.JSX.Element {
  const [sets, setSets] = useState<SlotSet[] | null>(null);
  const { busy, err, ok, setErr, run } = useAdminAction();
  const load = useCallback(async () => {
    try {
      setSets((await api.get<{ sets: SlotSet[] }>('/admin/slots')).sets);
    } catch (e) {
      setErr(errText(e, true));
    }
  }, [setErr]);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <AdminScreen title="Delivery slots" err={err} ok={ok} loading={sets === null} onRefresh={load}>
      <Text style={styles.help}>Only slots that can be kept for the village and items show at checkout. Fee blank = normal delivery fee; a number replaces it (0 = free). Which category uses which set: website → Delivery slots.</Text>
      {(sets ?? []).map((s) => (
        <View key={s.id} style={{ gap: space[2] }}>
          <Text style={styles.h}>{s.nameEn} · {s.nameHi}</Text>
          {s.slots.map((x) => (
            <SlotCard key={x.id} x={x} busy={busy === `s${x.id}`} save={(b) => void run(`s${x.id}`, () => api.patch(`/admin/slots/${x.id}`, b), 'Saved', () => void load())} />
          ))}
        </View>
      ))}
    </AdminScreen>
  );
}

function SlotCard({ x, busy, save }: { x: Slot; busy: boolean; save: (b: Record<string, unknown>) => void }): React.JSX.Element {
  const [labelHi, setLabelHi] = useState(x.labelHi);
  const [minM, setMinM] = useState(String(x.minMinutes));
  const [maxM, setMaxM] = useState(String(x.maxMinutes));
  const [fee, setFee] = useState(x.fee ?? '');
  const [active, setActive] = useState(x.isActive);
  return (
    <Card>
      <View style={styles.row}>
        <Pill text={x.isActive ? 'On' : 'Off'} tone={x.isActive ? 'ok' : 'muted'} />
        {x.isDefault ? <Pill text="Default" tone="ok" /> : null}
        {x.requiresAdmin ? <Pill text="Needs admin" tone="warn" /> : null}
      </View>
      <Field label="Label (Hindi)"><TextField label="Label Hindi" value={labelHi} onChangeText={setLabelHi} /></Field>
      <View style={styles.row}>
        <View style={{ flex: 1 }}><Field label="From (min)"><TextField label="From minutes" keyboardType="number-pad" value={minM} onChangeText={(v) => setMinM(v.replace(/\D/g, ''))} /></Field></View>
        <View style={{ flex: 1 }}><Field label="Up to (min)"><TextField label="Up to minutes" keyboardType="number-pad" value={maxM} onChangeText={(v) => setMaxM(v.replace(/\D/g, ''))} /></Field></View>
      </View>
      <Field label="Fee ₹ (blank = normal)"><TextField label="Fee" keyboardType="decimal-pad" value={fee} onChangeText={(v) => setFee(v.replace(/[^\d.]/g, ''))} /></Field>
      <View style={styles.row}>
        <Text style={styles.label}>On</Text>
        <Switch value={active} onValueChange={setActive} accessibilityLabel="Slot on" />
      </View>
      <Btn label="Save" busy={busy} onPress={() => save({ labelHi: labelHi.trim(), minMinutes: Number(minM) || 0, maxMinutes: Number(maxM) || 0, fee: fee.trim() === '' ? null : fee.trim(), isActive: active })} />
    </Card>
  );
}

const styles = StyleSheet.create({
  help: { fontSize: t.sm, color: colors.ink3, marginBottom: space[3] },
  h: { fontSize: t.md, fontWeight: '700', color: colors.ink, marginTop: space[2] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[2], flexWrap: 'wrap' },
  label: { fontSize: t.base, color: colors.ink2 },
});
