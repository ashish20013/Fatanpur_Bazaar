import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, ApiError, errText } from '../../services/api';
import { Button } from '../../components/Button';
import { Input } from '../../components/Input';
import { useAuth } from '../../store/auth';
import { useLang, useSite } from '../../store/lang';
import { colors, font, radius, space, type as t } from '../../theme/tokens';

type Props = NativeStackScreenProps<CustomerStackParamList, 'PartnerApply'>;
type RoleKey = 'SELLER' | 'WORKER' | 'DELIVERY_BOY';
type Status = 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';

interface MyApplication {
  id: number;
  requestedRole: RoleKey;
  status: Status;
  fullName: string;
  reviewNote: string | null;
  createdAt: string;
}

const TONE: Record<Status, { bg: string; fg: string }> = {
  PENDING: { bg: colors.au100, fg: colors.au800 },
  APPROVED: { bg: colors.em100, fg: colors.ok },
  REJECTED: { bg: '#fdf0ee', fg: colors.danger },
  WITHDRAWN: { bg: colors.paper2, fg: colors.ink2 },
};

/**
 * v2 P2.1 — the app's "सेलर / वर्कर / राइडर बनें", the same form and the same API as the website's
 * /mera/partner. The form only ASKS: it sends `requestedRole`, never a role, and the account changes
 * only when an admin approves. While the owner keeps the feature OFF the API answers 404 and this
 * screen says so instead of showing a form that cannot be sent.
 */
