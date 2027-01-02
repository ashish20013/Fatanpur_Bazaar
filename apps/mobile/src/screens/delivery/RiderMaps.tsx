import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { RiderMaps } from '@fb/shared-types';
import type { DeliveryStackParamList } from '../../navigation/DeliveryStack';
import { errText } from '../../services/api';
import { Button } from '../../components/Button';
import { Skeleton } from '../../components/Skeleton';
import { ErrorState } from '../../components/EmptyState';
import { LiveMap } from '../../components/map/LiveMap';
import type { MapMarker } from '../../components/map/marks';
import { useTracker } from '../../services/location';
import { colors, radius, space, type as t } from '../../theme/tokens';
import { useRiderDict } from '../../store/lang';
import { mapGet, openWay, useMapMode } from '../../store/mapMode';
import { usePull } from '../../hooks/usePull';

const km = (m: number): string => (m / 1000).toFixed(1);

/** v2 P5b — the rider's two maps (MASTER §8, §11.9): pickup pin(s), then the customer's exact pin + approach point. */
export default function RiderMapsScreen({ route }: NativeStackScreenProps<DeliveryStackParamList, 'RiderMaps'>): React.JSX.Element {
  const en = useRiderDict();
  const { assignmentId } = route.params;
  const [data, setData] = useState<RiderMaps | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { here } = useTracker();

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await mapGet<RiderMaps>(`/delivery/assignments/${assignmentId}/maps`));
    } catch (e) {
      setError(errText(e));
    }
  }, [assignmentId]);
  const pull = usePull(load);
  // the road belongs to the map it is drawn on: another map, another road
  const mode = useMapMode();
  useEffect(() => {
    if (mode) void load();
  }, [load, mode]);

  if (error && !data) return <ErrorState message={error} onRetry={() => void load()} />;
  if (!data) return <View style={styles.screen}><Skeleton height={180} /><View style={{ height: space[4] }} /><Skeleton height={220} /></View>;

  const d = en.delivery;
  const r = data.route && (!data.route.by || data.route.by === mode) ? data.route : null;
  const trip = { kind: 'ORDER' as const, no: data.orderNumber, leg: data.status, me: true };
  const target = data.approach?.status === 'VERIFIED' ? data.approach : data.drop;
  const me: MapMarker[] = here ? [{ ...here, kind: 'rider', label: d.mapMe }] : [];
  const drop: MapMarker[] = [];
  if (data.drop) drop.push({ lat: data.drop.lat, lng: data.drop.lng, kind: 'pin', label: d.mapPin });
  if (data.approach) drop.push({ lat: data.approach.lat, lng: data.approach.lng, kind: 'approach', label: d.mapApproach });

  return (
    <ScrollView refreshControl={pull} style={styles.screen} contentContainerStyle={{ paddingBottom: space[8] }}>
      <Text style={styles.h}>{d.mapPickup}</Text>
      {data.pickups.length ? <LiveMap markers={[...data.pickups.map((p) => ({ lat: p.lat, lng: p.lng, kind: 'pickup' as const, label: p.name })), ...me]} label={d.mapPickup} height={220} trip={data.status === 'ACCEPTED' ? trip : undefined} /> : null}
      {data.pickups.map((p) => (
        <View key={`${p.lat},${p.lng}`} style={styles.row}>
          <Text style={styles.shop}>{p.name}{p.address ? ` · ${p.address}` : ''}</Text>
          <Button label={d.mapNavTo} variant="secondary" onPress={() => openWay(p)} />
        </View>
      ))}

      <Text style={[styles.h, { marginTop: space[6] }]}>{d.mapDrop}</Text>
      {data.drop ? <LiveMap markers={[...drop, ...me]} height={260} line={r?.line} straight={r?.kind !== 'ROAD'} label={d.mapDrop} trip={data.status === 'PICKED_UP' ? trip : undefined} /> : <Text style={styles.warn}>{d.mapNoPin}</Text>}
      {r ? (
        r.kind === 'ROAD' && r.roadM !== null && r.durationS !== null ? (
          <Text style={styles.road}>{d.mapRoad(km(r.roadM), Math.max(1, Math.round(r.durationS / 60)))}</Text>
        ) : (
          <Text style={styles.body}><Text style={styles.bold}>{d.mapStraight}</Text> · {d.mapStraightKm(km(r.straightM))}</Text>
        )
      ) : null}
      <Text style={styles.small}>{d.mapPin}</Text>
      {data.approach ? <Text style={styles.small}>{data.approach.status === 'VERIFIED' ? d.mapApproach : d.mapApproachUnverified}</Text> : null}
      {data.drop?.address ? <Text style={styles.body}>{data.drop.address}{data.drop.village && !data.drop.address.includes(data.drop.village) ? `, ${data.drop.village}` : ''}</Text> : null}
      {data.drop?.landmark ? <Text style={styles.body}>{d.mapLandmark}: {data.drop.landmark}</Text> : null}
      {data.drop?.note ? <Text style={styles.body}>{d.mapNote}: {data.drop.note}</Text> : null}
      {target ? <View style={{ marginTop: space[4] }}><Button label={d.mapNavTo} onPress={() => openWay(target)} /></View> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper, padding: space[4] },
  h: { fontSize: t.md, fontWeight: '700', color: colors.ink, marginBottom: space[2] },
  row: { marginTop: space[2], gap: space[2] },
  shop: { fontSize: t.base, fontWeight: '600', color: colors.ink },
  road: { marginTop: space[2], fontSize: t.base, fontWeight: '700', color: colors.g800 },
  body: { marginTop: space[2], fontSize: t.base, color: colors.ink },
  bold: { fontWeight: '700' },
  small: { marginTop: space[1], fontSize: t.sm, color: colors.ink2 },
  warn: { padding: space[3], borderRadius: radius.md, backgroundColor: colors.au100, color: colors.au800, fontSize: t.base },
});
