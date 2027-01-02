import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ACCOUNT_HOLDS, cleanEmail, peopleWords, type AccountActionResult, type AccountHold, type BlockedNumber, type PersonRow, type Role } from '@fb/shared-types';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Btn, Card, Check, Chips, Empty, Field, Pill, TextField } from '../../components/admin/AdminKit';
import { TypoHint } from '../../components/ContactAdd';
import { useAuth } from '../../store/auth';
import { useLang } from '../../store/lang';
import { colors, space, type as t } from '../../theme/tokens';

type Ask = { id: number; what: 'block' | 'remove' | 'email' };
type Status = 'ALL' | 'ACTIVE' | 'DISABLED';
const day = (iso: string): string => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

/** C267 — everybody with an account: find, block, unblock, remove (same API as the website's page). */
export default function AdminPeopleScreen(): React.JSX.Element {
  const lang = useLang().lang === 'en' ? 'en' : 'hi';
  const w = peopleWords[lang];
  const { user } = useAuth();
  const [q, setQ] = useState('');
  const [role, setRole] = useState<Role | 'ALL'>('ALL');
  const [status, setStatus] = useState<Status>('ALL');
  const [rows, setRows] = useState<PersonRow[] | null>(null);
  const [page, setPage] = useState({ n: 1, more: false });
  const [ask, setAsk] = useState<Ask | null>(null);
  const [holds, setHolds] = useState<Record<number, AccountHold[]>>({});
  const [numbers, setNumbers] = useState<BlockedNumber[]>([]);
  const { busy, err, ok, setErr, setOk, run } = useAdminAction();
  const canRemove = Boolean(user?.isGlobalAdmin || user?.permissions.includes('accounts.remove'));

  const load = useCallback(
    async (n: number, f: { q: string; role: Role | 'ALL'; status: Status }) => {
      try {
        const r = await api.paged<PersonRow>('/admin/people', { q: f.q.trim() || undefined, role: f.role === 'ALL' ? undefined : f.role, status: f.status === 'ALL' ? undefined : f.status, page: n });
        setRows((old) => (n === 1 ? r.items : [...(old ?? []), ...r.items]));
        setPage({ n, more: r.meta.hasMore });
      } catch (e) {
        setErr(errText(e));
        setRows((old) => old ?? []);
      }
    },
    [setErr],
  );
  const loadNumbers = useCallback(() => {
    if (canRemove) void api.get<BlockedNumber[]>('/admin/people/blocked-numbers').then(setNumbers, () => undefined);
  }, [canRemove]);
  useEffect(() => {
    void load(1, { q: '', role: 'ALL', status: 'ALL' });
    loadNumbers();
  }, [load, loadNumbers]);

  const act = (id: number, what: 'block' | 'unblock' | 'remove', body: object): void => {
    void run(`${what}:${id}`, () => api.post<AccountActionResult>(`/admin/people/${id}/${what}`, body), undefined, (r) => {
      setHolds((o) => ({ ...o, [id]: r.holds }));
      setOk([w.done[r.status], r.handedBack ? w.handedBack(r.handedBack) : ''].join(' ').trim());
      setAsk(null);
      void load(1, { q, role, status });
      loadNumbers();
    });
  };

  const saveEmail = (id: number, email: string | null): void => {
    void run(`email:${id}`, () => (email ? api.post(`/admin/people/${id}/email`, { email }) : api.delete(`/admin/people/${id}/email`)), undefined, () => {
      setOk(email ? w.emailSaved : w.emailGone);
      setAsk(null);
      void load(1, { q, role, status });
    });
  };

  return (
    <AdminScreen title={w.title} err={err} ok={ok} loading={rows === null} onRefresh={() => Promise.all([load(1, { q, role, status }), loadNumbers()])}>
      <Field label={w.search}>
        <TextField label={w.search} value={q} onChangeText={setQ} />
      </Field>
      <Chips
        options={[{ key: 'ALL' as const, label: w.everyone }, ...(Object.keys(w.roles) as Role[]).map((r) => ({ key: r, label: w.roles[r] }))]}
        value={role}
        onChange={(r) => {
          setRole(r);
          void load(1, { q, role: r, status });
        }}
      />
      <Chips
        options={(['ALL', 'ACTIVE', 'DISABLED'] as const).map((k) => ({ key: k, label: w.status[k] }))}
        value={status}
        onChange={(s) => {
          setStatus(s);
          void load(1, { q, role, status: s });
        }}
      />
      <Btn label={w.find} tone="secondary" icon="search" onPress={() => void load(1, { q, role, status })} />

      {rows?.length === 0 ? <Empty text={w.none} /> : null}
      {rows?.map((p) => (
        <Card key={p.id}>
          <View style={styles.head}>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{p.name ?? '—'}</Text>
              <Text style={styles.phone}>{p.phone || w.noPhone}</Text>
              {p.email ? <Text style={styles.phone}>{p.email}{p.emailProved ? '' : ` (${w.emailWaiting})`}</Text> : null}
            </View>
            <Pill text={w.status[p.status]} tone={p.status === 'ACTIVE' ? 'ok' : 'danger'} />
          </View>
          <Text style={styles.small}>
            {p.isOwner ? w.owner : w.roles[p.role]} · {w.orders(p.deliveredOrders)} · {w.joined} {day(p.joinedAt)} · {w.lastLogin} {p.lastLoginAt ? day(p.lastLoginAt) : w.never}
          </Text>
          {p.status === 'DISABLED' && p.blockedAt ? (
            <Text style={styles.bad}>
              {w.blockedBy(p.blockedBy ?? '—', day(p.blockedAt))}
              {p.blockReason ? `: ${p.blockReason}` : ''}
            </Text>
          ) : null}
          {p.removalAskedAt ? <Text style={styles.warn}>{w.waiting}</Text> : null}
          {holds[p.id]?.length ? (
            <Text style={styles.warn}>
              {w.holds}: {holds[p.id]!.map((h) => ACCOUNT_HOLDS[h][lang]).join(', ')}
            </Text>
          ) : null}
          {ask?.id === p.id && ask.what === 'email' ? (
            <AskEmail words={w} now={p.email} busy={busy !== null} onCancel={() => setAsk(null)} onGo={(e) => saveEmail(p.id, e)} />
          ) : p.canLinkEmail ? (
            <Btn label={p.email ? w.emailChange : w.emailAdd} tone="secondary" onPress={() => setAsk({ id: p.id, what: 'email' })} />
          ) : null}
          {ask?.id === p.id && ask.what === 'email' ? null : ask?.id === p.id ? (
            <AskReason key={ask.what} words={w} what={ask.what as 'block' | 'remove'} busy={busy !== null} onCancel={() => setAsk(null)} onGo={(b) => act(p.id, ask.what as 'block' | 'remove', b)} />
          ) : p.canBlock ? (
            <View style={styles.row}>
              {p.status === 'ACTIVE' ? <Btn label={w.block} tone="secondary" onPress={() => setAsk({ id: p.id, what: 'block' })} /> : <Btn label={w.unblock} busy={busy === `unblock:${p.id}`} onPress={() => act(p.id, 'unblock', {})} />}
              {p.canRemove ? <Btn label={w.remove} tone="secondary" onPress={() => setAsk({ id: p.id, what: 'remove' })} /> : null}
            </View>
          ) : null}
        </Card>
      ))}
      {page.more ? <Btn label={w.more} tone="secondary" icon="chevron-down" onPress={() => void load(page.n + 1, { q, role, status })} /> : null}

      {canRemove ? (
        <>
          <Text style={styles.name}>{w.numbers}</Text>
          {numbers.length ? null : <Text style={styles.small}>{w.numbersNone}</Text>}
          {numbers.map((n) => (
            <Card key={n.id}>
              <Text style={styles.phone}>{n.hint}</Text>
              <Text style={styles.small}>{[n.reason, day(n.blockedAt), n.by].filter(Boolean).join(' · ')}</Text>
              <Btn label={w.free} tone="secondary" onPress={() => void run(`n${n.id}`, () => api.delete(`/admin/people/blocked-numbers/${n.id}`), undefined, loadNumbers)} />
            </Card>
          ))}
        </>
      ) : null}
    </AdminScreen>
  );
}

