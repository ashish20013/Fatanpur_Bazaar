import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Btn, Card, Empty, Field, Pill, Row, TextField } from '../../components/admin/AdminKit';
import { colors, font, space, type as t } from '../../theme/tokens';

type Status = 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';
interface AppRow {
  id: number;
  phone: string;
  currentRole: string;
  requestedRole: 'SELLER' | 'WORKER' | 'DELIVERY_BOY';
  status: Status;
  fullName: string;
  businessName: string | null;
  villageText: string;
  about: string | null;
  reviewNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
  reviewerName: string | null;
}

const ROLE = { SELLER: 'Seller', WORKER: 'Worker', DELIVERY_BOY: 'Delivery partner' } as const;
const TONE: Record<Status, 'warn' | 'ok' | 'danger' | 'muted'> = {
  PENDING: 'warn',
  APPROVED: 'ok',
  REJECTED: 'danger',
  WITHDRAWN: 'muted',
};
const FILTERS: (Status | 'ALL')[] = ['PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN', 'ALL'];
const ist = (iso: string): string =>
  new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  });

/**
 * v2 P2.1 — seller / worker / rider applications; the app twin of the website's /admin/partners.
 * Approve is the ONE place a customer gets a partner role; the API re-checks everything and logs
 * it. Reject needs a reason (3+ characters) because the applicant sees it.
 */
export default function AdminPartnersScreen(): React.JSX.Element {
  const [filter, setFilter] = useState<Status | 'ALL'>('PENDING');
  const [rows, setRows] = useState<AppRow[] | null>(null);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const { busy, err, ok, setErr, run } = useAdminAction();

  const load = useCallback(async () => {
    setRows(null);
    try {
      const r = await api.get<{ items: AppRow[] }>(
        `/admin/partners${filter === 'ALL' ? '' : `?status=${filter}`}`,
      );
      setRows(r.items);
    } catch (e) {
      setErr(errText(e, true));
      setRows([]);
    }
  }, [filter, setErr]);

  useEffect(() => {
    void load();
  }, [load]);

  const note = (id: number): string => notes[id] ?? '';

  return (
    <AdminScreen title="Partner applications" err={err} ok={ok} loading={rows === null}>
      <View style={styles.tabs}>
        {FILTERS.map((f) => (
          <Pressable
            key={f}
            onPress={() => setFilter(f)}
            style={[styles.tab, filter === f && styles.tabOn]}
            accessibilityRole="tab"
            accessibilityState={{ selected: filter === f }}
          >
            <Text style={[styles.tabText, filter === f && styles.tabTextOn]}>
              {f === 'ALL' ? 'All' : f.charAt(0) + f.slice(1).toLowerCase()}
            </Text>
          </Pressable>
        ))}
      </View>
      {rows && rows.length === 0 ? <Empty text="No applications here." /> : null}
      {rows?.map((r) => (
        <Card key={r.id}>
          <View style={styles.head}>
            <Text style={styles.name}>
              {r.fullName} → {ROLE[r.requestedRole]}
            </Text>
            <Pill text={r.status} tone={TONE[r.status]} />
          </View>
          <Row label="Phone" value={r.phone} />
          <Row label="Village" value={r.villageText} />
          {r.businessName ? <Row label="Shop / skill / vehicle" value={r.businessName} /> : null}
          <Row label="Account now" value={r.currentRole} />
          <Row label="Applied" value={ist(r.createdAt)} />
          {r.reviewedAt ? (
            <Row
              label="Decided"
              value={`${ist(r.reviewedAt)}${r.reviewerName ? ` by ${r.reviewerName}` : ''}`}
            />
          ) : null}
          {r.about ? <Text style={styles.about}>{r.about}</Text> : null}
          {r.reviewNote ? <Row label="Note" value={r.reviewNote} /> : null}
          {r.status === 'PENDING' ? (
            <View style={{ gap: space[2] }}>
              <Field label="Note (required to reject — the applicant sees it)">
                <TextField value={note(r.id)} onChangeText={(v) => setNotes((n) => ({ ...n, [r.id]: v }))} />
              </Field>
              <Btn
                label="Approve"
                icon="user-check"
                disabled={busy !== null || r.currentRole !== 'CUSTOMER'}
                busy={busy === `ok${r.id}`}
                onPress={() =>
                  void run(
                    `ok${r.id}`,
                    () =>
                      api.post(`/admin/partners/${r.id}/approve`, { note: note(r.id).trim() || undefined }),
                    `${r.fullName} is now a ${ROLE[r.requestedRole]}. They must log in again.`,
                    () => void load(),
                  )
                }
              />
              <Btn
                label="Reject"
                tone="secondary"
                disabled={busy !== null || note(r.id).trim().length < 3}
                busy={busy === `no${r.id}`}
                onPress={() =>
                  void run(
                    `no${r.id}`,
                    () => api.post(`/admin/partners/${r.id}/reject`, { note: note(r.id).trim() }),
                    'Application rejected.',
                    () => void load(),
                  )
                }
              />
              {r.currentRole !== 'CUSTOMER' ? (
                <Text style={styles.warn}>
                  This account already has the role {r.currentRole} — reject instead.
                </Text>
              ) : null}
            </View>
          ) : null}
        </Card>
      ))}
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  tab: {
    minHeight: 40,
    paddingHorizontal: space[3],
    justifyContent: 'center',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.line2,
    backgroundColor: colors.card,
  },
  tabOn: { backgroundColor: colors.em700, borderColor: colors.em700 },
  tabText: { fontSize: t.sm, fontFamily: font.bodySemi, color: colors.ink2 },
  tabTextOn: { color: colors.white },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space[2] },
  name: { flex: 1, fontFamily: font.bodySemi, fontSize: t.body, color: colors.ink },
  about: {
    fontSize: t.sm,
    color: colors.ink2,
    backgroundColor: colors.paper2,
    padding: space[2],
    borderRadius: 8,
  },
  warn: { fontSize: t.sm, color: colors.au800 },
});
