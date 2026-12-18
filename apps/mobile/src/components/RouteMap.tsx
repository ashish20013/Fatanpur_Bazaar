import React, { useState } from 'react';
import { Image, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, G, Path, Polyline, Rect } from 'react-native-svg';
import { MAX_Z, TILE, TILE_HEADERS, project, tilesFor } from '../utils/mapTiles';
import { useSettings } from '../store/settings';
import { colors, radius } from '../theme/tokens';

export type MapMarker = { lat: string; lng: string; kind: 'pickup' | 'pin' | 'approach'; label: string };

/**
 * v2 P5b — a still map that fits all its markers (rider's pickup and drop maps), same tiles as MapPin.
 * Markers are drawn at the exact coordinates the API sent (§11.7); the straight-line estimate is dashed (§11.8).
 */
export function RouteMap({ markers, line, straight, label, height = 220 }: { markers: MapMarker[]; line?: [number, number][] | null; straight?: boolean; label: string; height?: number }): React.JSX.Element | null {
  const { map } = useSettings();
  const [w, setW] = useState(320);
  const onLayout = (e: LayoutChangeEvent): void => setW(e.nativeEvent.layout.width || 320);
  const pts = [...markers.map((m) => [Number(m.lng), Number(m.lat)] as [number, number]), ...(line ?? [])];
  if (pts.length === 0) return null;
  const pad = 48;
  let z = Math.min(MAX_Z - 1, 18);
  for (; z > 5; z--) {
    const xy = pts.map(([lng, lat]) => project(lat, lng, z));
    const dx = Math.max(...xy.map((p) => p.x)) - Math.min(...xy.map((p) => p.x));
    const dy = Math.max(...xy.map((p) => p.y)) - Math.min(...xy.map((p) => p.y));
    if (dx <= w - pad * 2 && dy <= height - pad * 2) break;
  }
  const xy = pts.map(([lng, lat]) => project(lat, lng, z));
  const cx = (Math.max(...xy.map((p) => p.x)) + Math.min(...xy.map((p) => p.x))) / 2;
  const cy = (Math.max(...xy.map((p) => p.y)) + Math.min(...xy.map((p) => p.y))) / 2 - 12;
  const at = (lat: number, lng: number): { x: number; y: number } => {
    const p = project(lat, lng, z);
    return { x: p.x - cx + w / 2, y: p.y - cy + height / 2 };
  };
  const tiles = tilesFor(cx, cy, z, w, height, map.tileUrl);
  const path = (line ?? []).map(([lng, lat]) => at(lat, lng));

  return (
    <View style={[styles.box, { height }]} onLayout={onLayout} accessible accessibilityRole="image" accessibilityLabel={label}>
      {tiles.map((tl) => (
        <Image key={tl.key} source={{ uri: tl.uri, headers: TILE_HEADERS }} style={[styles.tile, { left: tl.left, top: tl.top }]} />
      ))}
      <Svg width={w} height={height} style={StyleSheet.absoluteFill} pointerEvents="none">
        {path.length > 1 ? (
          <Polyline
            points={path.map((p) => `${p.x},${p.y}`).join(' ')}
            fill="none"
            stroke={straight ? '#5b5b5b' : colors.g700}
            strokeWidth={straight ? 3 : 5}
            strokeDasharray={straight ? '8 7' : undefined}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={0.85}
          />
        ) : null}
        {markers.map((m, i) => {
          const p = at(Number(m.lat), Number(m.lng));
          if (m.kind === 'approach') {
            return (
              <G key={i} x={p.x - 11} y={p.y - 11}>
                <Rect width={22} height={22} rx={5} fill="#1d4ed8" stroke="#fff" strokeWidth={2.5} />
                <Path d="M6 11h10M12 7l4 4-4 4" stroke="#fff" strokeWidth={2.2} fill="none" strokeLinecap="round" />
              </G>
            );
          }
          return (
            <G key={i} x={p.x - 16} y={p.y - 40}>
              <Path d="M16 39C16 39 29 24.5 29 15A13 13 0 1 0 3 15c0 9.5 13 24 13 24Z" fill={m.kind === 'pickup' ? colors.g700 : '#b3261e'} stroke="#fff" strokeWidth={2.5} />
              <Circle cx={16} cy={15} r={5} fill="#fff" />
            </G>
          );
        })}
      </Svg>
      <Text style={styles.credit}>{map.attribution}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { width: '100%', overflow: 'hidden', borderRadius: radius.lg, backgroundColor: '#e8e4da', borderWidth: 1, borderColor: colors.line },
  tile: { position: 'absolute', width: TILE, height: TILE },
  credit: { position: 'absolute', right: 4, bottom: 2, fontSize: 10, color: colors.ink2, backgroundColor: 'rgba(255,255,255,0.85)', paddingHorizontal: 4, borderRadius: 4 },
});
