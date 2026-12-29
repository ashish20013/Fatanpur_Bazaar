import React, { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fromWorld, googleMapsUrl, viewAt, type MapViewState } from '@fb/shared-types';
import { api, ApiError } from '../services/api';
import { requestLocationPermission } from '../services/location';
import { acquireFix } from '../services/pin';
import { useSite } from '../store/lang';
import { useSettings } from '../store/settings';
import { colors, font, radius, space, type as t } from '../theme/tokens';
import { Icon } from './Icon';
import { Input } from './Input';
import { MapCanvas } from './map/MapCanvas';
import { useMapMode } from '../store/mapMode';

/**
 * A52 / MASTER §11.3 — the person moves the map until the fixed middle pin sits on the exact spot, then presses
 * "यही सही जगह है". Same as the website's MapPicker: a map that was not moved gives back exactly the point it opened at
 * (no projection round-trip, no rounding — §11.7, C70).
 */
export function MapPin({ visible, start, note, onClose, onPick }: { visible: boolean; start: { lat: number; lng: number }; note?: string | null; onClose: () => void; onPick: (p: { lat: number; lng: number; moved: boolean }) => void }): React.JSX.Element {
  const site = useSite();
  const edge = useSafeAreaInsets();
  const { map } = useSettings();
  const [v, setV] = useState<MapViewState>(() => viewAt(start, 17));
  // the point the view stands on exactly; null once a finger has moved the map
  const exact = useRef<{ lat: number; lng: number; moved: boolean } | null>(null);
  const mode = useMapMode();
  const [linkOpen, setLinkOpen] = useState(false);
  const [link, setLink] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [finding, setFinding] = useState(false);

  const go = (p: { lat: number; lng: number }, moved: boolean): void => {
    exact.current = { lat: p.lat, lng: p.lng, moved };
    setV(viewAt(p, 18));
  };
  useEffect(() => {
    if (!visible) return;
    exact.current = { lat: start.lat, lng: start.lng, moved: false };
    setV(viewAt(start, 17));
    setLink('');
    setLinkOpen(false);
    setErr(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, start.lat, start.lng]);

  const openLink = async (): Promise<void> => {
    setErr(null);
    if (!googleMapsUrl(link)) return setErr(site.loc.linkOnly);
    try {
      go(await api.post<{ lat: number; lng: number }>('/location/google-link', { url: link }), true);
      setLinkOpen(false);
    } catch (e) {
      setErr(e instanceof ApiError ? e.messageHi : site.common.error);
    }
  };
  const mine = async (): Promise<void> => {
    setErr(null);
    setFinding(true);
    try {
      const r = (await requestLocationPermission()) ? await acquireFix({ readings: map.gpsReadings, timeoutMs: 15_000, maxAgeMs: map.gpsMaxAgeSec * 1000, thresholdM: map.gpsThresholdM }) : null;
      if (r?.ok) go(r.reading, true);
      else setErr(r && r.reason === 'TOO_INACCURATE' && r.accuracyM !== null ? site.loc.weak(r.accuracyM) : site.loc.denied);
    } finally {
      setFinding(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.wrap, { paddingTop: edge.top, paddingBottom: edge.bottom }]}>
        <View style={styles.head}>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={site.common.close} style={styles.headBtn}>
            <Icon name="x" size={22} color={colors.ink} />
          </Pressable>
          <Text style={styles.title}>{site.loc.map}</Text>
        </View>
        <View style={styles.top}>
          {note ? <Text style={styles.note}>{note}</Text> : null}
          <Text style={styles.hint}>{site.loc.mapHint}</Text>
          {linkOpen && mode === 'GOOGLE' ? (
            <View style={styles.linkRow}>
              <View style={{ flex: 1 }}>
                <Input label={site.loc.link} value={link} onChangeText={setLink} maxLength={2500} />
              </View>
              <Pressable onPress={() => void openLink()} disabled={!link.trim()} accessibilityRole="button" style={[styles.linkBtn, !link.trim() && { opacity: 0.5 }]}>
                <Text style={styles.linkText}>{site.loc.linkGo}</Text>
              </Pressable>
            </View>
          ) : mode === 'GOOGLE' ? (
            <Pressable onPress={() => setLinkOpen(true)} accessibilityRole="button" style={styles.ask}>
              <Text style={styles.linkText}>{site.loc.haveLink}</Text>
            </Pressable>
          ) : null}
          {err ? <Text style={styles.err} accessibilityRole="alert">{err}</Text> : null}
        </View>
        <View style={{ flex: 1 }}>
          <MapCanvas
            view={v}
            onView={(x) => {
              if (x.x !== v.x || x.y !== v.y) exact.current = null;
              setV(x);
            }}
            label={site.loc.map}
            style={{ flex: 1 }}
            centre={(w, h) => (
              <View pointerEvents="none" style={{ position: 'absolute', left: w / 2 - 23, top: h / 2 - 54 }}>
                <Svg width={46} height={55} viewBox="0 0 40 48">
                  <Path d="M20 47C20 47 36 29.5 36 18A16 16 0 1 0 4 18c0 11.5 16 29 16 29Z" fill="#b3261e" stroke="#fff" strokeWidth={2.5} />
                  <Circle cx={20} cy={18} r={6} fill="#fff" />
                </Svg>
              </View>
            )}
          />
          <Pressable disabled={finding} onPress={() => void mine()} accessibilityRole="button" style={[styles.mine, finding && { opacity: 0.6 }]}>
            <Icon name="current-location" size={18} color={colors.ink} />
            <Text style={styles.mineText}>{finding ? site.loc.taking : site.loc.mine}</Text>
          </Pressable>
        </View>
        <Pressable style={styles.confirm} accessibilityRole="button" onPress={() => onPick(exact.current ?? { ...fromWorld(v), moved: true })}>
          <Icon name="check" size={20} color="#fff" />
          <Text style={styles.confirmText}>{site.loc.mapDone}</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.card },
  head: { flexDirection: 'row', alignItems: 'center', gap: space[2], paddingHorizontal: space[3], minHeight: 56, borderBottomWidth: 1, borderBottomColor: colors.line },
  headBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: font.bodySemi, fontSize: t.lg, color: colors.ink },
  top: { paddingHorizontal: space[4], paddingVertical: space[2] },
  note: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ink },
  hint: { fontSize: t.body, color: colors.ink2 },
  ask: { minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start' },
  linkRow: { flexDirection: 'row', alignItems: 'flex-end', gap: space[2] },
  linkBtn: { minHeight: 48, marginBottom: space[4], justifyContent: 'center', paddingHorizontal: space[4], borderWidth: 1, borderColor: colors.em700, borderRadius: radius.sm },
  linkText: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.em800 },
  err: { fontSize: t.body, color: colors.danger },
  mine: { position: 'absolute', left: space[3], bottom: space[3], minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: space[2], paddingHorizontal: space[4], borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card },
  mineText: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ink },
  confirm: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space[2], minHeight: 56, margin: space[3], borderRadius: radius.md, backgroundColor: colors.em700 },
  confirmText: { color: '#fff', fontFamily: font.bodySemi, fontSize: t.body },
});
