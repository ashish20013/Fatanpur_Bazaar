import React, { useCallback, useRef, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { voiceGuideDict } from '../i18n/voiceGuide';
import { getAutoSay, setAutoSay } from '../services/storage';
import { hush, say } from '../services/voice';
import { useLang } from '../store/lang';
import { useSettings } from '../store/settings';
import { colors, font, radius, space, type as t } from '../theme/tokens';
import { Icon } from './Icon';

/**
 * v2 P11c (C168, A45) — "सुनें": the phone says what to do on this screen. With "speak by itself" on, it does so when the
 * screen opens and when `step` changes (not on every change of an amount). Leaving the screen silences it.
 */
export function GuideBar({ text, step = '', now = false, style }: { text: string; step?: string; now?: boolean; style?: StyleProp<ViewStyle> }): React.JSX.Element | null {
  const { guideOn } = useSettings();
  const { lang } = useLang();
  const l = lang === 'en' ? 'en' : 'hi';
  const d = voiceGuideDict[l];
  const [on, setOn] = useState(false);
  const [auto, setAuto] = useState<boolean | null>(null);
  const [mute, setMute] = useState(false);
  const latest = useRef(text);
  latest.current = text;
  const turn = useRef(0);

  const speak = useCallback(
    async (byItself: boolean): Promise<void> => {
      const me = ++turn.current;
      const wants = await getAutoSay();
      if (me !== turn.current || (byItself && !now && !wants)) return;
      setAuto(wants);
      setMute(false);
      setOn(true);
      const r = await say(latest.current, l);
      if (me !== turn.current) return; // stopped, or the screen was left
      setOn(false);
      if (r === 'NONE' && !byItself) setMute(true);
    },
    [l, now],
  );
  const stop = useCallback((): void => {
    turn.current++;
    hush();
    setOn(false);
  }, []);
  useFocusEffect(
    useCallback(() => {
      if (!guideOn) return;
      const id = setTimeout(() => void speak(true), 500);
      return () => {
        clearTimeout(id);
        stop();
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [guideOn, step, speak, stop]),
  );
  if (!guideOn) return null;
  return (
    <View style={[styles.bar, style]}>
      <Pressable accessibilityRole="button" onPress={() => (on ? stop() : void speak(false))} style={styles.button}>
        <Icon name={on ? 'x' : 'speakerphone'} size={20} color={colors.em700} />
        <Text style={styles.buttonText}>{on ? d.stop : d.listen}</Text>
      </Pressable>
      {auto === null ? null : (
        <View style={styles.auto}>
          <Switch
            value={auto}
            onValueChange={(v) => {
              setAuto(v);
              void setAutoSay(v);
            }}
            accessibilityLabel={d.auto}
            trackColor={{ true: colors.g500, false: colors.line }}
          />
          <Text style={styles.autoText}>{d.auto}</Text>
        </View>
      )}
      {mute ? <Text style={styles.mute}>{d.noVoice}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[3] },
  button: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 48, paddingHorizontal: space[4], borderRadius: radius.md, borderWidth: 1, borderColor: colors.em600, backgroundColor: colors.card },
  buttonText: { fontSize: t.base, fontFamily: font.bodySemi, color: colors.em700 },
  auto: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 48, flexShrink: 1 },
  autoText: { flexShrink: 1, fontSize: t.base, color: colors.ink2 },
  mute: { width: '100%', fontSize: t.base, color: colors.danger, borderRadius: radius.sm },
});
