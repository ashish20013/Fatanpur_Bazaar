import React, { useCallback, useEffect, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { WORK_GROUPS, type KycDocument, type WorkAdCard, type WorkGroup, type WorkType } from '@fb/shared-types';
import { CONFIG } from '../../config';
import { accessTokenValue, api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Btn, Card, Check, Chips, Empty, Field, Pill, Row, TextField } from '../../components/admin/AdminKit';
import { colors, radius, space, type as t } from '../../theme/tokens';

type Ad = Omit<WorkAdCard, 'workerName' | 'village' | 'jobsDone'> & { type: string; on: boolean; hiddenReason: string | null };
type Worker = { id: number; name: string | null; active: boolean; available: boolean; village: string | null; jobsDone: number; papersWaiting: number; missing: string[]; ads: Ad[] };
type Kind = WorkType & { active: boolean; sortOrder: number };
const NEW: Kind = { id: 0, slug: '', group: 'HOME', nameHi: '', nameEn: '', hintHi: null, hintEn: null, people: 0, active: true, sortOrder: 50 };
const TABS = [{ key: 'workers', label: 'Workers' }, { key: 'types', label: 'Kinds of work' }] as const;
const GROUPS = WORK_GROUPS.map((key) => ({ key, label: { HOME: 'Home', BUILD: 'Building', FARM: 'Farm', OTHER: 'Other' }[key] }));

/** v2 P14e — services on the phone (partners.review), same as the website /admin/work. */
export default function AdminWorkScreen(): React.JSX.Element {
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>('workers');
  const [workers, setWorkers] = useState<Worker[] | null>(null);
  const [types, setTypes] = useState<Kind[]>([]);
  const [docs, setDocs] = useState<Record<number, KycDocument[]>>({});
  const [why, setWhy] = useState<Record<string, string>>({});
  const [f, setF] = useState<Kind | null>(null);
  const { busy, err, ok, setErr, run } = useAdminAction();
  const load = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([api.get<{ items: Worker[] }>('/admin/work/workers'), api.get<Kind[]>('/admin/work/types')]);
      setWorkers(a.items);
      setTypes(b);
    } catch (e) {
      setErr(errText(e, true));
    }
  }, [setErr]);
  useEffect(() => void load(), [load]);
  const papers = (id: number): void => void run(`p${id}`, () => api.get<KycDocument[]>(`/admin/work/workers/${id}/documents`), undefined, (x) => setDocs((d) => ({ ...d, [id]: x })));
  const review = (w: Worker, d: KycDocument, status: 'ACCEPTED' | 'REJECTED'): void =>
    void run(`d${d.id}`, () => api.post(`/admin/kyc-documents/${d.id}/review`, { status, note: why[`d${d.id}`]?.trim() || undefined }), `${d.kind} ${status.toLowerCase()}`, () => {
      papers(w.id);
      void load();
    });
  const saveType = (x: Kind, msg: string): void => {
    const body = { group: x.group, name: x.nameEn.trim(), nameHi: x.nameHi.trim(), hint: x.hintEn?.trim() || undefined, hintHi: x.hintHi?.trim() || undefined, active: x.active, sortOrder: x.sortOrder };
    void run(`t${x.id}`, () => (x.id ? api.put(`/admin/work/types/${x.id}`, body) : api.post('/admin/work/types', body)), msg, () => {
      setF(null);
      void load();
    });
  };
  return (
    <AdminScreen title="Services" err={err} ok={ok} loading={workers === null}>
      <Chips options={TABS} value={tab} onChange={setTab} />
      {tab === 'workers' ? (
        <>
          {workers?.length === 0 ? <Empty text="No workers yet." /> : null}
          {workers?.map((w) => (
            <Card key={w.id}>
              <Row label={`${w.name ?? '—'}${w.village ? ` · ${w.village}` : ''}`} value={<Pill text={!w.active ? 'Account off' : w.missing.length ? `Needs ${w.missing.join(', ')}` : w.available ? 'Taking work' : 'Not taking work'} tone={w.missing.length ? 'warn' : w.available && w.active ? 'ok' : 'muted'} />} strong />
              <Text style={styles.muted}>{w.jobsDone} jobs done{w.papersWaiting ? ` · ${w.papersWaiting} paper(s) to check` : ''}</Text>
              <Btn label="Papers" tone="secondary" busy={busy === `p${w.id}`} onPress={() => papers(w.id)} />
              {(docs[w.id] ?? []).map((d) => (
                <View key={d.id} style={styles.part}>
                  <Text style={styles.text}>
                    {d.kind} · {d.kind === 'AADHAAR' ? `ends ${d.docNo ?? '—'}` : (d.docNo ?? '—')} · {d.status}
                  </Text>
                  {d.mime.startsWith('image/') ? <Image source={{ uri: `${CONFIG.apiUrl.replace(/\/v1\/?$/, '')}${d.fileUrl}`, headers: { Authorization: `Bearer ${accessTokenValue() ?? ''}` } }} style={styles.photo} resizeMode="contain" accessibilityLabel={`${d.kind} photo`} /> : <Text style={styles.muted}>PDF — open it on the website.</Text>}
                  {d.status === 'PENDING' ? (
                    <>
                      <Btn label={`Accept ${d.kind}`} busy={busy === `d${d.id}`} onPress={() => review(w, d, 'ACCEPTED')} />
                      <TextField label={`Reason to reject ${d.kind}`} placeholder="Reason to reject" value={why[`d${d.id}`] ?? ''} onChangeText={(x) => setWhy({ ...why, [`d${d.id}`]: x })} />
                      <Btn label={`Reject ${d.kind}`} tone="danger" disabled={(why[`d${d.id}`] ?? '').trim().length < 3} busy={busy === `d${d.id}`} onPress={() => review(w, d, 'REJECTED')} />
                    </>
                  ) : null}
                </View>
              ))}
              {w.ads.map((a) => (
                <View key={a.id} style={styles.part}>
                  <Text style={styles.text}>
                    {a.title} · {a.type} · {a.price ? `₹${a.price} / ${a.unit.toLowerCase()}` : 'price by talk'}
                    {a.on ? '' : ' · paused'}
                  </Text>
                  {a.about ? <Text style={styles.muted}>{a.about}</Text> : null}
                  {a.hiddenReason ? (
                    <>
                      <Text style={styles.bad}>Hidden: {a.hiddenReason}</Text>
                      <Btn label="Show again" tone="secondary" busy={busy === `h${a.id}`} onPress={() => void run(`h${a.id}`, () => api.post(`/admin/work/ads/${a.id}/hide`, { reason: null }), 'Shown again', () => void load())} />
                    </>
                  ) : (
                    <>
                      <TextField label={`Reason to hide ${a.title}`} placeholder="Reason to hide (the worker sees it)" value={why[`a${a.id}`] ?? ''} onChangeText={(x) => setWhy({ ...why, [`a${a.id}`]: x })} />
                      <Btn label="Hide" tone="secondary" disabled={(why[`a${a.id}`] ?? '').trim().length < 3} busy={busy === `h${a.id}`} onPress={() => void run(`h${a.id}`, () => api.post(`/admin/work/ads/${a.id}/hide`, { reason: why[`a${a.id}`]!.trim() }), 'Hidden from customers', () => void load())} />
                    </>
                  )}
                </View>
              ))}
            </Card>
          ))}
        </>
      ) : (
        <>
          {f ? (
            <Card>
              <Field label="Name (Hindi)"><TextField label="Name (Hindi)" value={f.nameHi} onChangeText={(x) => setF({ ...f, nameHi: x })} /></Field>
              <Field label="Name (English)"><TextField label="Name (English)" value={f.nameEn} onChangeText={(x) => setF({ ...f, nameEn: x })} /></Field>
              <Field label="Small line (Hindi)"><TextField label="Small line (Hindi)" value={f.hintHi ?? ''} onChangeText={(x) => setF({ ...f, hintHi: x })} /></Field>
              <Field label="Small line (English)"><TextField label="Small line (English)" value={f.hintEn ?? ''} onChangeText={(x) => setF({ ...f, hintEn: x })} /></Field>
              <Chips<WorkGroup> options={GROUPS} value={f.group} onChange={(group) => setF({ ...f, group })} />
              <Field label="Order"><TextField label="Order" keyboardType="number-pad" value={String(f.sortOrder)} onChangeText={(x) => setF({ ...f, sortOrder: Number(x.replace(/\D/g, '').slice(0, 4)) })} /></Field>
              <Btn label="Save" disabled={f.nameHi.trim().length < 2 || f.nameEn.trim().length < 2} busy={busy === `t${f.id}`} onPress={() => saveType(f, 'Saved')} />
              <Btn label="Close" tone="secondary" onPress={() => setF(null)} />
            </Card>
          ) : (
            <Btn label="Add a kind of work" onPress={() => setF(NEW)} />
          )}
          {types.map((x) => (
            <Card key={x.id}>
              <Check label={`${x.nameHi} · ${x.nameEn} · ${x.people} people`} checked={x.active} disabled={busy !== null} onChange={(active) => saveType({ ...x, active }, active ? 'Turned on' : 'Turned off')} />
              <Btn label="Edit" tone="secondary" onPress={() => setF(x)} />
            </Card>
          ))}
        </>
      )}
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  muted: { fontSize: t.sm, color: colors.ink2 },
  text: { fontSize: t.body, color: colors.ink },
  bad: { fontSize: t.sm, color: colors.danger },
  part: { gap: space[2], borderTopWidth: 1, borderTopColor: colors.line, paddingTop: space[2] },
  photo: { width: '100%', height: 220, borderRadius: radius.md, backgroundColor: colors.paper2 },
});
