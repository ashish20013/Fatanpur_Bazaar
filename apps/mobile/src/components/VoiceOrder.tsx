import React, { useEffect, useRef, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Modal, StyleSheet, Text, View } from 'react-native';
import { askYesNo } from '@fb/shared-types';
import { voiceGuideDict } from '../i18n/voiceGuide';
import { cancelListening, listen } from '../services/speech';
import { hush, say } from '../services/voice';
import { useLang } from '../store/lang';
import { colors, font, radius, space, type as t } from '../theme/tokens';
import { Button } from './Button';
import { Icon } from './Icon';

/**
 * v2 P11c (C168, A45) — cash orders only: the whole order is read out AND shown, then "हाँ" places it. The sheet covers
 * the screen, so nothing can change between the question and the answer; the server refuses another total anyway.
 */
export function VoiceOrder({ ask, disabled, onYes }: { ask: string; disabled: boolean; onYes: () => Promise<string | null> }): React.JSX.Element {
  const edge = useSafeAreaInsets();
  const { lang } = useLang();
  const l = lang === 'en' ? 'en' : 'hi';
  const d = voiceGuideDict[l];
  const [phase, setPhase] = useState<'speaking' | 'hearing' | 'placing' | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const run = useRef(0); // the current try; a finished or left one can never order
  const stop = (): void => {
    run.current++;
    cancelListening();
    hush();
  };
  useEffect(() => stop, []);

  const start = async (): Promise<void> => {
    const me = ++run.current;
    const gone = (): boolean => run.current !== me;
    setNote(null);
    setPhase('speaking');
    const answer = await askYesNo(
      {
        gone,
        speak: (s) => {
          if (!gone()) setPhase('speaking');
          return say(s, l);
        },
        listen: () => {
          setPhase('hearing');
          return listen(l, () => undefined);
        },
      },
      { ask, again: d.again },
    );
    if (gone()) return;
    let msg: string | null = null;
    if (answer === 'YES') {
      setPhase('placing');
      msg = await onYes();
      if (gone()) return;
    } else if (answer !== 'GONE') msg = { NO: d.saidNo, UNSURE: d.unsure, NO_VOICE: d.noVoice, DENIED: d.denied, UNSUPPORTED: d.unsupported }[answer];
    setPhase(null);
    setNote(msg);
    if (msg && answer !== 'NO_VOICE') void say(msg, l);
  };
  const leave = (): void => {
    if (phase === 'placing') return;
    stop();
    setPhase(null);
  };

  return (
    <View style={{ gap: space[2] }}>
      <Button label={d.voiceOrder} variant="secondary" size="lg" disabled={disabled || phase !== null} onPress={() => void start()} />
      {note ? <Text style={styles.note}>{note}</Text> : null}
      <Modal visible={phase !== null} transparent animationType="fade" onRequestClose={leave}>
        <View style={styles.shade}>
          <View style={[styles.sheet, { paddingBottom: space[8] + edge.bottom }]}>
            <Icon name={phase === 'hearing' ? 'microphone' : 'speakerphone'} size={44} color={colors.em700} />
            <Text style={styles.title} accessibilityLiveRegion="polite">
              {phase === 'hearing' ? d.hearing : phase === 'placing' ? d.placing : d.speaking}
            </Text>
            <Text style={styles.ask}>{ask}</Text>
            {phase === 'placing' ? null : <Button label={d.cancel} variant="secondary" size="lg" onPress={leave} />}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  note: { fontSize: t.base, fontFamily: font.bodySemi, color: colors.ink },
  shade: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(11,38,24,0.7)' },
  sheet: { alignItems: 'center', gap: space[4], backgroundColor: colors.card, borderTopLeftRadius: radius.md, borderTopRightRadius: radius.md, padding: space[5], paddingBottom: space[8] },
  title: { fontSize: t.xl, fontFamily: font.bodySemi, color: colors.ink, textAlign: 'center' },
  ask: { fontSize: t.md, color: colors.ink, textAlign: 'center' },
});
