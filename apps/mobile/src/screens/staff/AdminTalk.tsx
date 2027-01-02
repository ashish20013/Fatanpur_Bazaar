import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { TALK_BY, TALK_OF_WORK, TALK_SERVICES, TALK_SPEC, TALK_WATCH, talkByLabel, talkWords, type PersonRow, type TalkAdminView, type TalkRule, type TalkScope, type TalkService } from '@fb/shared-types';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Btn, Card, Chips, Empty, Field, Notice, TextField } from '../../components/admin/AdminKit';
import { useLang } from '../../store/lang';
import { colors, font, space, type as t } from '../../theme/tokens';

type L = 'hi' | 'en';
const blank = (service: TalkService, scope: TalkScope, refKey = ''): TalkRule => ({ service, scope, refKey, chat: null, call: null, watch: null, handlerId: null });
const same = (a: TalkRule, b: Pick<TalkRule, 'service' | 'scope' | 'refKey'>): boolean => a.service === b.service && a.scope === b.scope && a.refKey === b.refKey;

/** One rule; each press is saved. '' = no choice of its own. */
function RuleBox({ rule, lang, handlers, onSaved }: { rule: TalkRule; lang: L; handlers?: { id: number; name: string }[]; onSaved: (r: TalkRule) => void }): React.JSX.Element {
  const w = talkWords[lang];
  const spec = TALK_SPEC[rule.service];
  const whole = rule.scope === 'ALL';
  const [err, setErr] = useState<string | null>(null);
  const save = (n: TalkRule): void => void api.put('/admin/talk-rules', n).then(() => { setErr(null); onSaved(n); }, (e: unknown) => setErr(errText(e, lang === 'en')));
  const by = (k: 'chat' | 'call'): React.JSX.Element => (
    <Field label={w[k]}>
      <Chips
        options={[...(whole ? [] : [{ key: '' as const, label: w.same }]), ...TALK_BY.map((v) => ({ key: whole && v === spec.base[k] ? ('' as const) : v, label: talkByLabel(w, lang, rule.service, v) }))]}
        value={rule[k] ?? ''}
        onChange={(v) => save({ ...rule, [k]: v || null })}
      />
    </Field>
  );
  return (
    <View style={{ gap: space[2] }}>
      {by('chat')}
      {spec.noCall ? <Text style={styles.small}>{w.noCall}</Text> : by('call')}
      {spec.private ? null : (
        <Field label={w.watch}>
          <Chips options={[...(whole ? [] : [{ key: '' as const, label: w.same }]), ...TALK_WATCH.map((v) => ({ key: whole && v === 'STUCK' ? ('' as const) : v, label: w.watchBy[v] }))]} value={rule.watch ?? ''} onChange={(v) => save({ ...rule, watch: v || null })} />
        </Field>
      )}
      {handlers?.length ? (
        <Field label={w.handler}>
          <Chips options={[{ key: '', label: whole ? w.everybody : w.same }, ...handlers.map((h) => ({ key: String(h.id), label: h.name }))]} value={rule.handlerId ? String(rule.handlerId) : ''} onChange={(v) => save({ ...rule, handlerId: v ? Number(v) : null })} />
        </Field>
      ) : null}
      <Notice err={err} />
    </View>
  );
}

