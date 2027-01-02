import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { ShelfAdminView, ShelfSeason } from '@fb/shared-types';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Btn, Card, Check, Empty, Field, Pill, TextField } from '../../components/admin/AdminKit';
import { colors, space, type as t } from '../../theme/tokens';

type Hit = { id: number; name: string; nameHi: string | null; itemType: string };
type Draft = { id: number | null; labelHi: string; labelEn: string; startsOn: string; endsOn: string; isActive: boolean; products: { id: number; name: string }[] };
const blank: Draft = { id: null, labelHi: '', labelEn: '', startsOn: '', endsOn: '', isActive: true, products: [] };
const from = (s: ShelfSeason): Draft => ({ id: s.id, labelHi: s.labelHi, labelEn: s.labelEn ?? '', startsOn: s.startsOn, endsOn: s.endsOn, isActive: s.isActive, products: s.products.map((p) => ({ id: p.id, name: p.nameHi ?? p.name })) });
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const dmy = (d: string): string => d.split('-').reverse().join('/');

/** v2 P11a (C166, A44) — "For you" row and its festival lists; same API as the website's /admin/shelf. */
export default function AdminShelfScreen(): React.JSX.Element {
  const [view, setView] = useState<ShelfAdminView | null>(null);
  const [d, setD] = useState<Draft | null>(null);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[] | null>(null);
  const { busy, err, ok, setErr, run } = useAdminAction();
  const load = useCallback(async () => {
    try {
      setView(await api.get<ShelfAdminView>('/admin/shelf'));
    } catch (e) {
      setErr(errText(e, true));
    }
  }, [setErr]);
  useEffect(() => {
    void load();
  }, [load]);
  const edit = (x: Draft | null): void => {
    setD(x);
    setQ('');
    setHits(null);
  };
  const search = async (): Promise<void> => {
    if (q.trim().length < 2) return;
    try {
      setHits((await api.get<Hit[]>(`/admin/products?q=${encodeURIComponent(q.trim())}&perPage=10`)).filter((h) => h.itemType === 'PRODUCT'));
    } catch (e) {
      setErr(errText(e, true));
    }
  };
  const save = (x: Draft): void => {
    if (!YMD.test(x.startsOn) || !YMD.test(x.endsOn)) return setErr('Write both days as YYYY-MM-DD, e.g. 2027-03-20.');
    const body = { labelHi: x.labelHi.trim(), labelEn: x.labelEn.trim() || null, startsOn: x.startsOn, endsOn: x.endsOn, isActive: x.isActive, productIds: x.products.map((p) => p.id) };
    void run('save', () => (x.id ? api.put(`/admin/shelf/seasons/${x.id}`, body) : api.post('/admin/shelf/seasons', body)), 'Saved', () => {
      edit(null);
      void load();
    });
  };

  return (
    <AdminScreen title="For you row" err={err} ok={ok} loading={view === null} onRefresh={load}>
      <Text style={styles.help}>Shown on the home screen to a signed-in customer, from his own delivered orders. Worked out every night at 3:20. Medicines are never shown. On / off: Features.</Text>
      {view ? (
        <Card>
          <View style={styles.wrap}>
            <Pill text={view.on ? 'On' : 'Off'} tone={view.on ? 'ok' : 'muted'} />
            <Text style={styles.text}>{view.customers} customers have a row</Text>
          </View>
          <Btn label="Work it out now" busy={busy === 'now'} disabled={!view.on} onPress={() => void run('now', () => api.post('/admin/shelf/recompute', {}), 'Done', () => void load())} />
        </Card>
      ) : null}
      {d ? (
        <Card>
          <Field label="Name (Hindi)"><TextField label="Name Hindi" value={d.labelHi} onChangeText={(v) => setD({ ...d, labelHi: v })} /></Field>
          <Field label="Name (English)"><TextField label="Name English" value={d.labelEn} onChangeText={(v) => setD({ ...d, labelEn: v })} /></Field>
          <Field label="First day (YYYY-MM-DD)"><TextField label="First day" value={d.startsOn} onChangeText={(v) => setD({ ...d, startsOn: v })} /></Field>
          <Field label="Last day (YYYY-MM-DD)"><TextField label="Last day" value={d.endsOn} onChangeText={(v) => setD({ ...d, endsOn: v })} /></Field>
          <Check label="On" checked={d.isActive} onChange={(v) => setD({ ...d, isActive: v })} />
          <View style={styles.wrap}>
            {d.products.map((p) => (
              <Btn key={p.id} label={`${p.name} ✕`} onPress={() => setD({ ...d, products: d.products.filter((x) => x.id !== p.id) })} />
            ))}
          </View>
          <Field label="Find a product"><TextField label="Find a product" value={q} onChangeText={setQ} /></Field>
          <Btn label="Search" onPress={() => void search()} />
          {hits?.length === 0 ? <Empty text="Nothing found" /> : null}
          <View style={styles.wrap}>
            {(hits ?? []).filter((h) => !d.products.some((p) => p.id === h.id)).map((h) => (
              <Btn key={h.id} label={`+ ${h.nameHi ?? h.name}`} onPress={() => setD({ ...d, products: [...d.products, { id: h.id, name: h.nameHi ?? h.name }] })} />
            ))}
          </View>
          <Btn label="Save" busy={busy === 'save'} disabled={!d.labelHi.trim() || !d.products.length} onPress={() => save(d)} />
          <Btn label="Close" onPress={() => edit(null)} />
        </Card>
      ) : (
        <Btn label="+ Add a season" onPress={() => edit(blank)} />
      )}
      {view?.seasons.length === 0 ? <Empty text="No festival or season yet" /> : null}
      {(view?.seasons ?? []).map((s) => (
        <Card key={s.id}>
          <View style={styles.wrap}>
            <Text style={styles.bold}>{s.labelHi}</Text>
            <Pill text={s.live ? 'Running now' : s.isActive ? 'Not in dates' : 'Off'} tone={s.live ? 'ok' : 'muted'} />
          </View>
          <Text style={styles.text}>{dmy(s.startsOn)} – {dmy(s.endsOn)}</Text>
          <Text style={styles.text}>{s.products.map((p) => p.nameHi ?? p.name).join(', ')}</Text>
          <Btn label="Edit" onPress={() => edit(from(s))} />
        </Card>
      ))}
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  help: { fontSize: t.base, color: colors.ink2 },
  text: { fontSize: t.base, color: colors.ink2 },
  bold: { fontSize: t.md, fontWeight: '700', color: colors.ink },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] },
});
