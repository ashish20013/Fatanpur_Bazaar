import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { isMapSetting, mailTestWords, SETTING_GROUPS, SETTING_GROUP_LABELS, settingSpec, type GatewayTest, type SettingGroup } from '@fb/shared-types';
import { useAuth } from '../../store/auth';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Btn, Card, Check, Field, Pill, Row, TextField } from '../../components/admin/AdminKit';
import { colors, space } from '../../theme/tokens';

export interface SettingRow {
  key: string; value: string | null; type: 'string' | 'int' | 'decimal' | 'bool' | 'time' | 'json';
  group_name?: string; groupName?: string; label: string | null; is_public?: number;
  /** Feature flag / vertical switch — owner only, lives on the Features screen (v2 P2.2). */
  globalOnly?: boolean;
  /** Server-enforced: this one lives in .env and the API refuses to change it. */
  locked?: boolean;
  /** Write-only: stored encrypted, never sent back. */
  secret?: boolean;
  isSet?: boolean;
}

/**
 * Settings (GET /admin/settings, PUT /admin/settings) — ADMIN only.
 *
 * ⚠️ Two kinds of setting are never editable here and the server says so: the ones that live
 * in .env (`locked`, e.g. the OTP driver, which §A2 keeps out of the panel on purpose) and
 * secrets, which are write-only and never sent back. A locked row is shown read-only rather
 * than hidden, so the owner can see the value that is in force.
 */
interface Integration {
  key: string;
  status: 'ON' | 'OFF' | 'SET' | 'NOT_SET';
  source: 'panel' | 'env' | 'none';
  detail: string | null;
}
const CF_SAYS: Record<GatewayTest['result'], string> = {
  OK: 'Working — Cashfree accepted your keys.',
  REFUSED: 'Cashfree refused: wrong App ID or secret, or the wrong TEST / PROD choice.',
  NO_KEYS: 'Fill in the App ID and the Secret Key first.',
  UNREACHABLE: 'Cashfree cannot be reached — try again later.',
  ERROR: 'Cashfree gave an unexpected answer — try again later.',
};
const INT_NAMES: Record<string, string> = { otp: 'OTP / SMS', cashfree: 'Cashfree', fcm: 'Firebase (app push)', webpush: 'Web Push', maps: 'Map tiles', smtp: 'Email (SMTP, P6)', turn: 'In-app calls (TURN, P6)', settings_key: 'Settings key' };

/** what the mail server answered to the test letter */
type MailAnswer = { sent: boolean; problem: { en: string; detail: string | null } | null };

/**
 * v2 P2.6 — names, help, groups and the "are you sure" come from the shared settings registry (the same list the
 * website and the API use). Owner-only rows (privacy numbers, login lifetimes, maintenance…) show to the owner.
 */
export default function AdminSettingsScreen(): React.JSX.Element {
  return <SettingRows title="Settings" keep={(k) => !isMapSetting(k)} />;
}