function AskReason({ words: w, what, busy, onCancel, onGo }: { words: (typeof peopleWords)['hi']; what: 'block' | 'remove'; busy: boolean; onCancel: () => void; onGo: (body: object) => void }): React.JSX.Element {
  const [reason, setReason] = useState('');
  const [blockNumber, setBlockNumber] = useState(false);
  const removing = what === 'remove';
  const why = reason.trim();
  return (
    <View style={styles.ask}>
      <Text style={styles.body}>{removing ? w.removeNote : w.blockNote}</Text>
      <Field label={w.reason}>
        <TextField label={w.reason} value={reason} onChangeText={setReason} />
      </Field>
      {removing ? <Check label={w.blockNumber} checked={blockNumber} onChange={setBlockNumber} /> : null}
      <View style={styles.row}>
        <Btn label={removing ? w.remove : w.block} tone="danger" busy={busy} disabled={why.length < 3} onPress={() => onGo(removing ? { reason: why, blockNumber, confirm: 'REMOVE' } : { reason: why })} />
        <Btn label={w.cancel} tone="secondary" onPress={onCancel} />
      </View>
    </View>
  );
}

function AskEmail({ words: w, now, busy, onCancel, onGo }: { words: (typeof peopleWords)['hi']; now: string | null; busy: boolean; onCancel: () => void; onGo: (email: string | null) => void }): React.JSX.Element {
  const [email, setEmail] = useState('');
  const clean = cleanEmail(email);
  return (
    <View style={[styles.ask, { borderLeftColor: colors.em700 }]}>
      <Text style={styles.body}>{w.emailNote}</Text>
      <Field label={w.email}>
        <TextField label={w.email} value={email} onChangeText={setEmail} keyboardType="email-address" />
      </Field>
      <TypoHint value={email} onFix={setEmail} />
      <View style={styles.row}>
        <Btn label={w.emailSave} busy={busy} disabled={!clean} onPress={() => onGo(clean)} />
        {now ? <Btn label={w.emailRemove} tone="danger" onPress={() => onGo(null)} /> : null}
        <Btn label={w.cancel} tone="secondary" onPress={onCancel} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3] },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  ask: { gap: space[3], borderLeftWidth: 2, borderLeftColor: colors.danger, paddingLeft: space[3] },
  name: { fontSize: t.lg, fontWeight: '700', color: colors.ink },
  phone: { fontSize: t.body, color: colors.ink2, fontVariant: ['tabular-nums'] },
  body: { fontSize: t.body, color: colors.ink },
  small: { fontSize: t.sm, color: colors.ink3 },
  warn: { fontSize: t.sm, color: colors.warn },
  bad: { fontSize: t.sm, color: colors.danger },
});
