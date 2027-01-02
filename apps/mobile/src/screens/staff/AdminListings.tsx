import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { ListingView } from '@fb/shared-types';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Btn, Card, Empty, TextField } from '../../components/admin/AdminKit';
import { type as t, colors, font, radius, space } from '../../theme/tokens';

const TABS = ['PENDING', 'APPROVED', 'REJECTED', 'ARCHIVED'] as const;
const NAME: Record<string, string> = { PENDING: 'To review', APPROVED: 'Live', REJECTED: 'Refused', ARCHIVED: 'Taken down' };

/** v2 P9b-2 (C154) — school / coaching listings on the phone (same API as /admin/listings). */
export default function AdminListingsScreen(): React.JSX.Element {
  const [status, setStatus] = useState<(typeof TABS)[number]>('PENDING');
  const [rows, setRows] = useState<ListingView[] | null>(null);
  const [why, setWhy] = useState<Record<number, string>>({});
  const { busy, err, ok, setErr, run } = useAdminAction();
  const load = useCallback(async () => {
    try {
      setRows(await api.get<ListingView[]>(`/admin/listings?status=${status}&perPage=100`));
    } catch (e) {
      setErr(errText(e));
      setRows([]);
    }
  }, [status, setErr]);
  useEffect(() => {
    setRows(null);
    void load();
  }, [load]);
  const act = (l: ListingView, action: 'approve' | 'reject' | 'archive'): void =>
    void run(`${action}${l.id}`, () => api.post(`/admin/listings/${l.id}/${action}`, action === 'approve' ? {} : { reason: why[l.id] }), action === 'approve' ? 'Approved — it is public now.' : 'Done — the sender was told.', () => void load());
  return (
    <AdminScreen title="Schools & coaching" err={err} ok={ok} loading={rows === null} onRefresh={load}>
      <View style={styles.tabs}>
        {TABS.map((s) => (
          <Pressable key={s} accessibilityRole="tab" accessibilityState={{ selected: s === status }} onPress={() => setStatus(s)} style={[styles.tab, s === status && styles.tabOn]}>
            <Text style={[styles.tabText, s === status && styles.tabTextOn]}>{NAME[s]}</Text>
          </Pressable>
        ))}
      </View>
      {rows && rows.length === 0 ? <Empty text="Nothing here." /> : null}
      {(rows ?? []).map((l) => (
        <Card key={l.id}>
          <Text style={styles.name}>
            {l.name} · {l.kind === 'SCHOOL' ? 'School' : 'Coaching'} · {l.villageHi ?? l.villageText}
          </Text>
          <Text style={styles.meta}>
            Classes: {l.classes}
            {l.medium ? ` · ${l.medium}` : ''}
            {l.feesText ? ` · Fees: ${l.feesText}` : ''}
          </Text>
          <Text style={styles.meta}>{l.address}</Text>
          {l.reason ? <Text style={styles.bad}>Reason: {l.reason}</Text> : null}
          {status !== 'APPROVED' ? <Btn label="Approve" busy={busy === `approve${l.id}`} onPress={() => act(l, 'approve')} /> : null}
          {status !== 'ARCHIVED' ? (
            <>
              <TextField label="Reason (sender sees it)" value={why[l.id] ?? ''} onChangeText={(v) => setWhy({ ...why, [l.id]: v })} />
              {status === 'PENDING' ? <Btn label="Refuse" tone="secondary" disabled={!(why[l.id] ?? '').trim()} busy={busy === `reject${l.id}`} onPress={() => act(l, 'reject')} /> : null}
              <Btn label="Take down" tone="secondary" disabled={!(why[l.id] ?? '').trim()} busy={busy === `archive${l.id}`} onPress={() => act(l, 'archive')} />
            </>
          ) : null}
        </Card>
      ))}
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
  meta: { fontSize: t.sm, fontFamily: font.body, color: colors.ink3 },
  bad: { fontSize: t.sm, color: colors.danger },
});
