import React, { useCallback, useEffect, useState } from 'react';
import { Text } from 'react-native';
import { lockWords, type MfaSetup, type MfaStatus } from '@fb/shared-types';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Btn, Field, Pill, TextField } from '../../components/admin/AdminKit';
import { LockSecret, PaperCodes } from '../../components/LockPieces';
import { useLang } from '../../store/lang';
import { colors, type as t } from '../../theme/tokens';

/** C268 — turn your own second lock on or off, and make new paper codes. */
export default function MyLockScreen(): React.JSX.Element {
  const w = lockWords[useLang().lang === 'en' ? 'en' : 'hi'];
  const [s, setS] = useState<MfaStatus | null>(null);
  const [setup, setSetup] = useState<MfaSetup | null>(null);
  const [paper, setPaper] = useState<string[] | null>(null);
  const [code, setCode] = useState('');
  const { busy, err, setErr, run } = useAdminAction();
  const load = useCallback(() => api.get<MfaStatus>('/auth/mfa').then(setS, (e) => setErr(errText(e))), [setErr]);
  useEffect(() => {
    void load();
  }, [load]);
  const send = <T,>(what: string, body: object, done: (r: T) => void): void => {
    void run(what, () => api.post<T>(`/auth/mfa/${what}`, body), undefined, (r) => {
      done(r);
      setCode('');
      void load();
    });
  };
  const newPaper = (r: { backupCodes: string[] }): void => {
    setSetup(null);
    setPaper(r.backupCodes);
  };
  const short = code.trim().length < 6;

  return (
    <AdminScreen title={w.title} err={err} loading={!s && !err} onRefresh={load}>
      {paper ? (
        <PaperCodes words={w} codes={paper} onKept={() => setPaper(null)} />
      ) : s ? (
        <>
          <Text style={{ fontSize: t.body, color: colors.ink }}>{w.lead}</Text>
          <Pill text={s.enabled ? `${w.on} · ${w.paperLeft(s.backupLeft)}` : w.off} tone={s.enabled ? 'ok' : 'warn'} />
          {s.compulsory ? <Text style={{ fontSize: t.body, color: colors.ink2 }}>{w.mustHave}</Text> : null}
          {!s.enabled && !setup ? <Btn label={w.start} busy={busy === 'start'} onPress={() => send<MfaSetup>('start', {}, setSetup)} /> : null}
          {setup ? <LockSecret words={w} setup={setup} /> : null}
          {setup || s.enabled ? (
            <Field label={s.enabled ? w.codeOrPaper : w.code}>
              <TextField label={w.code} value={code} onChangeText={setCode} />
            </Field>
          ) : null}
          {setup ? <Btn label={w.confirm} busy={busy === 'enable'} disabled={short} onPress={() => send('enable', { code }, newPaper)} /> : null}
          {s.enabled ? <Btn label={w.newPaper} tone="secondary" busy={busy === 'backup-codes'} disabled={short} onPress={() => send('backup-codes', { code }, newPaper)} /> : null}
          {s.enabled && !s.compulsory ? <Btn label={w.turnOff} tone="secondary" busy={busy === 'disable'} disabled={short} onPress={() => send('disable', { code }, () => undefined)} /> : null}
        </>
      ) : null}
    </AdminScreen>
  );
}