export default function PartnerApplyScreen({ navigation }: Props): React.JSX.Element {
  const site = useSite();
  const p = site.partner;
  const { lang } = useLang();
  const { user } = useAuth();
  const [apps, setApps] = useState<MyApplication[] | null>(null);
  const [closed, setClosed] = useState(false);
  const [role, setRole] = useState<RoleKey>('SELLER');
  const [fullName, setFullName] = useState(user?.name ?? '');
  const [business, setBusiness] = useState('');
  const [village, setVillage] = useState('');
  const [about, setAbout] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setApps(await api.get<MyApplication[]>('/partners/applications/mine'));
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setClosed(true);
      else setErr(errText(e, lang === 'en'));
      setApps([]);
    }
  }, [lang]);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (fn: () => Promise<unknown>, okText: string): Promise<void> => {
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      await fn();
      setMsg(okText);
      await load();
    } catch (e) {
      setErr(errText(e, lang === 'en'));
    } finally {
      setBusy(false);
    }
  };

  const submit = (): void => {
    if (fullName.trim().length < 2 || village.trim().length < 2) {
      setErr(`${p.fullName} / ${p.village}`);
      return;
    }
    const body = {
      requestedRole: role,
      fullName: fullName.trim(),
      businessName: business.trim() || undefined,
      villageText: village.trim(),
      about: about.trim() || undefined,
    };
    void act(() => api.post('/partners/applications', body), p.sent);
  };

  const roleName = (r: RoleKey): string =>
    r === 'SELLER' ? p.roleSeller : r === 'WORKER' ? p.roleWorker : p.roleRider;
  const roles: { key: RoleKey; label: string; hint: string }[] = [
    { key: 'SELLER', label: p.roleSeller, hint: p.roleSellerHint },
    { key: 'WORKER', label: p.roleWorker, hint: p.roleWorkerHint },
    { key: 'DELIVERY_BOY', label: p.roleRider, hint: p.roleRiderHint },
  ];

  if (apps === null) return <ActivityIndicator color={colors.em700} style={{ marginTop: space[8] }} />;
  if (closed) {
    return (
      <View style={styles.pad}>
        <Text style={styles.lead}>{site.common.error}</Text>
        <Button label={p.goShop} onPress={() => navigation.goBack()} />
      </View>
    );
  }
  const pending = apps.find((a) => a.status === 'PENDING');
  const businessLabel =
    role === 'SELLER' ? p.businessSeller : role === 'WORKER' ? p.businessWorker : p.businessRider;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.pad} keyboardShouldPersistTaps="handled">
      <Text style={styles.h1}>{p.applyTitle}</Text>
      <Text style={styles.lead}>{p.applyLead}</Text>
      {msg ? <Text style={styles.ok}>{msg}</Text> : null}
      {err ? <Text style={styles.err}>{err}</Text> : null}

      {pending ? (
        <View style={styles.card}>
          <Text style={styles.body}>{p.pending}</Text>
          <Text style={styles.muted}>
            {roleName(pending.requestedRole)} · {pending.fullName}
          </Text>
          <Button
            label={p.withdraw}
            variant="secondary"
            loading={busy}
            onPress={() =>
              void act(() => api.patch(`/partners/applications/${pending.id}/withdraw`), p.withdrawn)
            }
          />
        </View>
      ) : (
        <View style={styles.card}>
          <Text style={styles.label}>{p.chooseRole}</Text>
          {roles.map((r) => (
            <Pressable
              key={r.key}
              onPress={() => setRole(r.key)}
              style={[styles.choice, role === r.key && styles.choiceOn]}
              accessibilityRole="radio"
              accessibilityState={{ selected: role === r.key }}
            >
              <View style={[styles.dot, role === r.key && styles.dotOn]} />
              <View style={{ flex: 1 }}>
                <Text style={styles.choiceLabel}>{r.label}</Text>
                <Text style={styles.muted}>{r.hint}</Text>
              </View>
            </Pressable>
          ))}
          <Input label={p.fullName} required value={fullName} onChangeText={setFullName} maxLength={100} />
          <Input label={businessLabel} value={business} onChangeText={setBusiness} maxLength={120} />
          <Input label={p.village} required value={village} onChangeText={setVillage} maxLength={120} />
          <Input label={p.about} value={about} onChangeText={setAbout} maxLength={1000} multiline />
          <Button label={p.submit} loading={busy} onPress={submit} />
        </View>
      )}

      {apps.length ? (
        <View style={{ gap: space[2] }}>
          <Text style={styles.h2}>{p.myApps}</Text>
          {apps.map((a) => (
            <View key={a.id} style={styles.card}>
              <View style={styles.rowBetween}>
                <Text style={styles.choiceLabel}>{roleName(a.requestedRole)}</Text>
                <Text style={[styles.pill, { backgroundColor: TONE[a.status].bg, color: TONE[a.status].fg }]}>
                  {p.status[a.status]}
                </Text>
              </View>
              <Text style={styles.muted}>
                {new Date(a.createdAt).toLocaleString('en-IN', {
                  timeZone: 'Asia/Kolkata',
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })}
              </Text>
              {a.status === 'APPROVED' ? <Text style={styles.ok}>{p.approvedRelogin}</Text> : null}
              {a.reviewNote ? (
                <Text style={styles.muted}>
                  {p.note}: {a.reviewNote}
                </Text>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  pad: { padding: space[4], paddingBottom: space[10], gap: space[3] },
  h1: { fontFamily: font.display, fontSize: t.xl, color: colors.ink },
  h2: { fontFamily: font.bodySemi, fontSize: t.lg, color: colors.ink },
  lead: { fontSize: t.body, color: colors.ink2, lineHeight: 24 },
  body: { fontSize: t.body, color: colors.ink },
  muted: { fontSize: t.sm, color: colors.ink3 },
  label: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ink },
  ok: { fontSize: t.body, color: colors.ok },
  err: { fontSize: t.body, color: colors.danger },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space[4],
    gap: space[3],
  },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: 56,
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.line,
  },
  choiceOn: { borderColor: colors.em600, backgroundColor: colors.em50 },
  choiceLabel: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ink },
  dot: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: colors.line2 },
  dotOn: { borderColor: colors.em700, borderWidth: 6 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space[2] },
  pill: {
    fontSize: t.xs,
    fontFamily: font.bodySemi,
    paddingHorizontal: space[2],
    paddingVertical: 2,
    borderRadius: radius.full,
    overflow: 'hidden',
  },
});
