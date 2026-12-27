import React from 'react';
import { View } from 'react-native';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import type { CareType } from '@fb/shared-types';
import { colors } from '../../theme/tokens';
import { styles } from '../medical/bits';

/** What kind of test it is, at a glance (the website draws the same). */
export function CarePic({ type, size = 44 }: { type: CareType; size?: number }): React.JSX.Element {
  const g = colors.g700;
  const p: Record<CareType, React.JSX.Element> = {
    LAB: (
      <G>
        <Path d="M17 6h14M20 6v28a4 4 0 0 0 8 0V6" fill="#fff" stroke="#5b6b73" strokeWidth="2.2" />
        <Path d="M21 20h6v14a3 3 0 0 1-6 0z" fill="#c8342b" />
        <Path d="M38 26c3 4 4 6 4 8a4 4 0 0 1-8 0c0-2 1-4 4-8z" fill="#c8342b" />
      </G>
    ),
    XRAY: (
      <G>
        <Rect x="8" y="5" width="32" height="38" rx="3" fill="#17324a" />
        <Path d="M24 10v26M16 15q8 5 16 0M14 21q10 6 20 0M15 27q9 6 18 0" stroke="#dbe8ef" strokeWidth="2.4" fill="none" strokeLinecap="round" />
      </G>
    ),
    ULTRASOUND: (
      <G>
        <Rect x="6" y="6" width="28" height="22" rx="3" fill="#24343d" />
        <Path d="M20 10l9 13q-9 5-18 0z" fill="#8fa7b3" />
        <Path d="M20 28v6M13 36h14" stroke="#5b6b73" strokeWidth="2.6" />
        <Path d="M34 30q8-2 7 5l-3 7h-7z" fill={g} />
      </G>
    ),
    CT: (
      <G>
        <Circle cx="27" cy="21" r="15" fill="#dbe8ef" stroke="#5b6b73" strokeWidth="2.2" />
        <Circle cx="27" cy="21" r="7" fill="#fff" stroke="#5b6b73" strokeWidth="2" />
        <Rect x="4" y="25" width="26" height="6" rx="3" fill={g} />
        <Path d="M8 31v10M22 36v5" stroke="#5b6b73" strokeWidth="2.6" />
      </G>
    ),
    MRI: (
      <G>
        <Rect x="14" y="6" width="28" height="30" rx="7" fill="#cfe3f3" stroke="#1d5d8f" strokeWidth="2" />
        <Circle cx="28" cy="20" r="8" fill="#fff" stroke="#1d5d8f" strokeWidth="2" />
        <Rect x="4" y="25" width="26" height="6" rx="3" fill="#1d5d8f" />
      </G>
    ),
    ECG: (
      <G>
        <Rect x="5" y="10" width="38" height="28" rx="3" fill="#fff6f4" stroke="#e0a69f" strokeWidth="1.6" />
        <Path d="M8 25h8l3-8 5 16 4-12 2 4h10" stroke="#c8342b" strokeWidth="2.4" fill="none" strokeLinejoin="round" />
      </G>
    ),
    OTHER: (
      <G>
        <Rect x="10" y="7" width="28" height="35" rx="3" fill="#fff" stroke="#5b6b73" strokeWidth="2" />
        <Rect x="18" y="4" width="12" height="7" rx="2" fill={g} />
        <Path d="M16 20h16M16 27h16M16 34h10" stroke="#9aa7ad" strokeWidth="2.2" />
      </G>
    ),
  };
  return (
    <View style={styles.pic}>
      <Svg width={size} height={size} viewBox="0 0 48 48">
        {p[type]}
      </Svg>
    </View>
  );
}
/** "2026-12-28", counted from today in India */
export const istDay = (n: number): string => new Date(Date.now() + 330 * 60_000 + n * 86_400_000).toISOString().slice(0, 10);
