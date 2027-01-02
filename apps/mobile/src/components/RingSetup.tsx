import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { api, errText } from '../services/api';
import { askForNotifications } from '../services/fcm';
import { onRingSetup, openRingSetup, phone, type PhoneStatus, type SettingsPage } from '../services/phoneAlerts';
import { ringCheckDue } from '../services/storage';
import { useRingWords } from '../i18n/ringing';
import { useAuth } from '../store/auth';
import { colors, font, radius, space, type as t } from '../theme/tokens';
import { Button } from './Button';
import { Icon } from './Icon';
import { switchOnNotifications } from './NotifyAsk';
import { NotifyChoices } from './NotifyChoices';
import { Sheet } from './Sheet';

type Key = 'allowed' | 'orders' | 'calls' | 'fullScreen' | 'silent' | 'battery';
/** without these nothing is heard at all */
const MUST: readonly Key[] = ['allowed', 'orders', 'calls'];
const ROWS: readonly Key[] = [...MUST, 'fullScreen', 'silent', 'battery'];
/** these makers stop apps that Android itself would let run, and give no way to ask them */
const STRICT = /xiaomi|redmi|poco|oppo|vivo|realme|oneplus|huawei|honor|tecno|infinix|itel|iqoo/i;
const LOCAL_DELAY = 6;

const fine = (s: PhoneStatus, k: Key): boolean => (k === 'silent' ? !s.silent : s[k]);

/** The line that opens the page, for every role's menu. */
export function RingSetupLink(): React.JSX.Element {
  const { user } = useAuth();
  const d = useRingWords();
  return (
    <Pressable accessibilityRole="button" style={styles.link} onPress={openRingSetup}>
      <Icon name="bell" size={18} color={colors.em700} />
      <Text style={styles.linkText}>{user && user.role !== 'CUSTOMER' ? d.menu : d.customerMenu}</Text>
      <Icon name="chevron-right" size={16} color={colors.ink3} />
    </Pressable>
  );
}

