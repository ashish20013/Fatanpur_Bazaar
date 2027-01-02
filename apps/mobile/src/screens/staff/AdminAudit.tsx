import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { useAuth } from '../../store/auth';
import { AdminScreen, Btn, Card, Chips, Empty, Field, Pill, Row, TextField } from '../../components/admin/AdminKit';
import { type as t, colors, font, radius, space } from '../../theme/tokens';
import { istDateTime } from '../../utils/format';

/** audit_logs — the business record. The server joins the actor's name in as `actor`. */
interface AuditRow {
  id: number;
  actor: string | null;
  actorRole: string | null;
  action: string;
  entity: string | null;
  entityId: string | null;
  before: unknown;
  after: unknown;
  ip: string | null;
  createdAt: string;
}

/** activity_logs — every write by anyone (v2 P2.3). Owner only. */
interface ActivityRow {
  id: number;
  actorId: number | null;
  actor: string | null;
  actorRole: string | null;
  actorPhone: string | null;
  method: string;
  route: string;
  path: string;
  status: number;
  durationMs: number | null;
  platform: string | null;
  ip: string | null;
  body: unknown;
  createdAt: string;
}

type Tab = 'changes' | 'activity';
type Result = '' | '2xx' | '4xx' | '5xx';
interface Filters {
  from: string;
  to: string;
  phone: string;
  text: string; // action prefix (changes) or route part (activity)
  result: Result;
}
const EMPTY: Filters = { from: '', to: '', phone: '', text: '', result: '' };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const RESULTS: readonly { key: Result; label: string }[] = [
  { key: '', label: 'All' },
  { key: '2xx', label: 'Succeeded' },
  { key: '4xx', label: 'Refused' },
  { key: '5xx', label: 'Server error' },
];

