import React, { useEffect, useState } from 'react';
import { ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import type { MyReferrals } from '@fb/shared-types';
import { api, errText } from '../../services/api';
import { Button } from '../../components/Button';
import { ErrorState } from '../../components/EmptyState';
import { ListRowSkeleton } from '../../components/Skeleton';
import { useLang } from '../../store/lang';
import { referDict } from '../../i18n/refer';
import { colors, font, radius, space, type as t } from '../../theme/tokens';
import { usePull } from '../../hooks/usePull';

/** v2 P8b (A43) — the customer's invite page: code, link, the phone's share sheet, how far each friend got. */
export default function ReferScreen(): React.JSX.Element {
  const { lang } = useLang();
  const k = referDict[lang === 'en' ? 'en' : 'hi'];
  const [data, setData] = useState<MyReferrals | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = (): void => {
    setErr(null);
    api.get<MyReferrals>('/referrals/me').then(setData).catch((e: unknown) => setErr(errText(e)));
  };
  const pull = usePull(load);
  useEffect(load, []);
  if (err && !data) return <ErrorState message={err} onRetry={load} />;
  if (!data) return <ListRowSkeleton />;
  const stat = (n: number, label: string): React.JSX.Element => (
    <View style={styles.stat}>
      <Text style={styles.statN}>{n}</Text>
      <Text style={styles.help}>{label}</Text>
    </View>
  );
  return (
    <ScrollView refreshControl={pull} contentContainerStyle={styles.wrap}>
      <Text style={styles.h1}>{k.title}</Text>
      <Text style={styles.body}>{k.how(data.reward, data.minOrder)}</Text>
      <View style={styles.card}>
        <Text style={styles.help}>{k.yourCode}</Text>
        <Text selectable style={styles.code}>
          {data.code ?? '—'}
        </Text>
        {data.link ? (
          <>
            <Text style={styles.help}>{k.yourLink}</Text>
            <Text selectable style={styles.body}>
              {data.link}
            </Text>
            <Button label={k.share} onPress={() => void Share.share({ message: k.message(data.link!, data.code ?? '') })} />
          </>
        ) : null}
      </View>
      <View style={styles.stats}>
        {stat(data.counts.opens, k.opens)}
        {stat(data.counts.signups, k.signups)}
        {stat(data.counts.ordered, k.ordered)}
        {stat(data.counts.rewarded, k.rewarded)}
      </View>
      <Text style={styles.earned}>{k.earned(data.earned)}</Text>
      <Text style={styles.h2}>{k.friends}</Text>
      {data.friends.length === 0 ? <Text style={styles.body}>{k.none}</Text> : null}
      {data.friends.map((f, i) => (
        <View key={i} style={styles.row}>
          <Text style={[styles.body, { flex: 1 }]}>{f.name}</Text>
          <Text style={[styles.help, f.stage === 'REWARDED' && { color: colors.ok }]}>{k.stage[f.stage]}</Text>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: space[4], gap: space[3], paddingBottom: space[8] },
  h1: { fontFamily: font.bodySemi, fontSize: t.xl, color: colors.ink },
  h2: { fontFamily: font.bodySemi, fontSize: t.lg, color: colors.ink },
  body: { fontSize: t.body, color: colors.ink },
  help: { fontSize: t.sm, color: colors.ink3 },
  card: { gap: space[2], borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, padding: space[4], backgroundColor: colors.card },
  code: { fontSize: 26, fontFamily: font.bodySemi, letterSpacing: 4, color: colors.ink },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  stat: { flexBasis: '47%', flexGrow: 1, alignItems: 'center', borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, padding: space[3], backgroundColor: colors.card },
  statN: { fontSize: t.xl, fontFamily: font.bodySemi, color: colors.ink },
  earned: { fontSize: t.lg, fontFamily: font.bodySemi, color: colors.ok },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[2], borderBottomWidth: 1, borderBottomColor: colors.line, paddingVertical: space[2] },
});
