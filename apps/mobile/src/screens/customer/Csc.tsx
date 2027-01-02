import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, Text } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { needsPoster, type BoardRights, type PosterKind } from '@fb/shared-types';
import { kit, Picks, useBoard } from '../../components/board/kit';
import { Button } from '../../components/Button';
import { ErrorState } from '../../components/EmptyState';
import { Input } from '../../components/Input';
import { KycDocs } from '../../components/KycDocs';
import { ListRowSkeleton } from '../../components/Skeleton';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { useAuth } from '../../store/auth';
import { usePull } from '../../hooks/usePull';

/** C273 — a CSC centre, a teacher or an organisation: register, send the papers, see the answer, post. */
export default function CscScreen({ navigation }: NativeStackScreenProps<CustomerStackParamList, 'Csc'>): React.JSX.Element {
  const { L, w } = useBoard();
  const { user } = useAuth();
  const [r, setR] = useState<BoardRights | null>(null);
  const [f, setF] = useState({ kind: 'CSC' as PosterKind, name: '', centreNo: '', villageText: '', about: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const x = await api.get<BoardRights>('/board/rights');
      setR(x);
      if (x.poster) setF({ kind: x.poster.kind, name: x.poster.name, centreNo: x.poster.centreNo ?? '', villageText: x.poster.villageText, about: x.poster.about ?? '' });
      setErr(null);
    } catch (e) {
      setErr(errText(e));
    }
  }, []);
  // the register form is open until there is an answer on it: no pull then, it would empty the fields
  const filling = !r || (!r.canPost.some(needsPoster) && (!r.poster || r.poster.status === 'REJECTED'));
  const pull = usePull(filling ? null : load);
  useEffect(() => navigation.setOptions({ title: w.cscTitle }), [navigation, w]);
  useFocusEffect(
    useCallback(() => {
      if (user) void load();
      else navigation.replace('Phone', { then: { name: 'Csc' } });
    }, [load, navigation, user]),
  );
  if (err && !r) return <ErrorState message={err} onRetry={() => void load()} />;
  if (!r) return <ListRowSkeleton />;
  const p = r.poster;
  const may = r.canPost.filter(needsPoster);
  const csc = f.kind === 'CSC';
  const send = async (): Promise<void> => {
    const empty = f.name.trim().length < 3 ? (csc ? w.cscName : w.otherName) : csc && !/^[A-Za-z0-9]{6,20}$/.test(f.centreNo.trim()) ? w.cscNo : f.villageText.trim().length < 2 ? w.village : null;
    if (empty) return setErr(w.fill(empty));
    setBusy(true);
    setErr(null);
    try {
      await api.post('/board/poster', { kind: f.kind, name: f.name.trim(), ...(csc ? { centreNo: f.centreNo.trim() } : {}), villageText: f.villageText.trim(), about: f.about.trim() || null });
      await load();
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <ScrollView refreshControl={pull} contentContainerStyle={kit.screen} keyboardShouldPersistTaps="handled">
      {p ? <Text style={p.status === 'APPROVED' ? kit.good : kit.warn}>{`${p.name}: ${w.posterStatus[p.status]}${p.reason ? `. ${p.reason}` : ''}`}</Text> : <Text style={kit.body}>{w.cscIntro}</Text>}
      {may.map((k) => (
        <Button key={k} label={w.add[k]} onPress={() => navigation.navigate('BoardEdit', { kind: k })} />
      ))}
      {may.length ? <Button label={w.mine} variant="secondary" onPress={() => navigation.navigate('MyPosts')} /> : null}
      {p?.status === 'PENDING' ? (
        <>
          <Text style={kit.body}>{w.cscPapers}</Text>
          <KycDocs lang={L} kinds={p.kind === 'CSC' ? ['CSC_ID', 'AADHAAR'] : ['AADHAAR']} all />
        </>
      ) : null}
      {!may.length && (!p || p.status === 'REJECTED') ? (
        <>
          <Picks value={f.kind} all={['CSC', 'OTHER'] as const} label={w.cscKind} onPick={(k) => k && setF({ ...f, kind: k })} />
          <Input label={csc ? w.cscName : w.otherName} value={f.name} maxLength={120} onChangeText={(name) => setF({ ...f, name })} />
          {csc ? <Input label={w.cscNo} value={f.centreNo} maxLength={20} onChangeText={(centreNo) => setF({ ...f, centreNo })} /> : null}
          <Input label={w.village} value={f.villageText} maxLength={120} onChangeText={(villageText) => setF({ ...f, villageText })} />
          <Input label={`${w.cscAbout} (${w.optional})`} value={f.about} maxLength={500} multiline onChangeText={(about) => setF({ ...f, about })} />
          {err ? <Text accessibilityRole="alert" style={kit.bad}>{err}</Text> : null}
          <Button label={w.register} loading={busy} onPress={() => void send()} />
        </>
      ) : null}
    </ScrollView>
  );
}
