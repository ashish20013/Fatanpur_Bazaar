import React, { useEffect, useRef, useState } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { AuthStackParamList } from '../../navigation/RootNavigator';
import { contactWords, type ContactAsk, type MfaChallenge } from '@fb/shared-types';
import { LockStep } from '../../components/LockStep';
import { useAuth } from '../../store/auth';
import { ApiError } from '../../services/api';
import { navigationRef } from '../../navigation/ref';
import { Button } from '../../components/Button';
import { Input } from '../../components/Input';
import { colors, space, type as t } from '../../theme/tokens';
import { useKeyboardUp } from '../../navigation/edges';
import { GuideBar } from '../../components/GuideBar';
import { voiceGuideDict } from '../../i18n/voiceGuide';
import { useLang, useT } from '../../store/lang';
import { useSettings } from '../../store/settings';
import { useOtpFill } from '../../services/otpFill';
import { clearInvite, pendingInvite, type InviteSource } from '../../services/invite';

/** A3: OTP verify (+ implicit registration for a brand-new phone). Single input, paste-friendly. */
export default function OtpScreen({ route, navigation }: NativeStackScreenProps<AuthStackParamList, 'Otp'>): React.JSX.Element {
  const hi = useT();
  const { lang } = useLang();
  const { to, mail, resendAfter } = route.params;
  const { verifyOtp, sendOtp, verifyMail, sendMail } = useAuth();
  const w = contactWords[lang === 'en' ? 'en' : 'hi'];
  const [otp, setOtp] = useState('');
  // v2 P8c — refer & earn: the friend's code (from an invite link / install, or typed); only used for a new account
  const { referralOn } = useSettings();
  const [referral, setReferral] = useState('');
  const [friend, setFriend] = useState(false);
  const typing = useKeyboardUp();
  const [refSource, setRefSource] = useState<InviteSource | 'CODE'>('CODE');
  useEffect(() => {
    void pendingInvite().then((p) => {
      if (p) {
        setReferral(p.code);
        setFriend(true);
        setRefSource(p.source);
      }
    });
  }, []);
  const [error, setError] = useState<string | null>(null);
  useOtpFill((code) => {
    setOtp(code);
    setError(null);
    Keyboard.dismiss();
  });
  const [loading, setLoading] = useState(false);
  const [lock, setLock] = useState<MfaChallenge | null>(null);
  const [resendLeft, setResendLeft] = useState(resendAfter);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    timer.current = setInterval(() => setResendLeft((s) => Math.max(0, s - 1)), 1000);
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, []);

  const submit = async (): Promise<void> => {
    if (otp.length < 6 || otp.length > 8) return; // 6 for customers; Play-review/test codes may be 8
    setError(null);
    setLoading(true);
    try {
      const code = referralOn && /^[A-Z2-9]{6,12}$/.test(referral.trim()) ? referral.trim() : undefined;
      const r = mail ? await verifyMail(to, otp, code, code ? refSource : undefined) : await verifyOtp(to, otp, undefined, code, code ? refSource : undefined);
      void clearInvite();
      if ('mfa' in r) setLock(r);
      else goIn(r.isNewUser, r.ask);
    } catch (e) {
      setError(e instanceof ApiError ? e.messageHi : hi.common.somethingWrong);
    } finally {
      setLoading(false);
    }
  };

  const goIn = (isNewUser: boolean, ask: ContactAsk | null): void => {
    /*
     * Say where to go, rather than hoping a re-render lands somewhere sensible.
     *
     * `reset` and not `navigate`: the login screens must leave the stack behind them, so the
     * back button from the shop does not walk back into an OTP form for a session that
     * already exists.
     *
     * A brand-new account goes to the address screen; anybody who already shops here — on the
     * website or in the app — goes straight to the goods. They have a profile and an address
     * on file already and must never be asked for them a second time.
     */
    if (navigationRef.isReady()) {
      navigationRef.reset({ index: 0, routes: [ask ? { name: 'AskContact', params: { kind: ask, isNewUser } } : { name: isNewUser ? 'Setup' : 'Tabs' }] });
    }
  };

  const resend = async (): Promise<void> => {
    if (resendLeft > 0) return;
    setError(null);
    try {
      const res = mail ? await sendMail(to) : await sendOtp(to, 'LOGIN');
      setResendLeft(res.resendAfter);
    } catch (e) {
      setError(e instanceof ApiError ? e.messageHi : hi.common.somethingWrong);
    }
  };

  if (lock) return <LockStep challenge={lock} onIn={() => goIn(false, null)} onBack={() => navigation.goBack()} />;

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={[styles.content, typing && { justifyContent: 'flex-start', paddingTop: space[3] }]} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>{hi.auth.otpTitle}</Text>
        <Text style={styles.subtitle}>{mail ? w.codeSent(to) : hi.auth.otpSubtitle(to)}</Text>
        {typing || mail ? null : <GuideBar text={voiceGuideDict[lang === 'en' ? 'en' : 'hi'].otp} style={{ marginBottom: space[4] }} />}

        <Input
          value={otp}
          onChangeText={(v) => setOtp(v.replace(/\D/g, '').slice(0, 8))}
          placeholder="000000"
          keyboardType="number-pad"
          maxLength={8}
          error={error ?? undefined}
          autoFocus
          oneTimeCode
        />
        {mail ? <Text style={styles.fill}>{w.lookInSpam}</Text> : (
          <>
            <Text style={styles.help}>{hi.auth.otpHelp}</Text>
            <Text style={styles.fill}>{hi.auth.otpFill}</Text>
          </>
        )}

        {/* owner 31 Dec: only the code here. The name is asked once, of a new customer, on the next page. */}
        {referralOn && !friend ? (
          <Pressable accessibilityRole="button" onPress={() => setFriend(true)} style={styles.friend}>
            <Text style={styles.resendActive}>{hi.auth.referralAsk}</Text>
          </Pressable>
        ) : null}
        {referralOn && friend ? (
          <Input
            label={hi.auth.referralLabel}
            value={referral}
            onChangeText={(v) => {
              setReferral(v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12));
              setRefSource('CODE');
            }}
            maxLength={12}
          />
        ) : null}

        <Button label={hi.auth.verify} onPress={() => void submit()} loading={loading} disabled={otp.length < 6} />

        <View style={styles.resendRow}>
          {resendLeft > 0 ? (
            <Text style={styles.resendMuted}>{hi.auth.resendIn(resendLeft)}</Text>
          ) : (
            <Pressable onPress={() => void resend()}>
              <Text style={styles.resendActive}>{hi.auth.resend}</Text>
            </Pressable>
          )}
          <Pressable onPress={() => navigation.goBack()}>
            <Text style={styles.changeNumber}>{mail ? w.changeEmail : hi.auth.changeNumber}</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  friend: { minHeight: 48, justifyContent: 'center' },
  content: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: space[6] },
  title: { fontSize: t.xxl, fontWeight: '700', color: colors.ink, textAlign: 'center' },
  subtitle: { fontSize: t.base, color: colors.ink2, textAlign: 'center', marginTop: space[2], marginBottom: space[6] },
  help: { fontSize: t.xs, color: colors.ink3, marginTop: -space[2], marginBottom: space[2] },
  fill: { fontSize: t.sm, color: colors.ink2, marginBottom: space[3] },
  resendRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: space[4] },
  resendMuted: { color: colors.ink3, fontSize: t.sm },
  resendActive: { color: colors.g700, fontWeight: '600', fontSize: t.sm },
  changeNumber: { color: colors.ink2, fontSize: t.sm, textDecorationLine: 'underline' },
});
