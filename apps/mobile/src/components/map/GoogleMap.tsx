import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE, type Camera, type Region } from 'react-native-maps';
import { fromWorld, viewOfRegion, zoomTo, type MapViewState } from '@fb/shared-types';
import { colors } from '../../theme/tokens';
import type { MapProps } from './MapCanvas';
import { Mark, MARK, onTop, type MapMarker } from './marks';
import { ZoomButtons } from './ZoomButtons';

/** No picture at all after this long: the key is wrong or the phone has no Play services. */
const SILENT_MS = 15_000;

/** his choice holds for the next map too */
let lastSatellite = false;

const cameraOf = (v: MapViewState): Camera => {
  const p = fromWorld(v);
  return { center: { latitude: p.lat, longitude: p.lng }, zoom: v.z, heading: 0, pitch: 0 };
};

/**
 * Google's own map with the app's pins on it (C249). The view stays with whoever uses it, exactly as with our tiles: a finger
 * reports where the middle has moved to, all the way through the move, so what he confirms is what stands under the pin.
 */
export function GoogleMap({ view, onView, markers = [], line, straight, centre, label, style, onSize, onSilent }: MapProps & { onSilent: () => void }): React.JSX.Element {
  const ref = useRef<MapView>(null);
  const [size, setSize] = useState({ w: 320, h: 240 });
  const [first] = useState(() => cameraOf(view));
  // the view the map already shows; anything else came from outside and the map has to be moved there
  const shown = useRef(view);
  const silent = useRef(onSilent);
  silent.current = onSilent;
  const drawn = useRef(false);
  const [satellite, setSatellite] = useState(lastSatellite);

  useEffect(() => {
    const t = setTimeout(() => {
      if (!drawn.current) silent.current();
    }, SILENT_MS);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    if (view.x === shown.current.x && view.y === shown.current.y && view.z === shown.current.z) return;
    shown.current = view;
    ref.current?.animateCamera(cameraOf(view), { duration: 250 });
  }, [view]);

  const report = (v: MapViewState): void => {
    shown.current = v;
    onView?.(v);
  };
  // Google does not call every move of a finger a gesture (a double tap, say). Once it rests, what is on the screen is what counts.
  const rested = (r: Region): void => {
    if (!(r.longitudeDelta > 0)) return;
    const v = viewOfRegion(r, size.w);
    const s = shown.current;
    const px = 256 * 2 ** v.z;
    if (Math.abs(v.x - s.x) * px > 0.5 || Math.abs(v.y - s.y) * px > 0.5 || Math.abs(v.z - s.z) > 0.01) report(v);
  };
  const live = Boolean(onView);

  return (
    <View
      style={[styles.box, style]}
      onLayout={(e) => {
        const { width: w, height: h } = e.nativeEvent.layout;
        if (!w || !h) return;
        setSize({ w, h });
        onSize?.(w, h);
      }}
    >
      <View style={StyleSheet.absoluteFill} pointerEvents={live ? 'auto' : 'none'} accessibilityLabel={label} testID="map">
        <MapView
          ref={ref}
          provider={PROVIDER_GOOGLE}
          mapType={satellite ? 'hybrid' : 'standard'}
          style={StyleSheet.absoluteFill}
          initialCamera={first}
          scrollEnabled={live}
          zoomEnabled={live}
          rotateEnabled={false}
          pitchEnabled={false}
          toolbarEnabled={false}
          showsCompass={false}
          moveOnMarkerPress={false}
          onMapLoaded={() => {
            drawn.current = true;
          }}
          onRegionChange={(r, d) => {
            if (d.isGesture && r.longitudeDelta > 0) report(viewOfRegion(r, size.w));
          }}
          onRegionChangeComplete={rested}
        >
          {line && line.length > 1 ? (
            <Polyline coordinates={line.map(([lng, lat]) => ({ latitude: lat, longitude: lng }))} strokeColor={straight ? '#5b5b5b' : colors.g700} strokeWidth={straight ? 3 : 5} lineDashPattern={straight ? [8, 7] : undefined} />
          ) : null}
          {onTop(markers).map((m, i) => (
            <Pin key={`${m.kind}${i}`} m={m} />
          ))}
        </MapView>
      </View>
      {centre ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          {centre(size.w, size.h)}
        </View>
      ) : null}
      {live ? <ZoomButtons step={(dz) => onView?.(zoomTo(shown.current, Math.round(shown.current.z) + dz))} satellite={satellite} onSatellite={() => setSatellite((lastSatellite = !satellite))} /> : null}
    </View>
  );
}

/** Google keeps a picture of the mark. It is taken again only when the mark changes, or a cheap phone redraws it all day. */
function Pin({ m }: { m: MapMarker }): React.JSX.Element {
  const [fresh, setFresh] = useState(true);
  useEffect(() => {
    setFresh(true);
    const t = setTimeout(() => setFresh(false), 1500);
    return () => clearTimeout(t);
  }, [m.kind, m.stale]);
  const { w, h, ax, ay } = MARK[m.kind];
  return (
    <Marker identifier={`pin-${m.kind}-${m.lat}-${m.lng}`} coordinate={{ latitude: m.drawn?.lat ?? Number(m.lat), longitude: m.drawn?.lng ?? Number(m.lng) }} anchor={{ x: ax / w, y: ay / h }} tracksViewChanges={fresh} zIndex={m.kind === 'rider' ? 2 : 1} tappable={false}>
      <Mark kind={m.kind} stale={m.stale} />
    </Marker>
  );
}

const styles = StyleSheet.create({ box: { overflow: 'hidden', backgroundColor: '#e8e4da' } });
