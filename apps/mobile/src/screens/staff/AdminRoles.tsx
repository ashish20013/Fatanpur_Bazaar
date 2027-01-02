import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { roleWords, WORK_REVIEW, type PersonRow, type PersonWorks, type Work } from '@fb/shared-types';
import { api } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { openLink } from '../../navigation/openLink';
import { AdminScreen, Btn, Card, Empty, Field, Pill, TextField } from '../../components/admin/AdminKit';
import { useLang } from '../../store/lang';
import { colors, font, space, type as t } from '../../theme/tokens';

/** C292 — find a person, then switch each kind of work on or off for him (same API as the website's /admin/roles). */
export default function AdminRolesScreen(): React.JSX.Element {
  const w = roleWords[useLang().lang === 'en' ? 'en' : 'hi'];
  const [q, setQ] = useState('');
  const [found, setFound] = useState<PersonRow[] | null>(null);
  const [who, setWho] = useState<PersonWorks | null>(null);
  const [ask, setAsk] = useState<{ work: Work; on: boolean } | null>(null);
  const [reason, setReason] = useState('');
  const { busy, err, ok, run } = useAdminAction();

  const open = (id: number): void =>
    void run(`open:${id}`, () => api.get<PersonWorks>(`/admin/people/${id}/works`), undefined, (p) => {
      setWho(p);
      setFound(null);
      setAsk(null);
    });
  const search = (): void =>
    void run('find', () => api.paged<PersonRow>('/admin/people', { q: q.trim() }), undefined, (r) => {
      setWho(null);
      setFound(r.items);
      if (r.items.length === 1) open(r.items[0]!.id);
    });
  const save = (): void => {
    if (!who || !ask) return;
    void run('save', () => api.put<PersonWorks>(`/admin/people/${who.id}/works/${ask.work}`, { on: ask.on, reason: reason.trim() }), w.saved, (p) => {
      setWho(p);
      setAsk(null);
      setReason('');
    });
  };
  const name = who?.name ?? who?.phone ?? '';

  return (
    <AdminScreen title={w.menu} err={err} ok={ok}>
      <Text style={styles.body}>{w.lead}</Text>
      <Field label={w.search}>
        <TextField label={w.search} value={q} onChangeText={setQ} />
      </Field>
      <Btn label={w.find} icon="search" busy={busy === 'find'} disabled={q.trim().length < 3} onPress={search} />
      {found?.length === 0 ? <Empty text={w.none} /> : null}
      {found?.map((p) => <Btn key={p.id} label={`${p.name ?? '—'} · ${p.phone}`} tone="secondary" onPress={() => open(p.id)} />)}

      {who ? (
        <Card>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{who.name ?? '—'}</Text>
              <Text style={styles.body}>{who.phone}</Text>
            </View>
            {who.isOwner ? <Pill text={w.owner} tone="ok" /> : null}
            {who.isActive ? null : <Pill text={w.blocked} tone="danger" />}
          </View>
          {who.works.map(({ work, state }) => (
            <View key={work} style={styles.work}>
              <View style={styles.row}>
                <Text style={[styles.name, { flex: 1 }]}>{w.works[work]}</Text>
                {state === 'ON' ? <Pill text={w.on} tone="ok" /> : null}
                {state === 'WAITING' ? <Btn label={w.review} tone="secondary" onPress={() => openLink(WORK_REVIEW[work])} /> : null}
                {(state === 'ON' || state === 'OFF') && who.isActive && !(who.isOwner && work === 'ADMIN') ? (
                  <Btn label={state === 'ON' ? w.take : w.give} tone={state === 'ON' ? 'secondary' : 'primary'} onPress={() => setAsk({ work, on: state === 'OFF' })} />
                ) : null}
              </View>
              {state === 'FORM' ? <Text style={styles.small}>{w.form}</Text> : null}
              {state === 'WAITING' ? <Text style={styles.small}>{w.waiting}</Text> : null}
              {ask?.work === work ? (
                <View style={styles.ask}>
                  <Text style={styles.body}>{(ask.on ? w.confirmGive : w.confirmTake)(name, w.works[work])}</Text>
                  <Field label={w.reason}>
                    <TextField label={w.reason} value={reason} onChangeText={setReason} />
                  </Field>
                  <View style={styles.row}>
                    <Btn label={ask.on ? w.give : w.take} busy={busy === 'save'} disabled={reason.trim().length < 3} onPress={save} />
                    <Btn label={w.cancel} tone="secondary" onPress={() => setAsk(null)} />
                  </View>
                </View>
              ) : null}
            </View>
          ))}
        </Card>
      ) : null}
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space[2] },
  name: { fontSize: t.body, fontFamily: font.bodySemi, color: colors.ink },
  body: { fontSize: t.base, color: colors.ink2 },
  small: { fontSize: t.sm, color: colors.ink2 },
  work: { borderTopWidth: 1, borderTopColor: colors.line, paddingVertical: space[2], gap: space[2], minHeight: 52, justifyContent: 'center' },
  ask: { gap: space[2], borderLeftWidth: 2, borderLeftColor: colors.em700, paddingLeft: space[3] },
});