/** `head` = another screen that holds some of the settings (C253: Maps) stands above them; then the list of integrations is left out. */
export function SettingRows({ title, keep, head }: { title: string; keep: (key: string) => boolean; head?: React.ReactNode }): React.JSX.Element {
  const { user } = useAuth();
  const owner = user?.role === 'ADMIN' && user.isGlobalAdmin === true;
  const [ints, setInts] = useState<Integration[] | null>(null);
  const [rows, setRows] = useState<SettingRow[] | null>(null);
  const [cf, setCf] = useState<GatewayTest | null>(null);
  const [mailTo, setMailTo] = useState('');
  const [mailSays, setMailSays] = useState<MailAnswer | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const { busy, err, ok, setErr, run } = useAdminAction();

  const load = useCallback(async () => {
    try { setRows(await api.get<SettingRow[]>('/admin/settings')); }
    catch (e) { setErr(errText(e, true)); }
    api.get<Integration[]>('/admin/settings/integrations').then(setInts).catch(() => setInts([]));
  }, [setErr]);

  useEffect(() => { void load(); }, [load]);

  const doSave = (s: SettingRow, value: string, confirm: boolean): void => {
    // PUT /admin/settings takes `{ changes: { key: value } }` with every value a STRING.
    void run(s.key, () => api.put('/admin/settings', { changes: { [s.key]: value }, confirm }), 'Saved', () => {
      setDraft((p) => ({ ...p, [s.key]: '' })); void load();
    });
  };
  // risky keys need a clear "yes" (the server refuses without it)
  const save = (s: SettingRow, value: string): void => {
    const spec = settingSpec(s.key);
    if (!spec?.confirm) return doSave(s, value, false);
    Alert.alert('Confirm this change', spec.labelEn, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Yes, save', onPress: () => doSave(s, value, true) },
    ]);
  };

  // Feature flags and vertical switches live on the owner's Features screen, not here; other owner-only
  // rows (privacy numbers, login lifetimes…) show to the owner.
  const groupOf = (r: SettingRow): string => settingSpec(r.key)?.group ?? r.groupName ?? r.group_name ?? 'other';
  const shown = (rows ?? []).filter((r) => keep(r.key)).filter((r) => !r.globalOnly || (owner && !/^(feature|vertical)_/.test(r.key)));
  const order = (g: string): number => {
    const i = (SETTING_GROUPS as readonly string[]).indexOf(g);
    return i < 0 ? 99 : i;
  };
  const groups = [...new Set(shown.map(groupOf))].sort((a, b) => order(a) - order(b));

  return (
    <AdminScreen title={title} err={err} ok={ok} loading={rows === null} onRefresh={load}>
      {head ?? (<Card>
        <Text style={{ fontWeight: '700', fontSize: 16, color: colors.ink }}>Integrations</Text>
        <Text style={{ color: colors.ink2, marginBottom: space[2] }}>Only whether each is set and where from — a key is never shown.</Text>
        {(ints ?? []).map((i) => (
          <Row
            key={i.key}
            label={INT_NAMES[i.key] ?? i.key}
            value={<Pill text={`${i.status === 'NOT_SET' ? 'Not set' : i.status === 'ON' ? 'On' : i.status === 'OFF' ? 'Off' : 'Set'}${i.source === 'env' ? ' · .env' : i.source === 'panel' ? ' · panel' : ''}`} tone={i.status === 'NOT_SET' ? 'warn' : i.status === 'OFF' ? 'muted' : 'ok'} />}
          />
        ))}
        <Btn
          label="Test Cashfree"
          tone="secondary"
          busy={busy === 'cf-test'}
          onPress={() => void run('cf-test', async () => setCf(await api.post<GatewayTest>('/admin/payments/gateway-test', {})), 'Tested')}
        />
        {cf ? (
          <Text selectable style={{ color: cf.result === 'OK' ? colors.em700 : colors.danger }}>
            {CF_SAYS[cf.result]} {cf.mode === 'PROD' ? 'Real payments (PROD).' : 'Test mode — no real money moves.'}{cf.enabled ? '' : ' Online payment is switched off.'}
            {`\nWebhook link for Cashfree: ${cf.webhookUrl}\n`}
            {cf.lastWebhookAt ? `Last message from Cashfree: ${new Date(cf.lastWebhookAt).toLocaleString('en-IN')}` : 'No message from Cashfree has arrived yet.'}
          </Text>
        ) : null}
        <TextField label={mailTestWords.en.to} value={mailTo} onChangeText={setMailTo} placeholder={mailTestWords.en.to} keyboardType="email-address" />
        <Btn label={mailTestWords.en.button} tone="secondary" busy={busy === 'mail-test'} disabled={!mailTo.trim()} onPress={() => void run('mail-test', async () => setMailSays(await api.post<MailAnswer>('/admin/mail/test', { to: mailTo })), undefined)} />
        {mailSays ? <Text selectable style={{ color: mailSays.problem ? colors.danger : colors.em700 }}>{mailSays.problem ? [mailSays.problem.en, mailSays.problem.detail].filter(Boolean).join(' — ') : mailTestWords.en.sent(mailTo)}</Text> : null}
      </Card>)}
      {groups.map((g) => (
        <View key={g} style={{ gap: space[2] }}>
          <Text style={{ fontWeight: '700', fontSize: 17, color: colors.ink, marginTop: space[2] }}>{SETTING_GROUP_LABELS[g as SettingGroup]?.en ?? g}</Text>
          {shown.filter((r) => groupOf(r) === g).map((s) => {
            const spec = settingSpec(s.key);
            return (
            <Card key={s.key}>
              <Row label="Setting" value={spec?.labelEn ?? s.label ?? s.key} strong />
              {spec?.helpEn ? <Text style={{ color: colors.ink2 }}>{spec.helpEn}</Text> : null}
              {spec?.globalOnly ? <Pill text="Owner only" tone="warn" /> : null}
              <Row label="Key" value={s.key} />
              {s.locked ? (
                <>
                  <Row label="Value" value={s.value ?? '—'} />
                  <Pill text="Set in .env — cannot be changed here" tone="warn" />
                </>
              ) : s.secret ? (
                <>
                  <Row label="Stored" value={<Pill text={s.isSet ? 'A value is saved' : 'Not set'} tone={s.isSet ? 'ok' : 'muted'} />} />
                  <Field label="Replace secret" hint="Write-only — it is never shown again.">
                    <TextField value={draft[s.key] ?? ''} onChangeText={(v) => setDraft((p) => ({ ...p, [s.key]: v }))} placeholder="New value" />
                  </Field>
                  <Btn label="Save secret" onPress={() => save(s, draft[s.key] ?? '')} busy={busy === s.key} />
                </>
              ) : s.type === 'bool' ? (
                <Check label="On" checked={s.value === '1' || s.value === 'true'} disabled={busy === s.key} onChange={(n) => save(s, n ? '1' : '0')} />
              ) : (
                <>
                  <Field label="Value">
                    <TextField
                      value={draft[s.key] ?? s.value ?? ''}
                      onChangeText={(v) => setDraft((p) => ({ ...p, [s.key]: v }))}
                      keyboardType={s.type === 'int' ? 'number-pad' : s.type === 'decimal' ? 'decimal-pad' : 'default'}
                      multiline={s.type === 'json'}
                    />
                  </Field>
                  <Btn label="Save" onPress={() => save(s, draft[s.key] ?? s.value ?? '')} busy={busy === s.key} />
                </>
              )}
            </Card>
            );
          })}
        </View>
      ))}
    </AdminScreen>
  );
}
