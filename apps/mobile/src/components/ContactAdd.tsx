import React, { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { cleanEmail, contactWords, emailTypo, type ContactKind } from '@fb/shared-types';
import { errText } from '../services/api';
import { AuthApi } from '../services/auth';
import { expectOtp, useOtpFill } from '../services/otpFill';
import { useAuth } from '../store/auth';
import { useLang } from '../store/lang';
import { useSettings } from '../store/settings';
import { colors, font, space, type as t } from '../theme/tokens';
import { Button } from './Button';
import { Input } from './Input';

const useWords = (): (typeof contactWords)['hi'] => contactWords[useLang().lang === 'en' ? 'en' : 'hi'];

/** "ram@gmial.com" → one tap puts it right. Nothing when the address looks fine. */
export function TypoHint({ value, onFix }: { value: string; onFix: (e: string) => void }): React.JSX.Element | null {
  const w = useWords();
  const right = emailTypo(value);
  return right ? (
    <Pressable accessibilityRole="button" style={styles.tap} onPress={() => onFix(right)}>
      <Text style={styles.link}>{w.didYouMean(right)}</Text>
    </Pressable>
  ) : null;
}

/** C305 — adds a proved number or email to the account that is logged in. `onDone(true)`: he is in his older account now. */
export function ContactAdd({ kind, onDone, onCancel }: { kind: ContactKind; onDone: (switched: boolean) => void; onCancel: () => void }): React.JSX.Element {
  const w = useWords();
  const mail = kind === 'EMAIL';
  const { linkPhone, refreshMe } = useAuth();
  const [to, setTo] = useState('');
  const [otp, setOtp] = useState('');
  const [sent, setSent] = useState(false);
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  useOtpFill((code) => {
    if (sent) setOtp(code);
  });
  useEffect(() => {
    if (wait <= 0) return undefined;
    const id = setTimeout(() => setWait((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  const run = async (job: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setErr(undefined);
    try {
      await job();
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const send = (): void => {
    const value = mail ? cleanEmail(to) : /^[6-9]\d{9}$/.test(to) ? to : null;
    if (!value) return setErr(mail ? w.emailWrong : w.phoneHint);
    void run(async () => {
      await expectOtp();
      const r = await AuthApi.linkSend(mail ? { email: value } : { phone: value });
      setTo(value);
      setWait(r.resendAfter);
      setSent(true);
    });
  };
  const verify = (): void =>
    void run(async () => {
      if (!mail) return onDone(await linkPhone(to, otp));
      await AuthApi.linkMail(to, otp);
      await refreshMe();
      onDone(false);
    });

  return (
    <View>
      {sent ? (
        <>
          <Text style={styles.body}>
            {w.codeSent(mail ? to : `+91 ${to}`)} {mail ? w.lookInSpam : ''}
          </Text>
          <Input label={w.code} value={otp} onChangeText={(v) => setOtp(v.replace(/\D/g, '').slice(0, 8))} keyboardType="number-pad" maxLength={8} error={err} autoFocus oneTimeCode />
          <Button label={w.verify} onPress={verify} loading={busy} disabled={otp.length < 6} />
          <View style={styles.row}>
            <Pressable accessibilityRole="button" style={styles.tap} onPress={() => { setSent(false); setOtp(''); setErr(undefined); }}>
              <Text style={styles.link}>{mail ? w.changeEmail : w.changeNumber}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" style={styles.tap} disabled={wait > 0 || busy} onPress={send}>
              <Text style={wait > 0 ? styles.small : styles.link}>{wait > 0 ? w.resendIn(wait) : w.resend}</Text>
            </Pressable>
          </View>
        </>
      ) : (
        <>
          {mail ? (
            <Input label={w.email} value={to} onChangeText={setTo} placeholder="naam@gmail.com" maxLength={160} error={err} email />
          ) : (
            <Input label={w.phone} value={to} onChangeText={(v) => setTo(v.replace(/\D/g, '').slice(0, 10))} placeholder={w.phoneHint} keyboardType="number-pad" maxLength={10} error={err} />
          )}
          {mail ? <TypoHint value={to} onFix={setTo} /> : null}
          {mail ? null : <Text style={[styles.small, { marginBottom: space[2] }]}>{w.oldAccount}</Text>}
          <Button label={w.sendCode} onPress={send} loading={busy} disabled={!to.trim()} />
        </>
      )}
      <View style={{ height: space[2] }} />
      <Button label={w.cancel} variant="secondary" onPress={onCancel} />
    </View>
  );
}

/** The number and the email that open this account, in the profile. */
export function LoginContacts(): React.JSX.Element | null {
  const w = useWords();
  const { user, refreshMe } = useAuth();
  const { mailLoginOn } = useSettings();
  const [open, setOpen] = useState<ContactKind | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  if (!user) return null;

  const remove = (): void =>
    Alert.alert(w.removeSure, undefined, [
      { text: w.cancel, style: 'cancel' },
      { text: w.remove, style: 'destructive', onPress: () => void AuthApi.unlinkMail().then(refreshMe).then(() => setMsg(null), (e) => setMsg(errText(e))) },
    ]);
  const row = (kind: ContactKind, value: string, canChange: boolean): React.JSX.Element => (
    <View style={styles.item}>
      <Text style={styles.small}>{kind === 'PHONE' ? w.phone : w.email}</Text>
      <Text style={value ? styles.value : styles.small}>{value || w.none}</Text>
      {canChange && open !== kind ? (
        <View style={styles.row}>
          <Pressable accessibilityRole="button" style={styles.tap} onPress={() => { setOpen(kind); setMsg(null); }}>
            <Text style={styles.link}>{value ? w.change : w.add}</Text>
          </Pressable>
          {value && user.phone ? (
            <Pressable accessibilityRole="button" style={styles.tap} onPress={remove}>
              <Text style={styles.link}>{w.remove}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {open === kind ? (
        <ContactAdd
          kind={kind}
          onCancel={() => setOpen(null)}
          onDone={(switched) => {
            setOpen(null);
            setMsg(switched ? w.joined : w.added);
          }}
        />
      ) : null}
    </View>
  );
  return (
    <View>
      <Text style={styles.head}>{w.loginWith}</Text>
      <Text style={styles.small}>{w.loginWithNote}</Text>
      {row('PHONE', user.phone && `+91 ${user.phone}`, !user.phone)}
      {mailLoginOn || user.email ? row('EMAIL', user.email ?? '', mailLoginOn) : null}
      {msg ? <Text style={styles.value}>{msg}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { fontSize: t.body, color: colors.ink2, marginBottom: space[2] },
  head: { fontSize: t.lg, fontFamily: font.bodySemi, color: colors.ink, marginTop: space[5] },
  small: { fontSize: t.sm, color: colors.ink3 },
  value: { fontSize: t.body, fontFamily: font.bodySemi, color: colors.ink },
  link: { fontSize: t.base, fontFamily: font.bodySemi, color: colors.em700 },
  tap: { minHeight: 48, justifyContent: 'center' },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: space[5] },
  item: { borderBottomWidth: 1, borderBottomColor: colors.line, paddingVertical: space[2] },
});
