import React, { useCallback, useEffect, useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Btn, Card, Empty, Row } from '../../components/admin/AdminKit';
import { LiveMap } from '../../components/map/LiveMap';
import { MapPin } from '../../components/MapPin';
import { colors, space } from '../../theme/tokens';

/**
 * A52 / §11.12 — the shop's pickup pin and road approach points, on the phone.
 * Mirrors apps/web/src/components/admin/LocationsAdmin.tsx; the API (service_area.manage) decides.
 * Coordinates shown and linked exactly as the API sends them (§11.7). A customer's pin is never edited here.
 */
interface Store {
  lat: string;
  lng: string;
  source: string | null;
  confirmedAt: string | null;
}
interface Approach {
  id: number;
  ownerType: 'ADDRESS' | 'STORE';
  lat: string;
  lng: string;
  status: 'UNVERIFIED' | 'VERIFIED' | 'REJECTED';
  note: string | null;
  pinLat: string | null;
  pinLng: string | null;
  addressLine: string | null;
  villageName: string | null;
}

const gmaps = (lat: string, lng: string): string => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

export default function AdminLocationsScreen(): React.JSX.Element {
  const [store, setStore] = useState<Store | null>(null);
  const [aps, setAps] = useState<Approach[] | null>(null);
  const [mapOpen, setMapOpen] = useState(false);
  const { busy, err, ok, setErr, run } = useAdminAction();

  const load = useCallback(async () => {
    try {
      const [s, a] = await Promise.all([api.get<Store>('/admin/store-location'), api.get<Approach[]>('/admin/approach-points')]);
      setStore(s);
      setAps(a);
    } catch (e) {
      setErr(errText(e, true));
    }
  }, [setErr]);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <AdminScreen title="Locations" err={err} ok={ok} loading={store === null}>
      <Card>
        <Text style={{ fontWeight: '700', fontSize: 16, color: colors.ink, marginBottom: space[2] }}>Shop (pickup) location</Text>
        {store ? (
          <View style={{ gap: space[2] }}>
            <LiveMap markers={[{ lat: store.lat, lng: store.lng, kind: 'pickup', label: 'Shop location' }]} label="Shop location" height={180} />
            <Row label="Coordinates" value={`${store.lat}, ${store.lng}`} />
            <Row label="Confirmed" value={store.confirmedAt ?? 'Not confirmed yet'} />
            <Btn label="Change on map" icon="map-2" tone="secondary" onPress={() => setMapOpen(true)} busy={busy === 'store'} />
          </View>
        ) : null}
      </Card>
      <Text style={{ fontWeight: '700', fontSize: 16, color: colors.ink, marginVertical: space[2] }}>Approach points (on the road)</Text>
      <Text style={{ color: colors.ink2, marginBottom: space[2] }}>Where a vehicle can reach. Riders see one as verified only after review; the customer&apos;s real pin stays separate.</Text>
      {aps && aps.length === 0 ? <Empty text="Nothing to review" /> : null}
      {aps?.map((a) => (
        <Card key={a.id}>
          <Row label="Status" value={a.status} strong />
          <Row label="Where" value={`${a.villageName ?? (a.ownerType === 'STORE' ? 'Shop' : '—')}${a.addressLine ? ` · ${a.addressLine}` : ''}`} />
          {a.note ? <Row label="Note" value={a.note} /> : null}
          <View style={{ flexDirection: 'row', gap: space[2], flexWrap: 'wrap' }}>
            {a.pinLat && a.pinLng ? <Btn label="Real pin" tone="secondary" icon="map-pin" onPress={() => void Linking.openURL(gmaps(a.pinLat as string, a.pinLng as string))} /> : null}
            <Btn label="Approach point" tone="secondary" icon="map-2" onPress={() => void Linking.openURL(gmaps(a.lat, a.lng))} />
          </View>
          {a.status === 'UNVERIFIED' ? (
            <View style={{ flexDirection: 'row', gap: space[2], marginTop: space[2] }}>
              <Btn label="Verify" icon="check" busy={busy === `v${a.id}`} onPress={() => void run(`v${a.id}`, () => api.patch(`/admin/approach-points/${a.id}`, { status: 'VERIFIED' }), 'Verified', () => void load())} />
              <Btn label="Reject" tone="secondary" busy={busy === `r${a.id}`} onPress={() => void run(`r${a.id}`, () => api.patch(`/admin/approach-points/${a.id}`, { status: 'REJECTED' }), 'Rejected', () => void load())} />
            </View>
          ) : null}
        </Card>
      ))}
      <MapPin
        visible={mapOpen}
        start={store ? { lat: Number(store.lat), lng: Number(store.lng) } : { lat: 25.742, lng: 81.954 }}
        note="Move the pin to the shop door and press the button. Village distances are recomputed."
        onClose={() => setMapOpen(false)}
        onPick={(p) => {
          setMapOpen(false);
          void run('store', () => api.put('/admin/store-location', { lat: p.lat, lng: p.lng }), 'Shop location saved', () => void load());
        }}
      />
    </AdminScreen>
  );
}
