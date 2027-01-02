import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { RateBoardView } from '@fb/shared-types';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Btn, Card, Field, Pill, TextField } from '../../components/admin/AdminKit';
import { type as t, colors, font, radius, space } from '../../theme/tokens';

const RATE = /^\d{1,10}(\.\d{1,2})?$/;
const blank = { nameHi: '', nameEn: '', unitHi: '', unitEn: '' };

/** v2 P9a (C152) — today's rates on the phone (same API as /admin/rates): type, one save, add / hide items. */
export default function AdminRatesScreen(): React.JSX.Element {
  const [boards, setBoards] = useState<RateBoardView[] | null>(null);
  const [slug, setSlug] = useState('');
  const [draft, setDraft] = useState<Record<number, string>>({});
  const [add, setAdd] = useState(blank);
  const { busy, err, ok, setErr, run } = useAdminAction();
  const load = useCallback(async () => {
    try {
      const r = await api.get<RateBoardView[]>('/admin/rates');
      setBoards(r);
      setSlug((s) => s || r[0]?.slug || '');
    } catch (e) {
      setErr(errText(e));
      setBoards([]);
    }
  }, [setErr]);
  useEffect(() => {
    void load();
  }, [load]);
  const b = boards?.find((x) => x.slug === slug) ?? boards?.[0];
  const active = b?.items.filter((i) => i.isActive) ?? [];
  const hidden = b?.items.filter((i) => !i.isActive) ?? [];
  const changes = active.map((i) => ({ itemId: i.id, rate: (draft[i.id] ?? '').trim() })).filter((r) => r.rate !== '' && RATE.test(r.rate));
  const bad = active.some((i) => (draft[i.id] ?? '').trim() !== '' && !RATE.test((draft[i.id] ?? '').trim()));

  return (
    <AdminScreen title="Today's rates" err={err} ok={ok} loading={boards === null} onRefresh={load}>
      <View style={styles.tabs}>
        {(boards ?? []).map((x) => (
          <Pressable key={x.slug} accessibilityRole="tab" accessibilityState={{ selected: x.slug === b?.slug }} onPress={() => { setSlug(x.slug); setDraft({}); }} style={[styles.tab, x.slug === b?.slug && styles.tabOn]}>
            <Text style={[styles.tabText, x.slug === b?.slug && styles.tabTextOn]}>{x.nameEn}</Text>
          </Pressable>
        ))}
      </View>
      {b ? (
        <>
          <Pill text={b.enabled ? `Live: /bhav/${b.slug}` : 'Switched off — global admin turns it on in Features'} tone={b.enabled ? 'ok' : 'warn'} />
          {active.length === 0 ? <Text style={styles.help}>No items yet — add the first one below.</Text> : null}
          {active.map((i) => (
            <Card key={i.id}>
              <Text style={styles.name}>
                {i.nameHi} · {i.nameEn}
              </Text>
              <Text style={styles.help}>
                Now {i.rate ? `₹${i.rate}` : '—'} per {i.unitEn}
                {i.rateDate ? ` · ${i.rateDate}` : ''}
              </Text>
              <TextField label={`New rate (${i.unitEn})`} value={draft[i.id] ?? ''} keyboardType="decimal-pad" placeholder={i.rate ?? '0'} onChangeText={(v) => setDraft({ ...draft, [i.id]: v.replace(/[^\d.]/g, '') })} />
              <Btn label="Hide" tone="secondary" busy={busy === `h${i.id}`} onPress={() => void run(`h${i.id}`, () => api.patch(`/admin/rates/items/${i.id}`, { isActive: false }), 'Hidden from the public page.', () => void load())} />
            </Card>
          ))}
          {bad ? <Text style={styles.bad}>A rate must be a number, up to 2 decimals.</Text> : null}
          {active.length ? (
            <Btn
              label={`Save today's rates${changes.length ? ` (${changes.length})` : ''}`}
              disabled={bad || changes.length === 0}
              busy={busy === 'save'}
              onPress={() =>
                void run('save', () => api.put<{ changed: number }>(`/admin/rates/${b.id}/rates`, { rates: changes }), 'Saved.', () => {
                  setDraft({});
                  void load();
                })
              }
            />
          ) : null}
          <Card>
            <Text style={styles.name}>Add an item</Text>
            <Field label="Name (Hindi) — e.g. गेहूँ">
              <TextField value={add.nameHi} onChangeText={(v) => setAdd({ ...add, nameHi: v })} />
            </Field>
            <Field label="Name (English) — e.g. Wheat">
              <TextField value={add.nameEn} onChangeText={(v) => setAdd({ ...add, nameEn: v })} />
            </Field>
            <Field label="Unit (Hindi) — e.g. क्विंटल">
              <TextField value={add.unitHi} onChangeText={(v) => setAdd({ ...add, unitHi: v })} />
            </Field>
            <Field label="Unit (English) — e.g. quintal">
              <TextField value={add.unitEn} onChangeText={(v) => setAdd({ ...add, unitEn: v })} />
            </Field>
            <Btn
              label="Add"
              tone="secondary"
              disabled={Object.values(add).some((v) => !v.trim())}
              busy={busy === 'add'}
              onPress={() =>
                void run('add', () => api.post(`/admin/rates/${b.id}/items`, add), 'Item added.', () => {
                  setAdd(blank);
                  void load();
                })
              }
            />
          </Card>
          {hidden.map((i) => (
            <Card key={i.id}>
              <Text style={styles.help}>
                Hidden: {i.nameHi} · {i.nameEn}
              </Text>
              <Btn label="Show again" tone="secondary" busy={busy === `s${i.id}`} onPress={() => void run(`s${i.id}`, () => api.patch(`/admin/rates/items/${i.id}`, { isActive: true }), 'Back on the list.', () => void load())} />
            </Card>
          ))}
        </>
      ) : null}
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  tab: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space[3], borderRadius: radius.md, borderWidth: 1, borderColor: colors.line },
  tabOn: { backgroundColor: colors.g700, borderColor: colors.g700 },
  tabText: { fontSize: t.md, fontFamily: font.bodySemi, color: colors.ink2 },
  tabTextOn: { color: colors.card },
  name: { fontSize: t.md, fontFamily: font.bodySemi, color: colors.ink },
  help: { fontSize: t.sm, fontFamily: font.body, color: colors.ink3 },
  bad: { fontSize: t.sm, color: colors.danger },
});
