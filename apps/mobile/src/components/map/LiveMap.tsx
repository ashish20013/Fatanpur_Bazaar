import React, { useCallback, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fit, viewAt, type MapPoint, type MapViewState } from '@fb/shared-types';
import { useGlide } from '../../hooks/useGlide';
import { useLiveRoad, type Trip } from '../../hooks/useLiveRoad';
import { useSite } from '../../store/lang';
import { colors, font, radius, space, type as t } from '../../theme/tokens';
import { Icon } from '../Icon';
import { MapCanvas } from './MapCanvas';
import { Mark, type MapMarker } from './marks';

const at = (m: { lat: number | string; lng: number | string }): MapPoint => ({ lat: Number(m.lat), lng: Number(m.lng) });

/**
 * Pins, the road and whoever is moving (same as the website's LiveMap). Small on the screen it keeps everything in sight by
 * itself; "बड़ा नक्शा" opens it full screen to drag and pinch. Every pin stands at exactly the server's coordinate (§11.7).
 */
export function LiveMap({ markers, line: given, straight, label, height = 220, trip }: { markers: MapMarker[]; line?: [number, number][] | null; straight?: boolean; label: string; height?: number; /** a job that is on: the road ahead of the rider is drawn, with minutes and km */ trip?: Trip }): React.JSX.Element | null {
  const site = useSite();
  const edge = useSafeAreaInsets();
  const [big, setBig] = useState(false);
  const [size, setSize] = useState({ w: 320, h: height });
  // his own view once he has touched the big map; otherwise it follows the pins
  const [own, setOwn] = useState<MapViewState | null>(null);
  const onSize = useCallback((w: number, h: number) => setSize({ w, h }), []);
  const rider = markers.find((m) => m.kind === 'rider');
  const road = useLiveRoad(trip, rider ? { ...at(rider), stale: rider.stale } : null);
  const line = road?.line ?? given;
  const drives = useGlide(rider ? at(rider) : null);
  const eta = road ? site.loc.eta(road.min, road.km.toFixed(1)) : null;
  // while he drives only his road is kept in sight: the rest of the trip would make it tiny
  const points = [...(road && rider ? [at(rider)] : markers.map(at)), ...(line ?? []).map(([lng, lat]) => ({ lat, lng }))];
  if (!points.length) return null;
  const all = points.length === 1 ? viewAt(points[0]!, 17) : fit(points, size.w, size.h);
  const view = big && own ? own : all;

  const on = { view, markers: drives ? markers.map((m) => (m === rider ? { ...m, drawn: drives } : m)) : markers, line, straight: straight && !road, label, onSize };
  return (
    <View style={{ gap: space[1] }}>
      {big ? <View style={{ height }} /> : <MapCanvas {...on} style={[styles.small, { height }]} />}
      {eta ? <Text style={styles.eta} testID="eta">{eta}</Text> : null}
      <View style={styles.under}>
        <View style={styles.legend}>
          {markers.length > 1
            ? [...new Map(markers.map((m) => [m.kind, m])).values()].map((m) => (
                <View key={m.kind} style={styles.item}>
                  <Mark kind={m.kind} stale={m.stale} small />
                  <Text style={styles.itemText}>{m.label}</Text>
                </View>
              ))
            : null}
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setOwn(null);
            setBig(true);
          }}
          style={styles.more}
        >
          <Icon name="map-2" size={18} color={colors.g700} />
          <Text style={styles.moreText}>{site.loc.bigger}</Text>
        </Pressable>
      </View>
      <Modal visible={big} animationType="fade" onRequestClose={() => setBig(false)}>
        <View style={[styles.full, { paddingTop: edge.top, paddingBottom: edge.bottom }]}>
          <View style={styles.head}>
            <Text style={styles.title} numberOfLines={1}>{eta ?? label}</Text>
            <Pressable accessibilityRole="button" onPress={() => setBig(false)} style={styles.more}>
              <Text style={styles.moreText}>{site.loc.smaller}</Text>
            </Pressable>
          </View>
          {big ? <MapCanvas {...on} onView={setOwn} style={{ flex: 1 }} /> : null}
          {own ? (
            <Pressable accessibilityRole="button" onPress={() => setOwn(null)} style={styles.all}>
              <Icon name="current-location" size={18} color={colors.ink} />
              <Text style={styles.allText}>{site.loc.showAll}</Text>
            </Pressable>
          ) : null}
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  small: { width: '100%', borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line },
  eta: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.g800 },
  under: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: space[3] },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space[3], rowGap: space[1] },
  item: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  itemText: { fontSize: t.sm, color: colors.ink2 },
  more: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: space[1] },
  moreText: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.g700 },
  full: { flex: 1, backgroundColor: colors.card },
  head: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[3], paddingHorizontal: space[4], borderBottomWidth: 1, borderBottomColor: colors.line },
  title: { flex: 1, fontFamily: font.bodySemi, fontSize: t.lg, color: colors.ink },
  all: { position: 'absolute', left: space[3], bottom: space[6], minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: space[2], paddingHorizontal: space[4], borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card },
  allText: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ink },
});
