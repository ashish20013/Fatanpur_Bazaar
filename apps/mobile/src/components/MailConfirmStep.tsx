import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { contactWords, type MailConfirm, type MfaChallenge } from '@fb/shared-types';
import { errText } from '../services/api';
import { useOtpFill } from '../services/otpFill';
import { useAuth, type VerifyResult } from '../store/auth';
import { useLang } from '../store/lang';
import { colors, space, type as t } from '../theme/tokens';
import { Button } from './Button';
import { Input } from './Input';

/** C315 — the email is written in an account that never proved it: the code sent to that account's number opens it. */
export function MailConfirmStep({ ask, onIn, onBack }: { ask: MailConfirm; onIn: (r: VerifyResult | MfaChallenge) => void; onBack: () => void }): React.JSX.Element {
  const { lang } = useLang();
  const w = contactWords[lang === 'en' ? 'en' : 'hi'];
  const { confirmMail } = useAuth();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  useOtpFill(setCode);

  const send = async (answer: { otp: string } | { fresh: true }): Promise<void> => {
    setBusy(true);
    setErr(undefined);
    try {
      onIn(await confirmMail(ask.ticket, answer));
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>{w.confirmTitle}</Text>
        <Text style={styles.lead}>{ask.confirm === 'STAFF' ? w.confirmStaff(ask.phone) : w.confirmLink(ask.phone)}</Text>
        <Input label={w.code} value={code} onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 8))} keyboardType="number-pad" maxLength={8} error={err} autoFocus oneTimeCode />
        <Button label={w.confirmGo} onPress={() => void send({ otp: code })} loading={busy} disabled={code.length < 6} />
        {ask.confirm === 'LINK' ? <Button label={w.confirmNotMine} variant="secondary" onPress={() => void send({ fresh: true })} disabled={busy} /> : null}
        <Button label={w.changeEmail} variant="ghost" onPress={onBack} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  content: { flexGrow: 1, justifyContent: 'center', padding: space[6], gap: space[3] },
  title: { fontSize: t.xxl, fontWeight: '700', color: colors.ink },
  lead: { fontSize: t.body, color: colors.ink2 },
});
