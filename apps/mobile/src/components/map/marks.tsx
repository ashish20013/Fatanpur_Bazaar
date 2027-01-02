import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { colors, radius } from '../../theme/tokens';
import { Icon } from '../Icon';

export type MarkerKind = 'pickup' | 'pin' | 'approach' | 'rider';
export type MapMarker = {
  lat: number | string;
  lng: number | string;
  kind: MarkerKind;
  label: string;
  /** an old position is never shown as if it were live */
  stale?: boolean;
  /** where the mark is on its way to that point (useGlide) */
  drawn?: { lat: number; lng: number };
};

/** The rider is drawn last, above the pins. */
export const onTop = (m: MapMarker[]): MapMarker[] => [...m].sort((a, b) => Number(a.kind === 'rider') - Number(b.kind === 'rider'));

/** Size of each mark and the point of it that stands on the coordinate. */
export const MARK: Record<MarkerKind, { w: number; h: number; ax: number; ay: number }> = {
  rider: { w: 44, h: 44, ax: 22, ay: 22 },
  approach: { w: 26, h: 26, ax: 13, ay: 13 },
  pickup: { w: 34, h: 41, ax: 17, ay: 41 },
  pin: { w: 34, h: 41, ax: 17, ay: 41 },
};

/** `small` = in the line under the map. */
export function Mark({ kind, stale, small = false }: { kind: MarkerKind; stale?: boolean; small?: boolean }): React.JSX.Element {
  const s = small ? 18 / MARK[kind].h : 1;
  const [w, h] = [MARK[kind].w * s, MARK[kind].h * s];
  if (kind === 'rider')
    return (
      <View style={[styles.rider, { width: w, height: h, borderWidth: small ? 0 : 3, backgroundColor: stale ? '#7a7a7a' : colors.g700 }]}>
        <Icon name="motorbike" size={small ? 12 : 24} color="#fff" />
      </View>
    );
  if (kind === 'approach')
    return (
      <Svg width={w} height={h} viewBox="0 0 22 22">
        <Rect x={1} y={1} width={20} height={20} rx={5} fill="#1d4ed8" stroke="#fff" strokeWidth={2} />
        <Path d="M6 11h10M12 7l4 4-4 4" stroke="#fff" strokeWidth={2.2} fill="none" strokeLinecap="round" />
      </Svg>
    );
  return (
    <Svg width={w} height={h} viewBox="0 0 40 48">
      <Path d="M20 47C20 47 36 29.5 36 18A16 16 0 1 0 4 18c0 11.5 16 29 16 29Z" fill={kind === 'pickup' ? colors.g700 : '#b3261e'} stroke="#fff" strokeWidth={2.5} />
      <Circle cx={20} cy={18} r={6} fill="#fff" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  rider: { alignItems: 'center', justifyContent: 'center', borderRadius: radius.full, borderColor: '#fff' },
});
