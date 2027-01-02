import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, font, radius, space, type as t } from '../theme/tokens';

const pad = (n: number): string => String(n).padStart(2, '0');
const WEEK = { hi: ['रवि', 'सोम', 'मंगल', 'बुध', 'गुरु', 'शुक्र', 'शनि'], en: ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] };
const MONTHS = {
  hi: ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
};
/** "2026-12-24" → "24 दिसंबर 2026" (no Intl: old phones lack Hindi month names) */
export const longDay = (ymd: string, lang: 'hi' | 'en'): string => `${Number(ymd.slice(8, 10))} ${MONTHS[lang][Number(ymd.slice(5, 7)) - 1]} ${ymd.slice(0, 4)}`;
/** Today in India, `n` days on. */
export const istDay = (n = 0): string => new Date(Date.now() + 5.5 * 3_600_000 + n * 86_400_000).toISOString().slice(0, 10);

/** One month at a time; days are YYYY-MM-DD strings, so no time zone can move them. */
export function DayPicker({ value, min, start = min, lang, onChange }: { value: string; min: string; /** the month it opens on when no day is chosen */ start?: string; lang: 'hi' | 'en'; onChange: (ymd: string) => void }): React.JSX.Element {
  const [ym, setYm] = useState((value >= min ? value : start).slice(0, 7));
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const go = (n: number): void => {
    const d = new Date(Date.UTC(y, m - 1 + n, 1));
    setYm(`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`);
  };
  const cells = [...Array.from({ length: first }, () => 0), ...Array.from({ length: days }, (_, i) => i + 1)];
  const back = ym > min.slice(0, 7);
  return (
    <View style={styles.box}>
      <View style={styles.head}>
        <Pressable accessibilityRole="button" accessibilityLabel={lang === 'en' ? 'Previous month' : 'पिछला महीना'} disabled={!back} style={styles.arrow} onPress={() => go(-1)}>
          <Text style={[styles.arrowText, !back && styles.off]}>‹</Text>
        </Pressable>
        <Text style={styles.month}>
          {MONTHS[lang][m - 1]} {y}
        </Text>
        <Pressable accessibilityRole="button" accessibilityLabel={lang === 'en' ? 'Next month' : 'अगला महीना'} style={styles.arrow} onPress={() => go(1)}>
          <Text style={styles.arrowText}>›</Text>
        </Pressable>
      </View>
      <View style={styles.grid}>
        {WEEK[lang].map((w) => (
          <Text key={w} style={[styles.cell, styles.week]}>
            {w}
          </Text>
        ))}
        {cells.map((d, i) => {
          if (!d) return <View key={`x${i}`} style={styles.cell} />;
          const ymd = `${ym}-${pad(d)}`;
          const on = ymd === value;
          const no = ymd < min;
          return (
            <Pressable key={ymd} accessibilityRole="button" accessibilityLabel={longDay(ymd, lang)} accessibilityState={{ selected: on, disabled: no }} disabled={no} style={[styles.cell, styles.day, on && styles.on]} onPress={() => onChange(ymd)}>
              <Text style={[styles.dayText, no && styles.off, on && styles.onText]}>{d}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, backgroundColor: colors.card, padding: space[2] },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  month: { fontSize: t.md, fontFamily: font.bodySemi, color: colors.ink },
  arrow: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  arrowText: { fontSize: 28, color: colors.em700 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '14.28%', minHeight: 44 },
  week: { minHeight: 28, textAlign: 'center', fontSize: t.sm, color: colors.ink3 },
  day: { alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm },
  on: { backgroundColor: colors.em700 },
  dayText: { fontSize: t.base, color: colors.ink },
  onText: { color: colors.white, fontFamily: font.bodySemi },
  off: { color: colors.line2 },
});