/** C301 — who may write to whom and call whom: the same page as the website's /admin/talk. */
export default function AdminTalkScreen(): React.JSX.Element {
  const lang: L = useLang().lang === 'en' ? 'en' : 'hi';
  const w = talkWords[lang];
  const [v, setV] = useState<TalkAdminView | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<PersonRow[] | null>(null);
  const [person, setPerson] = useState<{ id: string; name: string } | null>(null);
  const { busy, err, ok, setErr, run } = useAdminAction();
  const load = useCallback(() => void api.get<TalkAdminView>('/admin/talk-rules').then(setV, (e: unknown) => setErr(errText(e, true))), [setErr]);
  useEffect(load, [load]);
  const rule = (s: TalkService, scope: TalkScope, key = ''): TalkRule => v?.rules.find((r) => same(r, { service: s, scope, refKey: key })) ?? blank(s, scope, key);
  const put = (n: TalkRule): void => setV((o) => o && { ...o, rules: [...o.rules.filter((r) => !same(r, n)), ...(n.chat || n.call || n.watch || n.handlerId ? [n] : [])] });
  const people = v?.rules.filter((r) => r.scope === 'LISTING') ?? [];
  return (
    <AdminScreen title={w.menu} err={err} ok={ok} loading={!v} onRefresh={load}>
      <Text style={styles.body}>{w.lead}</Text>
      <Text style={styles.body}>{w.order}</Text>
      <Text style={styles.small}>{w.watchNote}</Text>
      {v
        ? TALK_SERVICES.map((s) => {
            const cats = v.categories[s] ?? [];
            return (
              <Card key={s}>
                <Text style={styles.name}>{TALK_SPEC[s][lang]}</Text>
                <RuleBox rule={rule(s, 'ALL')} lang={lang} handlers={v.handlers} onSaved={put} />
                {cats.length ? <Btn label={`${w.categories} (${cats.length})`} tone="secondary" onPress={() => setOpen(open === s ? null : s)} /> : null}
                {open === s
                  ? cats.map((c) => (
                      <View key={c.key} style={styles.cat}>
                        <Text style={styles.strong}>{c[lang]}</Text>
                        <RuleBox rule={rule(s, 'CATEGORY', c.key)} lang={lang} onSaved={put} />
                      </View>
                    ))
                  : null}
              </Card>
            );
          })
        : null}
      <Card>
        <Text style={styles.name}>{w.people}</Text>
        <Text style={styles.body}>{w.peopleLead}</Text>
        <Field label={w.find}>
          <TextField label={w.find} value={q} onChangeText={setQ} />
        </Field>
        <Btn label={w.find} icon="search" busy={busy === 'find'} disabled={q.trim().length < 2} onPress={() => void run('find', () => api.paged<PersonRow>('/admin/people', { q: q.trim() }), undefined, (r) => setFound(r.items))} />
        {found?.map((p) => <Btn key={p.id} label={p.name ?? `#${p.id}`} tone="secondary" onPress={() => { setPerson({ id: String(p.id), name: p.name ?? `#${p.id}` }); setFound(null); setQ(''); }} />)}
        {person ? (
          <View style={styles.cat}>
            <Text style={styles.strong}>{person.name}</Text>
            {TALK_SERVICES.map((s) => (
              <View key={s} style={{ gap: space[1] }}>
                <Btn label={TALK_SPEC[s][lang]} tone="secondary" onPress={() => setOpen(open === `p${s}` ? null : `p${s}`)} />
                {open === `p${s}` ? <RuleBox rule={rule(s, 'LISTING', person.id)} lang={lang} onSaved={put} /> : null}
              </View>
            ))}
          </View>
        ) : null}
        {v && !people.length && !person ? <Empty text={w.none} /> : null}
        {people.map((r) => (
          <View key={`${r.service}:${r.refKey}`} style={styles.cat}>
            <Text style={styles.strong}>
              {v?.people[r.refKey] ?? (person?.id === r.refKey ? person.name : `#${r.refKey}`)} · {TALK_SPEC[r.service][lang]}
            </Text>
            <RuleBox rule={r} lang={lang} onSaved={put} />
          </View>
        ))}
      </Card>
    </AdminScreen>
  );
}

/** The same choice on the approval screen, for the one person being approved. */
export function TalkForPerson({ userId, work }: { userId: number; work: keyof typeof TALK_OF_WORK }): React.JSX.Element {
  const w = talkWords.en;
  const [rules, setRules] = useState<TalkRule[] | null>(null);
  if (!rules) return <Btn label={w.approve} tone="secondary" onPress={() => void api.get<TalkRule[]>(`/admin/talk-rules/person/${userId}`).then(setRules, () => setRules([]))} />;
  return (
    <View style={{ gap: space[3] }}>
      {TALK_OF_WORK[work].map((s) => (
        <View key={s} style={styles.cat}>
          <Text style={styles.strong}>{TALK_SPEC[s].en}</Text>
          <RuleBox rule={rules.find((r) => r.service === s) ?? blank(s, 'LISTING', String(userId))} lang="en" onSaved={(n) => setRules([...rules.filter((r) => r.service !== s), n])} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  name: { fontFamily: font.bodySemi, fontSize: t.lg, color: colors.ink },
  strong: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ink },
  body: { fontSize: t.body, color: colors.ink2 },
  small: { fontSize: t.sm, color: colors.ink3 },
  cat: { gap: space[2], borderTopWidth: 1, borderTopColor: colors.line, paddingTop: space[3] },
});
