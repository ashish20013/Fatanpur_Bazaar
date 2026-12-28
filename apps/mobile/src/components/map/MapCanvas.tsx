import React, { useMemo, useRef, useState } from 'react';
import { Image, PanResponder, Pressable, StyleSheet, Text, View, type NativeTouchEvent, type StyleProp, type ViewStyle } from 'react-native';
import { panBy, tilesOf, zoomTo, type MapViewState } from '@fb/shared-types';
import { useSettings } from '../../store/settings';
import { useSite } from '../../store/lang';
import { colors, radius } from '../../theme/tokens';
import { Icon } from '../Icon';

/** OpenStreetMap's tile policy asks every app to identify itself. */
const TILE_HEADERS = { 'User-Agent': 'FatanpurBazaar/2 (+https://fatanpurbazaar.com)' };
type P = { x: number; y: number };

/**
 * The one map of the app: tiles, drag with one finger, pinch with two, double tap (the same maths as the website, shared-types
 * map-view). Whoever uses it owns the view; `overlay` draws on top. Without `onView` it stands still and the page scrolls.
 */
export function MapCanvas({ view, onView, overlay, label, style, onSize }: { view: MapViewState; onView?: (v: MapViewState) => void; overlay?: (w: number, h: number) => React.ReactNode; label: string; style?: StyleProp<ViewStyle>; onSize?: (w: number, h: number) => void }): React.JSX.Element {
  const { map } = useSettings();
  const site = useSite();
  const box = useRef<React.ComponentRef<typeof View>>(null);
  const [size, setSize] = useState({ w: 320, h: 240 });
  const middle = useRef<P>({ x: 160, y: 120 });
  const move = useRef(onView);
  move.current = onView;
  const old = useRef<P[]>([]);
  const now = useRef(view);
  // while a finger is on the map its own count is ahead of what has been drawn
  if (!old.current.length) now.current = view;
  const tap = useRef({ at: 0, moved: false });
  const set = (v: MapViewState): void => {
    now.current = v; // several events can come before the next draw
    move.current?.(v);
  };
  const live = Boolean(onView);

  const pan = useMemo(() => {
    const points = (t: readonly NativeTouchEvent[]): P[] => t.slice(0, 2).map((x) => ({ x: x.pageX, y: x.pageY }));
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        // measured now, not at layout: a sheet still sliding in stands somewhere else then
        box.current?.measureInWindow((x: number, y: number, w: number, h: number) => {
          middle.current = { x: x + w / 2, y: y + h / 2 };
        });
        old.current = points(e.nativeEvent.touches);
        tap.current.moved = false;
      },
      onPanResponderMove: (e) => {
        const [a, b] = [old.current, points(e.nativeEvent.touches)];
        old.current = b;
        if (!b.length || a.length !== b.length) return; // a finger came or went: start from here
        const mid = (p: P[]): P => (p.length === 2 ? { x: (p[0]!.x + p[1]!.x) / 2, y: (p[0]!.y + p[1]!.y) / 2 } : p[0]!);
        const [m0, m1] = [mid(a), mid(b)];
        if (Math.abs(m1.x - m0.x) + Math.abs(m1.y - m0.y) > 1) tap.current.moved = true;
        let v = panBy(now.current, m1.x - m0.x, m1.y - m0.y);
        if (b.length === 2) {
          const far = (p: P[]): number => Math.hypot(p[0]!.x - p[1]!.x, p[0]!.y - p[1]!.y);
          const [d0, d1] = [far(a), far(b)];
          tap.current.moved = true;
          if (d0 > 0 && d1 > 0) v = zoomTo(v, v.z + Math.log2(d1 / d0), m1.x - middle.current.x, m1.y - middle.current.y);
        }
        set(v);
      },
      onPanResponderTerminate: () => {
        old.current = [];
      },
      onPanResponderRelease: (e) => {
        old.current = [];
        if (tap.current.moved) return;
        const t = Date.now();
        if (t - tap.current.at < 300) {
          set(zoomTo(now.current, Math.round(now.current.z) + 1, e.nativeEvent.pageX - middle.current.x, e.nativeEvent.pageY - middle.current.y));
          tap.current.at = 0;
        } else tap.current.at = t;
      },
    });
  }, []);
  const step = (dz: number): void => set(zoomTo(now.current, Math.round(now.current.z) + dz));

  return (
    <View
      ref={box}
      style={[styles.box, style]}
      onLayout={(e) => {
        const { width: w, height: h } = e.nativeEvent.layout;
        if (!w || !h) return;
        setSize({ w, h });
        onSize?.(w, h);
      }}
    >
      <View style={StyleSheet.absoluteFill} accessible accessibilityRole="image" accessibilityLabel={label} testID="map" {...(live ? pan.panHandlers : {})}>
        {tilesOf(view, size.w, size.h, map.tileUrl).map((t) => (
          <Image key={t.key} source={{ uri: t.src, headers: TILE_HEADERS }} style={{ position: 'absolute', left: t.left, top: t.top, width: t.size + 0.5, height: t.size + 0.5 }} />
        ))}
        {overlay?.(size.w, size.h)}
      </View>
      {live ? (
        <View style={styles.zoom}>
          <Pressable onPress={() => step(1)} accessibilityRole="button" accessibilityLabel={site.loc.zoomIn} style={styles.zoomBtn}>
            <Icon name="plus" size={22} color={colors.ink} />
          </Pressable>
          <Pressable onPress={() => step(-1)} accessibilityRole="button" accessibilityLabel={site.loc.zoomOut} style={styles.zoomBtn}>
            <Icon name="minus" size={22} color={colors.ink} />
          </Pressable>
        </View>
      ) : null}
      <Text style={styles.credit}>{map.attribution}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { overflow: 'hidden', backgroundColor: '#e8e4da' },
  zoom: { position: 'absolute', right: 8, top: 8, backgroundColor: colors.card, borderRadius: radius.md, overflow: 'hidden', borderWidth: 1, borderColor: colors.line },
  zoomBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  credit: { position: 'absolute', right: 4, bottom: 2, fontSize: 10, color: colors.ink2, backgroundColor: 'rgba(255,255,255,0.85)', paddingHorizontal: 4, borderRadius: 4 },
});
