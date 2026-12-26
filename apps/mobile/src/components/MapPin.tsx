import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Modal, PanResponder, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { MAX_Z, MIN_Z, TILE, TILE_HEADERS, project, tilesFor, unproject } from '../utils/mapTiles';
import { useSettings } from '../store/settings';
import { useSite } from '../store/lang';
import { colors, font, radius, space, type as t } from '../theme/tokens';
import { googleMapsUrl } from '@fb/shared-types';
import { api, ApiError } from '../services/api';
import { Icon } from './Icon';
import { Input } from './Input';

/**
 * A52 / MASTER §11.3 — the person drags the map until the fixed centre pin sits on the exact spot, then presses
 * "यही सही जगह है". GPS only decides where the map opens. Same behaviour as the website's MapPicker:
 * unmoved → the exact starting point comes back (no projection round-trip, no rounding — §11.7, C70).
 */
export function MapPin({
  visible,
  start,
  note,
  onClose,
  onPick,
}: {
  visible: boolean;
  start: { lat: number; lng: number };
  note?: string | null;
  onClose: () => void;
  onPick: (p: { lat: number; lng: number; moved: boolean }) => void;
}): React.JSX.Element {
  const site = useSite();
  const { map } = useSettings();
  const [z, setZ] = useState(17);
  const [c, setC] = useState(() => project(start.lat, start.lng, 17));
  const [size, setSize] = useState({ w: 320, h: 360 });
  const moved = useRef(false);
  // a point from a pasted link comes back exactly as Google gave it, unless the map is moved afterwards
  const linked = useRef<{ lat: number; lng: number } | null>(null);
  const [link, setLink] = useState('');
  const [linkErr, setLinkErr] = useState<string | null>(null);
  const origin = useRef({ x: 0, y: 0 });
  const cRef = useRef(c);
  cRef.current = c;

  useEffect(() => {
    if (!visible) return;
    setZ(17);
    setC(project(start.lat, start.lng, 17));
    moved.current = false;
    linked.current = null;
    setLink('');
    setLinkErr(null);
  }, [visible, start.lat, start.lng]);

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          origin.current = { ...cRef.current };
        },
        onPanResponderMove: (_e, g) => {
          if (Math.abs(g.dx) + Math.abs(g.dy) > 2) moved.current = true;
          setC({ x: origin.current.x - g.dx, y: origin.current.y - g.dy });
        },
      }),
    [],
  );

  const openLink = async (): Promise<void> => {
    setLinkErr(null);
    if (!googleMapsUrl(link)) return setLinkErr(site.loc.linkOnly);
    try {
      const p = await api.post<{ lat: number; lng: number }>('/location/google-link', { url: link });
      linked.current = p;
      moved.current = false;
      setZ(17);
      setC(project(p.lat, p.lng, 17));
    } catch (e) {
      setLinkErr(e instanceof ApiError ? e.messageHi : site.common.error);
    }
  };

  const zoom = (dz: number): void => {
    const nz = Math.max(MIN_Z, Math.min(MAX_Z, z + dz));
    if (nz === z) return;
    const f = 2 ** (nz - z);
    setC((p) => ({ x: p.x * f, y: p.y * f }));
    setZ(nz);
  };

  const tiles = tilesFor(c.x, c.y, z, size.w, size.h, map.tileUrl);
  const onLayout = (e: LayoutChangeEvent): void => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height });

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.wrap}>
        <View style={styles.head}>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={site.common.close} style={styles.headBtn}>
            <Icon name="x" size={22} color={colors.ink} />
          </Pressable>
          <Text style={styles.title}>{site.loc.map}</Text>
        </View>
        {note ? <Text style={styles.note}>{note}</Text> : null}
        <Text style={styles.hint}>{site.loc.mapHint}</Text>
        <View style={styles.linkRow}>
          <View style={{ flex: 1 }}>
            <Input label={site.loc.link} value={link} onChangeText={setLink} placeholder="https://maps.app.goo.gl/…" maxLength={2500} />
          </View>
          <Pressable onPress={() => void openLink()} disabled={!link.trim()} accessibilityRole="button" style={[styles.linkBtn, !link.trim() && { opacity: 0.5 }]}>
            <Text style={styles.linkText}>{site.loc.linkGo}</Text>
          </Pressable>
        </View>
        {linkErr ? <Text style={styles.linkErr}>{linkErr}</Text> : null}
        <View style={styles.box} onLayout={onLayout} {...pan.panHandlers}>
          {tiles.map((tl) => (
            <Image key={tl.key} source={{ uri: tl.uri, headers: TILE_HEADERS }} style={[styles.tile, { left: tl.left, top: tl.top }]} />
          ))}
          <View pointerEvents="none" style={[styles.pin, { left: size.w / 2 - 20, top: size.h / 2 - 48 }]}>
            <Svg width={40} height={48} viewBox="0 0 40 48">
              <Path d="M20 47C20 47 36 29.5 36 18A16 16 0 1 0 4 18c0 11.5 16 29 16 29Z" fill="#b3261e" stroke="#fff" strokeWidth={2.5} />
              <Circle cx={20} cy={18} r={6} fill="#fff" />
            </Svg>
          </View>
          <View style={styles.zoom}>
            <Pressable onPress={() => zoom(1)} accessibilityLabel={site.loc.zoomIn} style={styles.zoomBtn}>
              <Icon name="plus" size={20} color={colors.ink} />
            </Pressable>
            <Pressable onPress={() => zoom(-1)} accessibilityLabel={site.loc.zoomOut} style={styles.zoomBtn}>
              <Icon name="minus" size={20} color={colors.ink} />
            </Pressable>
          </View>
          <Text style={styles.credit}>{map.attribution}</Text>
        </View>
        <Pressable
          style={styles.confirm}
          accessibilityRole="button"
          onPress={() => {
            if (!moved.current && linked.current) return onPick({ ...linked.current, moved: true });
            if (!moved.current) return onPick({ lat: start.lat, lng: start.lng, moved: false });
            const p = unproject(c.x, c.y, z);
            onPick({ lat: p.lat, lng: p.lng, moved: true });
          }}
        >
          <Icon name="check" size={20} color="#fff" />
          <Text style={styles.confirmText}>{site.loc.mapDone}</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

