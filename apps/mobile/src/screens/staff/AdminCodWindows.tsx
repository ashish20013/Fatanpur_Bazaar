import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Text } from 'react-native';
import { inWindow, istNow } from '@fb/shared-types';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Btn, Card, Check, Empty, Field, Row, TextField } from '../../components/admin/AdminKit';
import { colors } from '../../theme/tokens';

/**
 * A31 — times of day when cash on delivery is switched off (IST; a window may cross midnight).
 * Mirrors apps/web/src/components/admin/CodWindowsAdmin.tsx. The server is what enforces it.
 */
interface CodWindow {
  id: number;
  start: string;
  end: string;
  daysMask: number;
  isActive: boolean;
  labelHi: string | null;
  labelEn: string | null;
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export default function AdminCodWindowsScreen(): React.JSX.Element {
  const [rows, setRows] = useState<CodWindow[] | null>(null);
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const { busy, err, ok, setErr, run } = useAdminAction();

  const load = useCallback(async () => {
    try {
      setRows(await api.get<CodWindow[]>('/admin/cod-windows'));
    } catch (e) {
      setErr(errText(e, true));
    }
  }, [setErr]);

  useEffect(() => {
    void load();
  }, [load]);

  const now = istNow();
  const activeNow = rows?.some((w) => w.isActive && inWindow(now, w)) ?? false;

  function add(): void {
    if (!HHMM.test(start) || !HHMM.test(end) || start === end) return setErr('Write both times as HH:MM (24 h), e.g. 20:00 and 22:00.');
    void run('add', () => api.post('/admin/cod-windows', { start, end }), 'Window added', () => {
      setStart('');
      setEnd('');
      void load();
    });
  }

  function remove(w: CodWindow): void {
    Alert.alert('Remove this window?', `${w.start}–${w.end}`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => void run(String(w.id), () => api.delete(`/admin/cod-windows/${w.id}`), 'Removed', () => void load()) },
    ]);
  }

  return (
    <AdminScreen title="COD off times" err={err} ok={ok} loading={rows === null} onRefresh={load}>
      <Text style={{ color: activeNow ? colors.danger : colors.ink3, marginBottom: 8 }}>{activeNow ? 'COD is OFF right now — online payment only.' : 'COD is allowed right now (other rules still apply).'}</Text>
      {rows && rows.length === 0 ? <Empty text="No COD-off times." /> : null}
      {rows?.map((w) => (
        <Card key={w.id}>
          <Row label="Time (IST)" value={`${w.start} – ${w.end}`} strong />
          <Check label="Active" checked={w.isActive} onChange={(n) => void run(String(w.id), () => api.patch(`/admin/cod-windows/${w.id}`, { start: w.start, end: w.end, daysMask: w.daysMask, isActive: n, labelHi: w.labelHi, labelEn: w.labelEn }), 'Saved', () => void load())} disabled={busy === String(w.id)} />
          <Btn label="Remove" tone="secondary" icon="trash" onPress={() => remove(w)} busy={busy === String(w.id)} />
        </Card>
      ))}
      <Card>
        <Field label="From (HH:MM, IST)">
          <TextField value={start} onChangeText={setStart} placeholder="20:00" />
        </Field>
        <Field label="To (HH:MM, IST)" hint="May cross midnight, e.g. 22:00 → 05:00.">
          <TextField value={end} onChangeText={setEnd} placeholder="22:00" />
        </Field>
        <Btn label="Add window" icon="plus" onPress={add} busy={busy === 'add'} />
      </Card>
    </AdminScreen>
  );
}