/** A partner or staff member in his own panel (never while he shops): opens the page while something keeps his phone silent, once a day at most. */
export function RingCheck(): null {
  useEffect(() => {
    let live = true;
    void (async () => {
      await askForNotifications();
      const now = (await phone?.status().catch(() => null)) ?? null;
      if (live && now && (MUST.some((k) => !now[k]) || !now.fullScreen) && (await ringCheckDue()) && live) openRingSetup();
    })().catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return null;
}

/**
 * v2 P15 (C258) — "सूचना और घंटी": what on this phone keeps it from ringing, one button to the right settings page for each,
 * and two tests. The first rings without any server, the second goes the real way, so it is clear at once whose fault it is.
 * A customer sees one line and one button instead: he loses nothing by leaving it off.
 */
export function RingSetup(): React.JSX.Element | null {
  const d = useRingWords();
  const { status, user } = useAuth();
  const [open, setOpen] = useState(false);
  const [s, setS] = useState<PhoneStatus | null>(null);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const works = status === 'authenticated' && user !== null && user.role !== 'CUSTOMER';

  const read = useCallback(async (): Promise<PhoneStatus | null> => {
    const now = (await phone?.status().catch(() => null)) ?? null;
    setS(now);
    return now;
  }, []);

  useEffect(() => onRingSetup(() => { setNote(null); setOpen(true); void read(); }), [read]);
  // back from the phone's settings: show what he changed
  useEffect(() => {
    if (!open) return;
    const sub = AppState.addEventListener('change', (x) => {
      if (x === 'active') void read();
    });
    return () => sub.remove();
  }, [open, read]);

  if (!open) return null;

  const fix = async (k: Key): Promise<void> => {
    // the phone's own question first; settings only when it is not asked any more
    if (k === 'allowed' && (await askForNotifications(true))) {
      await read();
      return;
    }
    const page: SettingsPage = k === 'allowed' ? 'notifications' : k;
    await phone?.openSettings(page).catch(() => false);
  };
  const here = (what: 'ORDER' | 'CALL'): void => {
    void phone?.testHere(what, LOCAL_DELAY).catch(() => undefined);
    setNote({ text: d.wait(LOCAL_DELAY) });
  };
  const real = async (what: 'ORDER' | 'CALL'): Promise<void> => {
    setBusy(true);
    setNote(null);
    try {
      const r = await api.post<{ setUp: boolean; phones: number; browsers: number; error: string | null; delaySec: number }>('/notifications/test', { what });
      if (!r.setUp) setNote({ text: d.noSetup, bad: true });
      else if (r.error) setNote({ text: d.serverSaid(r.error), bad: true });
      else if (!r.phones) setNote({ text: d.noPhone, bad: true });
      else setNote({ text: d.wait(r.delaySec) });
    } catch (e) {
      setNote({ text: errText(e) || d.failed, bad: true });
    } finally {
      setBusy(false);
    }
  };

  if (!works)
    return (
      <Sheet open onClose={() => setOpen(false)} title={d.title}>
        <View style={styles.pad}>
          <Text style={styles.name}>{s ? (s.allowed ? d.customerOn : d.customerOff) : d.old}</Text>
          {s && !s.allowed ? <Button label={d.customerFix} onPress={() => void switchOnNotifications().then(read)} /> : null}
          {/* orders always come; the rest is his to switch off */}
          {status === 'authenticated' ? <NotifyChoices openAtOnce /> : null}
        </View>
      </Sheet>
    );

  const wrong = s ? ROWS.filter((k) => !fine(s, k)) : [];
  const deaf = wrong.some((k) => MUST.includes(k));
  return (
    <Sheet open onClose={() => setOpen(false)} title={d.title}>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.pad}>
        {s ? (
          <>
            <Text style={[styles.sum, deaf ? styles.red : wrong.length ? styles.amber : styles.green]}>{deaf ? d.bad : wrong.length ? d.weak : d.good}</Text>
            {ROWS.map((k) => {
              const good = fine(s, k);
              return (
                <View key={k} style={styles.row}>
                  <Icon name={good ? 'check' : 'alert-triangle'} size={20} color={good ? colors.em700 : MUST.includes(k) ? colors.danger : colors.au800} />
                  <View style={styles.words}>
                    <Text style={styles.name}>{d.rows[k]![0]}</Text>
                    <Text style={styles.hint}>{good ? d.on : d.rows[k]![1]}</Text>
                  </View>
                  {good ? null : <Button label={d.fix} size="sm" fullWidth={false} onPress={() => void fix(k)} />}
                </View>
              );
            })}
            {STRICT.test(s.maker) ? (
              <View style={styles.maker}>
                <Text style={styles.name}>{d.maker(s.maker)}</Text>
                <Button label={d.makerOpen} variant="secondary" size="sm" onPress={() => void phone?.openSettings('app').catch(() => false)} />
              </View>
            ) : null}
            <Text style={styles.head}>{d.tryIt}</Text>
            <Text style={styles.hint}>{d.tryHow}</Text>
            <Text style={styles.name}>{d.here}</Text>
            <View style={styles.pair}>
              <Button label={d.order} variant="secondary" style={styles.half} onPress={() => here('ORDER')} />
              <Button label={d.call} variant="secondary" style={styles.half} onPress={() => here('CALL')} />
            </View>
            {status === 'authenticated' ? (
              <>
                <Text style={styles.name}>{d.server}</Text>
                <View style={styles.pair}>
                  <Button label={d.order} style={styles.half} disabled={busy} onPress={() => void real('ORDER')} />
                  <Button label={d.call} style={styles.half} disabled={busy} onPress={() => void real('CALL')} />
                </View>
                <NotifyChoices />
              </>
            ) : null}
          </>
        ) : (
          <Text style={styles.name}>{d.old}</Text>
        )}
        {note ? <Text style={[styles.note, note.bad && styles.red]} accessibilityLiveRegion="polite">{note.text}</Text> : null}
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  link: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 50, paddingHorizontal: space[3], backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line },
  linkText: { flex: 1, fontSize: t.body, color: colors.ink },
  scroll: { maxHeight: 560 },
  pad: { gap: space[3], paddingBottom: space[4] },
  sum: { fontFamily: font.bodySemi, fontSize: t.body, lineHeight: 22 },
  red: { color: colors.danger },
  amber: { color: colors.au800 },
  green: { color: colors.em700 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3], paddingBottom: space[2], borderBottomWidth: 1, borderBottomColor: colors.line },
  words: { flex: 1, minWidth: 0 },
  name: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ink },
  hint: { fontSize: t.base, color: colors.ink2, lineHeight: 20 },
  maker: { gap: space[2], backgroundColor: colors.au200, borderRadius: radius.md, padding: space[3] },
  head: { fontFamily: font.display, fontSize: t.lg, color: colors.ink, marginTop: space[2] },
  pair: { flexDirection: 'row', gap: space[3] },
  half: { flex: 1, width: undefined },
  note: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.em700, lineHeight: 22 },
});
