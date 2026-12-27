import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { launchImageLibrary } from 'react-native-image-picker';
import { PAPERS_WITH_NUMBER, RIDE_DOC_KINDS, RIDE_DOCS_WITH_EXPIRY, RIDE_MAX_SEATS, RIDE_VEHICLE_KINDS, paperNumberError, type RideDocKind, type RideVehicle, type RideVehicleKind } from '@fb/shared-types';
import { PhotoPick } from '../../components/ServiceFeedback';
import { Button } from '../../components/Button';
import { api, errText } from '../../services/api';
import { filePart } from '../../services/filePart';
import { rideVehiclesDict } from '../../i18n/rideVehicles';
import { useLang } from '../../store/lang';
import { colors, font, radius, space, type as t } from '../../theme/tokens';

const pad = (n: string): string => n.padStart(2, '0');
const todayIst = (): string => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);

/** v2 P10a (C162) — the rider's ride vehicles (same as the website /delivery/vehicles). The server decides "ready". */
export default function RideVehiclesScreen(): React.JSX.Element {
  const { staffLang } = useLang();
  const lang = staffLang === 'en' ? 'en' : 'hi';
  const d = rideVehiclesDict[lang];
  const [list, setList] = useState<RideVehicle[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ kind: 'BIKE' as RideVehicleKind, regNo: '', model: '', colour: '', seats: '1' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => {
    try {
      const l = await api.get<RideVehicle[]>('/rider/ride-vehicles');
      setList(l);
      if (l.length === 0) setAdding(true);
    } catch (e) {
      setErr(errText(e));
      setList([]);
    }
  }, []);
  useEffect(() => void load(), [load]);

  const add = async (): Promise<void> => {
    setErr(null);
    setBusy(true);
    try {
      const seats = RIDE_MAX_SEATS[f.kind] === 1 ? 1 : Math.max(1, Math.min(RIDE_MAX_SEATS[f.kind], Number(f.seats) || 1));
      await api.post('/rider/ride-vehicles', { kind: f.kind, regNo: f.regNo, model: f.model, colour: f.colour || undefined, seats });
      setAdding(false);
      setF({ kind: 'BIKE', regNo: '', model: '', colour: '', seats: '1' });
      await load();
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={{ padding: space[4], gap: space[3] }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }} colors={[colors.g700]} />}>
      <Text style={styles.h1}>{d.title}</Text>
      <Text style={styles.help}>{d.intro}</Text>
      {list && list.length === 0 && !adding ? <Text style={styles.body}>{d.none}</Text> : null}
      {(list ?? []).map((v) => (
        <Vehicle key={v.id} v={v} lang={lang} onChange={load} />
      ))}
      {adding ? (
        <View style={styles.card}>
          <View style={styles.row}>
            {RIDE_VEHICLE_KINDS.map((k) => (
              <Pressable key={k} accessibilityRole="radio" accessibilityState={{ selected: f.kind === k }} onPress={() => setF({ ...f, kind: k, seats: RIDE_MAX_SEATS[k] === 1 ? '1' : f.seats })} style={[styles.chip, f.kind === k && styles.chipOn]}>
                <Text style={[styles.chipText, f.kind === k && styles.chipTextOn]}>{d.kind[k]}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.label}>{d.regNo}</Text>
          <TextInput style={styles.input} value={f.regNo} onChangeText={(x) => setF({ ...f, regNo: x.toUpperCase() })} autoCapitalize="characters" maxLength={16} accessibilityLabel={d.regNo} />
          <Text style={styles.label}>{d.model}</Text>
          <TextInput style={styles.input} value={f.model} onChangeText={(x) => setF({ ...f, model: x })} maxLength={60} accessibilityLabel={d.model} />
          <Text style={styles.label}>{d.colour}</Text>
          <TextInput style={styles.input} value={f.colour} onChangeText={(x) => setF({ ...f, colour: x })} maxLength={30} accessibilityLabel={d.colour} />
          {RIDE_MAX_SEATS[f.kind] > 1 ? (
            <>
              <Text style={styles.label}>{d.seats}</Text>
              <TextInput style={styles.input} value={f.seats} onChangeText={(x) => setF({ ...f, seats: x.replace(/\D/g, '').slice(0, 1) })} keyboardType="number-pad" accessibilityLabel={d.seats} />
            </>
          ) : null}
          {err ? <Text style={styles.err}>{err}</Text> : null}
          <Button label={d.save} loading={busy} onPress={() => void add()} />
        </View>
      ) : (list?.length ?? 0) < 3 ? (
        <Button label={`+ ${d.add}`} variant="secondary" onPress={() => setAdding(true)} />
      ) : null}
    </ScrollView>
  );
}

function Vehicle({ v, lang, onChange }: { v: RideVehicle; lang: 'hi' | 'en'; onChange: () => Promise<void> }): React.JSX.Element {
  const d = rideVehiclesDict[lang];
  const [kind, setKind] = useState<RideDocKind>(v.missing[0] ?? 'RC');
  const [docNo, setDocNo] = useState('');
  const [dd, setDd] = useState('');
  const [mm, setMm] = useState('');
  const [yy, setYy] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const needsExp = RIDE_DOCS_WITH_EXPIRY.includes(kind);

  const pick = async (): Promise<void> => {
    setMsg(null);
    const wrong = PAPERS_WITH_NUMBER.includes(kind) ? paperNumberError(kind, docNo, v.regNo) : null;
    if (wrong) return setMsg({ ok: false, text: wrong[lang] });
    let expiresOn: string | undefined;
    if (needsExp) {
      expiresOn = `${yy}-${pad(mm)}-${pad(dd)}`;
      const ok = /^\d{4}-\d{2}-\d{2}$/.test(expiresOn) && !Number.isNaN(Date.parse(expiresOn)) && new Date(expiresOn).toISOString().slice(0, 10) === expiresOn && expiresOn >= todayIst();
      if (!ok) return setMsg({ ok: false, text: d.badDate });
    }
    const r = await launchImageLibrary({ mediaType: 'photo', quality: 0.8, maxWidth: 2000, maxHeight: 2000, selectionLimit: 1 });
    const a = r.assets?.[0];
    if (r.didCancel || !a?.uri) return;
    if ((a.fileSize ?? 0) > 5 * 1024 * 1024) return setMsg({ ok: false, text: d.upTooBig });
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('kind', kind);
      if (docNo.trim()) fd.append('docNo', docNo.trim());
      if (expiresOn) fd.append('expiresOn', expiresOn);
      fd.append('file', (await filePart(a.uri, a.fileName ?? 'photo.jpg', a.type ?? 'image/jpeg')) as Blob);
      await api.upload(`/rider/ride-vehicles/${v.id}/docs`, fd);
      setMsg({ ok: true, text: d.sent });
      setDocNo('');
      setDd('');
      setMm('');
      setYy('');
      await onChange();
    } catch (e) {
      setMsg({ ok: false, text: errText(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.card} accessibilityLabel={v.regNo}>
      <View style={[styles.row, { justifyContent: 'space-between' }]}>
        <Text style={styles.h2}>
          {d.kind[v.kind]} · {v.regNo}
        </Text>
        <Text style={styles.help}>{d.status[v.status]}</Text>
      </View>
      <Text style={styles.help}>
        {v.model}
        {v.colour ? ` · ${v.colour}` : ''}
      </Text>
      <PhotoPick lang={lang} subject="VEHICLE" id={v.id} name={`${d.kind[v.kind]} ${v.model}`} />
      {v.reviewNote && v.status !== 'APPROVED' ? <Text style={styles.err}>{d.note(v.reviewNote)}</Text> : null}
      <Text style={[styles.verdict, v.ready ? styles.verdictOk : styles.verdictNo]}>{v.ready ? d.ready : v.missing.length ? d.notReady(v.missing.map((k) => d.doc[k]).join(', ')) : d.waitApproval}</Text>
      {v.expiringSoon.map((e) => (
        <Text key={e.kind} style={styles.err}>
          {d.expiring(d.doc[e.kind], e.expiresOn)}
        </Text>
      ))}
      {v.docs.map((x) => (
        <View key={x.id} style={styles.docRow}>
          <Text style={[styles.body, { flex: 1 }]}>
            {d.doc[x.kind]}
            {x.expiresOn ? ` · ${d.until(x.expiresOn)}` : ''}
          </Text>
          <Text style={[styles.help, x.status === 'REJECTED' && { color: colors.danger }, x.status === 'ACCEPTED' && { color: colors.ok }]}>{d.docStatus[x.status]}</Text>
          {x.status === 'REJECTED' && x.reviewNote ? <Text style={[styles.err, { width: '100%' }]}>{d.note(x.reviewNote)}</Text> : null}
        </View>
      ))}
      {v.status !== 'ARCHIVED' ? (
        <View style={{ gap: space[2], borderTopWidth: 1, borderTopColor: colors.line, paddingTop: space[2] }}>
          <Text style={styles.label}>{d.addDoc}</Text>
          <View style={styles.row}>
            {RIDE_DOC_KINDS.map((k) => (
              <Pressable key={k} accessibilityRole="radio" accessibilityState={{ selected: kind === k }} onPress={() => setKind(k)} style={[styles.chip, kind === k && styles.chipOn]}>
                <Text style={[styles.chipText, kind === k && styles.chipTextOn]}>{d.doc[k]}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.label}>{kind === 'AADHAAR' ? d.docNo4 : d.docNo}</Text>
          <TextInput style={styles.input} value={docNo} onChangeText={(x) => setDocNo(x.toUpperCase())} autoCapitalize="characters" keyboardType={kind === 'AADHAAR' ? 'number-pad' : 'default'} maxLength={kind === 'AADHAAR' ? 4 : 40} accessibilityLabel={kind === 'AADHAAR' ? d.docNo4 : d.docNo} />
          {kind === 'AADHAAR' ? <Text style={styles.help}>{d.aadhaarHelp}</Text> : null}
          {needsExp ? (
            <>
              <Text style={styles.label}>{d.expiresOn}</Text>
              <View style={styles.row}>
                <TextInput style={[styles.input, styles.dateBox]} value={dd} onChangeText={(x) => setDd(x.replace(/\D/g, '').slice(0, 2))} keyboardType="number-pad" accessibilityLabel={d.day} placeholder={d.day} />
                <TextInput style={[styles.input, styles.dateBox]} value={mm} onChangeText={(x) => setMm(x.replace(/\D/g, '').slice(0, 2))} keyboardType="number-pad" accessibilityLabel={d.month} placeholder={d.month} />
                <TextInput style={[styles.input, styles.dateBox, { flex: 1.4 }]} value={yy} onChangeText={(x) => setYy(x.replace(/\D/g, '').slice(0, 4))} keyboardType="number-pad" accessibilityLabel={d.year} placeholder={d.year} />
              </View>
            </>
          ) : null}
          <Button label={d.pickFile} variant="secondary" loading={busy} onPress={() => void pick()} />
          {msg ? <Text style={msg.ok ? styles.ok : styles.err}>{msg.text}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  h1: { fontFamily: font.bodySemi, fontSize: t.xl, color: colors.ink },
  h2: { fontFamily: font.bodySemi, fontSize: t.lg, color: colors.ink, flexShrink: 1 },
  body: { fontSize: t.base, color: colors.ink },
  help: { fontSize: t.sm, color: colors.ink3 },
  label: { fontFamily: font.bodySemi, fontSize: t.base, color: colors.ink },
  card: { gap: space[2], borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, padding: space[3], backgroundColor: colors.card },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], alignItems: 'center' },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space[3], borderWidth: 1, borderColor: colors.line2, borderRadius: radius.full, backgroundColor: colors.card },
  chipOn: { borderColor: colors.g700, backgroundColor: colors.g50 },
  chipText: { fontSize: t.sm, color: colors.ink },
  chipTextOn: { color: colors.g800, fontFamily: font.bodySemi },
  input: { minHeight: 48, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.md, paddingHorizontal: space[3], fontSize: t.base, color: colors.ink, backgroundColor: colors.card },
  dateBox: { flex: 1, minWidth: 70 },
  verdict: { padding: space[2], borderWidth: 1, borderRadius: radius.md, fontFamily: font.bodySemi, fontSize: t.base },
  verdictOk: { borderColor: colors.g600, backgroundColor: colors.g50, color: colors.g800 },
  verdictNo: { borderColor: colors.warn, backgroundColor: colors.paper, color: colors.ink },
  docRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2], paddingVertical: space[1], borderBottomWidth: 1, borderBottomColor: colors.line },
  err: { fontSize: t.sm, color: colors.danger },
  ok: { fontSize: t.sm, color: colors.ok },
});