/** The Android number pad has no "-" key: type 20261201, see 2026-12-01. */
export function dateInput(v: string): string {
  const d = v.replace(/\D/g, '').slice(0, 8);
  if (d.length <= 4) return d;
  if (d.length <= 6) return `${d.slice(0, 4)}-${d.slice(4)}`;
  return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`;
}

function query(tab: Tab, f: Filters, page: number): Record<string, string | number | undefined> {
  return {
    page,
    from: DATE.test(f.from) ? f.from : undefined,
    to: DATE.test(f.to) ? f.to : undefined,
    phone: f.phone.replace(/\D/g, '') || undefined,
    action: tab === 'changes' ? f.text.trim() || undefined : undefined,
    route: tab === 'activity' ? f.text.trim() || undefined : undefined,
    status: tab === 'activity' ? f.result || undefined : undefined,
  };
}

/**
 * Records — app twin of the website's /admin/audit. Read-only on purpose: an audit trail that can
 * be edited from the app is not an audit trail.
 *  • Changes  — the business record with before/after (audit.view).
 *  • Activity — every write by every customer, seller, rider and staff member; owner only (the
 *    API refuses anyone else — hiding the tab is just tidiness).
 */
export default function AdminAuditScreen(): React.JSX.Element {
  const { user } = useAuth();
  const isOwner = user?.role === 'ADMIN' && user.isGlobalAdmin === true;
  const [tab, setTab] = useState<Tab>('changes');
  const [draft, setDraft] = useState<Filters>(EMPTY);
  const [applied, setApplied] = useState<Filters>(EMPTY);
  const [rows, setRows] = useState<Array<AuditRow | ActivityRow> | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(false);
  const { err, setErr } = useAdminAction();
  // A slow answer for the previous tab/filters must not land on top of the current one.
  const latest = useRef(0);

  const load = useCallback(
    async (p: number) => {
      setErr(null);
      const id = ++latest.current;
      try {
        const path = tab === 'activity' ? '/admin/activity-logs' : '/admin/audit-logs';
        const r = await api.paged<AuditRow | ActivityRow>(path, query(tab, applied, p));
        if (id !== latest.current) return;
        setRows((prev) => (p === 1 ? r.items : [...(prev ?? []), ...r.items]));
        setMore(r.meta.hasMore);
        setTotal(r.meta.total);
        setPage(p);
      } catch (e) {
        if (id !== latest.current) return;
        setErr(errText(e, true));
        setRows((prev) => prev ?? []);
      }
    },
    [tab, applied, setErr],
  );

  useEffect(() => {
    setRows(null);
    void load(1);
  }, [load]);

  const set = (k: keyof Filters) => (v: string) => setDraft((d) => ({ ...d, [k]: k === 'from' || k === 'to' ? dateInput(v) : v }));
  const switchTab = (k: Tab): void => {
    // Clear in the same render as the tab change: the old tab's rows must never be drawn with the
    // new tab's card (an audit row has no `route` — that crashed the screen).
    setRows(null);
    setTab(k);
    setDraft(EMPTY);
    setApplied(EMPTY);
  };

  return (
    <AdminScreen title="Records" err={err} onRefresh={() => load(1)}>
      {isOwner ? (
        <Chips
          options={[
            { key: 'changes', label: 'Changes (before/after)' },
            { key: 'activity', label: 'All activity' },
          ]}
          value={tab}
          onChange={switchTab}
        />
      ) : null}
      <Text style={styles.hint}>
        {tab === 'activity'
          ? 'Every write by every customer, seller, rider and staff member — when, who, from where.'
          : 'Important changes — prices, stock, payments, staff, settings — with before and after. Never deleted.'}
      </Text>
      <Card>
        <View style={styles.two}>
          <View style={styles.half}>
            <Field label="From date">
              <TextField value={draft.from} onChangeText={set('from')} placeholder="YYYY-MM-DD" keyboardType="number-pad" />
            </Field>
          </View>
          <View style={styles.half}>
            <Field label="To date">
              <TextField value={draft.to} onChangeText={set('to')} placeholder="YYYY-MM-DD" keyboardType="number-pad" />
            </Field>
          </View>
        </View>
        <Field label="Mobile (last 4+ digits)">
          <TextField value={draft.phone} onChangeText={set('phone')} keyboardType="number-pad" />
        </Field>
        <Field label={tab === 'activity' ? 'Path (e.g. orders)' : 'Action (e.g. order.)'}>
          <TextField value={draft.text} onChangeText={set('text')} />
        </Field>
        {tab === 'activity' ? (
          <Field label="Result">
            <Chips options={RESULTS} value={draft.result} onChange={(k) => setDraft((d) => ({ ...d, result: k }))} />
          </Field>
        ) : null}
        <View style={styles.actions}>
          <Btn label="Search" icon="search" onPress={() => setApplied({ ...draft })} />
          <Btn
            label="Clear"
            tone="secondary"
            onPress={() => {
              setDraft(EMPTY);
              setApplied(EMPTY);
            }}
          />
        </View>
      </Card>
      {rows === null ? <Text style={styles.hint}>Loading…</Text> : null}
      {rows && rows.length > 0 ? <Text style={styles.hint}>{`${total} in all`}</Text> : null}
      {rows && rows.length === 0 && !err ? <Empty text="No records match these filters." /> : null}
      {rows?.map((r) => (tab === 'activity' ? <ActivityCard key={r.id} r={r as ActivityRow} /> : <ChangeCard key={r.id} r={r as AuditRow} />))}
      {more ? <Btn label="Load more" tone="secondary" onPress={() => void load(page + 1)} /> : null}
    </AdminScreen>
  );
}

function Details({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <View>
      <Pressable onPress={() => setOpen((o) => !o)} style={styles.more} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <Text style={styles.moreText}>{open ? 'Hide details ▲' : 'Details ▼'}</Text>
      </Pressable>
      {open ? <View style={styles.detail}>{children}</View> : null}
    </View>
  );
}

function Json({ label, value }: { label: string; value: unknown }): React.JSX.Element | null {
  if (value === null || value === undefined) return null;
  return (
    <View>
      <Text style={styles.jsonLabel}>{label}</Text>
      <Text style={styles.json} selectable>
        {JSON.stringify(value, null, 1)}
      </Text>
    </View>
  );
}

function ChangeCard({ r }: { r: AuditRow }): React.JSX.Element {
  return (
    <Card>
      <Row label="Action" value={<Pill text={r.action} tone="info" />} />
      <Row label="By" value={r.actor ? `${r.actor} · ${r.actorRole ?? '—'}` : (r.actorRole ?? 'SYSTEM')} />
      {r.entity ? <Row label="On" value={`${r.entity}${r.entityId ? ` ${r.entityId}` : ''}`} /> : null}
      <Row label="When" value={istDateTime(r.createdAt)} />
      {r.before || r.after || r.ip ? (
        <Details>
          <Json label="Before" value={r.before} />
          <Json label="After" value={r.after} />
          {r.ip ? <Text style={styles.small}>{`IP ${r.ip}`}</Text> : null}
        </Details>
      ) : null}
    </Card>
  );
}

function ActivityCard({ r }: { r: ActivityRow }): React.JSX.Element {
  const tone = r.status >= 500 ? 'danger' : r.status >= 400 ? 'warn' : 'ok';
  const who = r.actorId ? (r.actor ?? `#${r.actorId}`) : 'Not logged in';
  return (
    <Card>
      <View style={styles.head}>
        <Text style={styles.route} numberOfLines={2}>{`${r.method} ${(r.route ?? '').replace(/^\/v1/, '')}`}</Text>
        <Pill text={String(r.status)} tone={tone} />
      </View>
      <Row label="By" value={[who, r.actorRole, r.actorPhone].filter(Boolean).join(' · ')} />
      <Row label="When" value={istDateTime(r.createdAt)} />
      <Details>
        <Text style={styles.small} selectable>{r.path}</Text>
        <Text style={styles.small}>{`From ${r.ip ?? '—'} · ${r.platform ?? '—'} · ${r.durationMs ?? '—'} ms`}</Text>
        <Json label="Data sent" value={r.body} />
      </Details>
    </Card>
  );
}

const styles = StyleSheet.create({
  hint: { fontSize: t.sm, color: colors.ink2 },
  two: { flexDirection: 'row', flexWrap: 'wrap', gap: space[3] },
  half: { flexGrow: 1, flexBasis: 140 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space[2] },
  route: { flex: 1, fontFamily: font.bodySemi, fontSize: t.sm, color: colors.ink },
  more: { minHeight: 40, justifyContent: 'center' },
  moreText: { fontFamily: font.bodySemi, fontSize: t.sm, color: colors.em700 },
  detail: { gap: space[2], backgroundColor: colors.paper2, borderRadius: radius.md, padding: space[2] },
  jsonLabel: { fontFamily: font.bodySemi, fontSize: t.sm, color: colors.ink2 },
  json: { fontSize: 12, color: colors.ink, fontFamily: 'monospace' },
  small: { fontSize: 12, color: colors.ink3 },
});
