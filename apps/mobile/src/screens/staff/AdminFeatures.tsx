import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  ALL_VERTICALS,
  FEATURES,
  SENSITIVE,
  VERTICAL_LABEL_EN,
  VERTICAL_SETTING_KEY,
  featureSettingKey,
} from '@fb/shared-types';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Btn, Card, Pill } from '../../components/admin/AdminKit';
import { colors, font, space, type as t } from '../../theme/tokens';

interface Row {
  key: string;
  label: string;
  hint: string;
}

/**
 * v2 P2.2 — the owner's switchboard, app twin of the website's /admin/features. Only the global
 * admin sees it in the menu; the API refuses these keys from anyone else, which is the real lock.
 * Two taps per switch (Switch → Yes) because one stray tap here can hide a whole category.
 */
export default function AdminFeaturesScreen(): React.JSX.Element {
  const [values, setValues] = useState<Record<string, string | null> | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const { busy, err, ok, setErr, run } = useAdminAction();

  const load = useCallback(async () => {
    try {
      const rows = await api.get<{ key: string; value: string | null }[]>('/admin/settings');
      setValues(Object.fromEntries(rows.map((r) => [r.key, r.value])));
    } catch (e) {
      setErr(errText(e, true));
      setValues({});
    }
  }, [setErr]);

  useEffect(() => {
    void load();
  }, [load]);

  const on = (k: string): boolean => values?.[k] === '1';
  const toggle = (r: Row): void => {
    const next = on(r.key) ? '0' : '1';
    setPending(null);
    void run(
      r.key,
      () => api.put('/admin/settings', { changes: { [r.key]: next } }),
      `${r.label} is now ${next === '1' ? 'ON' : 'OFF'}.`,
      () => void load(),
    );
  };

  const health = new Set<string>(SENSITIVE.flatMap((x) => [x.web, x.app]));
  const healthRows: Row[] = SENSITIVE.flatMap((x) => [
    { key: x.app, label: `${x.labelEn} · app`, hint: x.key === 'pharmacy' ? 'Needs its website switch ON as well.' : '' },
    { key: x.web, label: `${x.labelEn} · website`, hint: '' },
  ]);
  const allOff = (): void => {
    const changes = Object.fromEntries(SENSITIVE.filter((x) => on(x.app)).map((x) => [x.app, '0']));
    setPending(null);
    void run('off-app', () => api.put('/admin/settings', { changes }), 'All health categories are out of the app. Open the app again to see it.', () => void load());
  };
  const features: Row[] = FEATURES.map((f) => ({
    key: featureSettingKey(f.key),
    label: f.labelEn,
    hint: f.hintEn,
  })).filter((r) => !health.has(r.key));
  const verticals: Row[] = ALL_VERTICALS.filter((v) => !health.has(VERTICAL_SETTING_KEY[v])).map((v) => ({
    key: VERTICAL_SETTING_KEY[v],
    label: VERTICAL_LABEL_EN[v],
    hint: 'Category group — products, pages, search, sitemap.',
  }));

  const section = (title: string, rows: Row[]): React.ReactNode => (
    <Card>
      <Text style={styles.h2}>{title}</Text>
      {rows.map((r) => (
        <View key={r.key} style={styles.row}>
          <View style={styles.rowHead}>
            <Text style={styles.label}>{r.label}</Text>
            <Pill text={on(r.key) ? 'ON' : 'OFF'} tone={on(r.key) ? 'ok' : 'muted'} />
          </View>
          {r.hint ? <Text style={styles.hint}>{r.hint}</Text> : null}
          {pending === r.key ? (
            <View style={styles.actions}>
              <View style={{ flex: 1 }}>
                <Btn
                  label={on(r.key) ? 'Yes, switch OFF' : 'Yes, switch ON'}
                  tone={on(r.key) ? 'danger' : 'primary'}
                  busy={busy === r.key}
                  onPress={() => toggle(r)}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Btn label="Cancel" tone="secondary" onPress={() => setPending(null)} />
              </View>
            </View>
          ) : (
            <Btn
              label={on(r.key) ? 'Switch OFF' : 'Switch ON'}
              tone="secondary"
              disabled={busy !== null}
              onPress={() => setPending(r.key)}
            />
          )}
        </View>
      ))}
    </Card>
  );

  return (
    <AdminScreen title="Features" err={err} ok={ok} loading={values === null} onRefresh={load}>
      <Text style={styles.lead}>
        Switch a feature or a whole category group on or off for the website and the app. OFF means it
        disappears completely.
      </Text>
      {pending === 'off-app' ? (
        <Btn label="Yes, take all health categories out of the app" tone="danger" busy={busy === 'off-app'} onPress={allOff} />
      ) : (
        <Btn label="Take all health categories out of the app" tone="secondary" disabled={busy !== null || !SENSITIVE.some((x) => on(x.app))} onPress={() => setPending('off-app')} />
      )}
      {section('Health categories: website and app', healthRows)}
      {section('Features', features)}
      {section('Category groups (verticals)', verticals)}
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  lead: { fontSize: t.sm, color: colors.ink2 },
  h2: { fontFamily: font.bodySemi, fontSize: t.lg, color: colors.ink },
  row: { gap: space[2], paddingTop: space[3], borderTopWidth: 1, borderTopColor: colors.line },
  rowHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[2] },
  label: { flex: 1, fontFamily: font.bodySemi, fontSize: t.body, color: colors.ink },
  hint: { fontSize: t.sm, color: colors.ink3 },
  actions: { flexDirection: 'row', gap: space[2] },
});
