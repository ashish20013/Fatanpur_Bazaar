import React, { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { isMapSetting, mapAdminWords, mapTestNote, type MapAdminStatus, type MapSku } from '@fb/shared-types';
import { api, errText } from '../../services/api';
import { askMode } from '../../store/mapMode';
import { useAdminAction } from '../../hooks/useAdminAction';
import { Btn, Card, Field, Pill, Row, TextField } from '../../components/admin/AdminKit';
import { LiveMap } from '../../components/map/LiveMap';
import { colors, space } from '../../theme/tokens';
import { SettingRows } from './AdminSettings';
import { onPull } from '../../hooks/usePull';

const t = mapAdminWords.en;
const n = (x: number): string => x.toLocaleString('en-IN');
const when = (iso: string): string => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

/** C253 — which map is on, why, and how much of Google's free share is left; keys and limits below. The owner only. */
export default function AdminMapsScreen(): React.JSX.Element {
  return <SettingRows title={t.title} keep={isMapSetting} head={<Status />} />;
}

function Status(): React.JSX.Element | null {
  const [s, setS] = useState<MapAdminStatus | null>(null);
  const [used, setUsed] = useState<Record<MapSku, string>>({ web_map: '', routes: '' });
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const { busy, err, setErr, run } = useAdminAction();
  const load = useCallback(() => api.get<MapAdminStatus>('/admin/maps').then(setS, (e) => setErr(errText(e, true))), [setErr]);
  useEffect(() => {
    void load();
    const offPull = onPull(() => void load());
    const i = setInterval(() => void load(), 30_000);
    return () => {
      offPull();
      clearInterval(i);
    };
  }, [load]);
  const after = (): void => {
    void load();
    void askMode();
  };
  if (!s) return err ? <Text style={{ color: colors.danger }}>{err}</Text> : null;
  const list: [string, boolean][] = [[t.keyWeb, s.keys.web], [t.keyAndroid, s.keys.android], [t.keyServer, s.keys.server], [t.counter, s.switchOk], [t.road, s.backup.road === 'VALHALLA']];

  return (
    <View style={{ gap: space[3] }}>
      <Card>
        <Row label={t.now} value={<Pill text={s.mode === 'GOOGLE' ? 'Google Maps' : t.osm} tone={s.mode === 'GOOGLE' ? 'ok' : 'warn'} />} />
        {s.reason ? <Text style={{ color: colors.ink }}>{t.why[s.reason]}{s.until ? `. ${t.back(when(s.until))}` : ''}</Text> : null}
        {s.usage.map((u) => (
          <View key={u.sku} style={{ gap: 4, marginTop: space[2] }}>
            <Text style={{ fontWeight: '700', color: colors.ink }}>{t.sku[u.sku]}</Text>
            <View style={{ height: 12, borderRadius: 6, overflow: 'hidden', backgroundColor: colors.paper }}>
              <View style={{ height: 12, width: `${Math.min(100, (u.month / u.free) * 100)}%`, backgroundColor: u.month >= u.monthLimit ? colors.danger : colors.g700 }} />
              <View style={{ position: 'absolute', top: 0, bottom: 0, width: 2, left: `${(u.monthLimit / u.free) * 100}%`, backgroundColor: colors.ink }} />
            </View>
            <Text style={{ color: colors.ink2 }}>{t.month(n(u.month), n(u.monthLimit), n(u.free))}</Text>
            <Text style={{ color: colors.ink2 }}>{t.day(n(u.day), n(u.dayLimit))} · {t.mine(n(u.mine))}</Text>
          </View>
        ))}
        {s.monthEnds ? <Text style={{ color: colors.ink2 }}>{t.resets(when(s.monthEnds))} · {t.appFree}</Text> : null}
        <Btn
          label={t.test}
          busy={busy === 'test'}
          onPress={() =>
            void run('test', async () => {
              const r = await api.post<{ ok: boolean; m: number | null; why: keyof typeof t.why | null }>('/admin/maps/test', {});
              setSaid(r.ok ? { ok: true, text: t.testOk(((r.m ?? 0) / 1000).toFixed(1)) } : { ok: false, text: mapTestNote('en', r.why) });
            }, 'Tested', after)
          }
        />
        {said ? <Text style={{ color: said.ok ? colors.g700 : colors.danger, fontWeight: '700' }}>{said.text}</Text> : null}
        {s.reason && s.reason !== 'OFF' && s.reason !== 'KEYS' ? <Btn label={t.resume} tone="secondary" busy={busy === 'resume'} onPress={() => void run('resume', () => api.post('/admin/maps/resume', {}), 'Asked', after)} /> : null}
        <Btn label={s.reason === 'OFF' ? t.toAuto : t.toOsm} tone="secondary" busy={busy === 'mode'} onPress={() => void run('mode', () => api.put('/admin/settings', { changes: { map_mode: s.reason === 'OFF' ? 'AUTO' : 'OSM' } }), 'Saved', after)} />
        {err ? <Text style={{ color: colors.danger }}>{err}</Text> : null}
      </Card>
      <Card>
        <Text style={{ fontWeight: '700', fontSize: 16, color: colors.ink }}>{t.list}</Text>
        {list.map(([name, ok]) => <Row key={name} label={name} value={<Pill text={ok ? t.yes : t.no} tone={ok ? 'ok' : 'warn'} />} />)}
        <Text style={{ fontWeight: '700', color: colors.ink, marginTop: space[2] }}>{t.howTitle}</Text>
        {t.how.map((x, i) => <Text key={x} style={{ color: colors.ink2 }}>{i + 1}. {x}</Text>)}
      </Card>
      <Card>
        <Text style={{ fontWeight: '700', color: colors.ink }}>{t.raise}</Text>
        <Text style={{ color: colors.ink2 }}>{t.raiseHelp}</Text>
        {(['web_map', 'routes'] as const).map((k) => (
          <Field key={k} label={t.sku[k]}>
            <TextField value={used[k]} onChangeText={(v) => setUsed((o) => ({ ...o, [k]: v.replace(/\D/g, '').slice(0, 7) }))} keyboardType="number-pad" />
            {used[k] ? <Btn label={t.raiseGo} tone="secondary" busy={busy === k} onPress={() => void run(k, () => api.post('/admin/maps/raise', { sku: k, used: Number(used[k]) }), 'Saved', after)} /> : null}
          </Field>
        ))}
      </Card>
      <Card>
        <Text style={{ fontWeight: '700', color: colors.ink }}>{t.preview}</Text>
        <LiveMap label={t.preview} height={200} markers={[{ lat: 25.742, lng: 81.954, kind: 'pickup', label: '' }]} />
      </Card>
    </View>
  );
}
