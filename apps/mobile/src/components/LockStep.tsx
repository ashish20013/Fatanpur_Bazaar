import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { lockWords, type MfaChallenge, type MfaSetup } from '@fb/shared-types';
import { errText } from '../services/api';
import { AuthApi } from '../services/auth';
import { useAuth } from '../store/auth';
import { useLang } from '../store/lang';
import { colors, space, type as t } from '../theme/tokens';
import { Button } from './Button';
import { Input } from './Input';
import { LockSecret, PaperCodes } from './LockPieces';

/** C268 — after a staff member's OTP: the authenticator code, or first setting the lock up where it is compulsory. */
export function LockStep({ challenge, onIn, onBack }: { challenge: MfaChallenge; onIn: () => void; onBack: () => void }): React.JSX.Element {
  const { lang } = useLang();
  const w = lockWords[lang === 'en' ? 'en' : 'hi'];
  const { passLock } = useAuth();
  const first = challenge.mfa === 'SETUP';
  const [setup, setSetup] = useState<MfaSetup | null>(null);
  const [paper, setPaper] = useState<{ codes: string[]; enter: () => Promise<unknown> } | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  useEffect(() => {
    if (first) AuthApi.lockSetup(challenge.ticket).then(setSetup, (e) => setErr(errText(e)));
  }, [first, challenge.ticket]);

  const send = async (): Promise<void> => {
    setBusy(true);
    setErr(undefined);
    try {
      const r = await passLock(challenge, code.trim());
      if (r.backupCodes) setPaper({ codes: r.backupCodes, enter: r.enter });
      else {
        await r.enter();
        onIn();
      }
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>{w.title}</Text>
        {paper ? (
          <PaperCodes words={w} codes={paper.codes} label={w.open} onKept={() => void paper.enter().then(onIn)} />
        ) : (
          <>
            <Text style={styles.lead}>{first ? `${w.mustHave} ${w.lead}` : w.ask}</Text>
            {setup ? <LockSecret words={w} setup={setup} /> : null}
            <Input label={first ? w.code : w.codeOrPaper} value={code} onChangeText={setCode} keyboardType={first ? 'number-pad' : 'default'} maxLength={16} error={err} autoFocus={!first} />
            {first ? null : <Text style={styles.small}>{w.lost}</Text>}
            <Button label={w.open} onPress={() => void send()} loading={busy} disabled={code.trim().length < 6} />
            <Button label={lang === 'en' ? 'Back' : 'वापस'} variant="ghost" onPress={onBack} />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  content: { flexGrow: 1, justifyContent: 'center', padding: space[6], gap: space[3] },
  title: { fontSize: t.xxl, fontWeight: '700', color: colors.ink },
  lead: { fontSize: t.body, color: colors.ink2 },
  small: { fontSize: t.sm, color: colors.ink3 },
});