/** A still, small map of a saved pin (checkout): drawn at exactly the API's coordinates. */
export function PinPreview({ lat, lng, label }: { lat: number; lng: number; label: string }): React.JSX.Element {
  const { map } = useSettings();
  const [w, setW] = useState(320);
  const h = 150;
  const z = 17;
  const c = project(lat, lng, z);
  const tiles = tilesFor(c.x, c.y, z, w, h, map.tileUrl);
  return (
    <View accessibilityRole="image" accessibilityLabel={label} style={[styles.preview, { height: h }]} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {tiles.map((tl) => (
        <Image key={tl.key} source={{ uri: tl.uri, headers: TILE_HEADERS }} style={[styles.tile, { left: tl.left, top: tl.top }]} />
      ))}
      <View pointerEvents="none" style={[styles.pin, { left: w / 2 - 16, top: h / 2 - 40 }]}>
        <Svg width={32} height={40} viewBox="0 0 40 48">
          <Path d="M20 47C20 47 36 29.5 36 18A16 16 0 1 0 4 18c0 11.5 16 29 16 29Z" fill="#b3261e" stroke="#fff" strokeWidth={2.5} />
          <Circle cx={20} cy={18} r={6} fill="#fff" />
        </Svg>
      </View>
      <Text style={styles.credit}>{map.attribution}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.card },
  head: { flexDirection: 'row', alignItems: 'center', gap: space[2], paddingHorizontal: space[3], minHeight: 56, borderBottomWidth: 1, borderBottomColor: colors.line },
  headBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: font.bodySemi, fontSize: t.lg, color: colors.ink },
  note: { paddingHorizontal: space[4], paddingTop: space[3], fontFamily: font.bodySemi, fontSize: t.body, color: colors.ink },
  hint: { paddingHorizontal: space[4], paddingTop: space[1], fontSize: t.body, color: colors.ink2 },
  linkRow: { flexDirection: 'row', alignItems: 'flex-end', gap: space[2], paddingHorizontal: space[4], paddingTop: space[2] },
  linkBtn: { minHeight: 48, marginBottom: space[4], justifyContent: 'center', paddingHorizontal: space[4], borderWidth: 1, borderColor: colors.em700, borderRadius: radius.sm },
  linkText: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.em800 },
  linkErr: { paddingHorizontal: space[4], fontSize: t.base, color: colors.danger },
  box: { flex: 1, margin: space[3], borderRadius: radius.lg, overflow: 'hidden', backgroundColor: '#e8e4da' },
  tile: { position: 'absolute', width: TILE, height: TILE },
  pin: { position: 'absolute' },
  zoom: { position: 'absolute', right: 8, top: 8, backgroundColor: colors.card, borderRadius: radius.md, overflow: 'hidden', borderWidth: 1, borderColor: colors.line },
  zoomBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  credit: { position: 'absolute', right: 4, bottom: 2, fontSize: 10, color: colors.ink2, backgroundColor: 'rgba(255,255,255,0.85)', paddingHorizontal: 4 },
  confirm: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space[2], minHeight: 52, margin: space[3], marginTop: 0, borderRadius: radius.md, backgroundColor: colors.em700 },
  confirmText: { color: '#fff', fontFamily: font.bodySemi, fontSize: t.body },
  preview: { width: '100%', borderRadius: radius.lg, overflow: 'hidden', backgroundColor: '#e8e4da', borderWidth: 1, borderColor: colors.line },
});
