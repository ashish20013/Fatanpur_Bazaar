// react-native-maps stand-in: the same camera, region and marker contract as Google's map, drawn as plain boxes. It is here to
// check what the app sends to and takes from the map; how Google's picture looks can only be seen on a phone.
import React, { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { fromWorld, panBy, toScreen, viewAt, zoomTo, type MapViewState } from '@fb/shared-types';

type Camera = { center: { latitude: number; longitude: number }; zoom: number };
const viewOf = (c: Camera): MapViewState => viewAt({ lat: c.center.latitude, lng: c.center.longitude }, c.zoom);
const Ctx = React.createContext<{ v: MapViewState; w: number; h: number }>({ v: { x: 0, y: 0, z: 1 }, w: 320, h: 240 });
export const PROVIDER_GOOGLE = 'google';

type Region = { latitude: number; longitude: number; latitudeDelta: number; longitudeDelta: number };
type Props = { initialCamera: Camera; scrollEnabled?: boolean; children?: React.ReactNode; onMapLoaded?: () => void; onRegionChange?: (r: Region, d: { isGesture: boolean }) => void; onRegionChangeComplete?: (r: Region, d: { isGesture: boolean }) => void };
const MapView = forwardRef<{ animateCamera: (c: Camera) => void }, Props>(function MapView(p, ref) {
  const box = useRef<HTMLDivElement>(null);
  const [v, setV] = useState(() => viewOf(p.initialCamera));
  const [s, setS] = useState({ w: 320, h: 240 });
  const now = useRef(v);
  const last = useRef<{ x: number; y: number } | null>(null);
  const region = (): Region => {
    const px = 256 * 2 ** now.current.z;
    const r = box.current!.getBoundingClientRect();
    const a = fromWorld({ x: now.current.x - r.width / 2 / px, y: now.current.y - r.height / 2 / px });
    const b = fromWorld({ x: now.current.x + r.width / 2 / px, y: now.current.y + r.height / 2 / px });
    return { latitude: (a.lat + b.lat) / 2, longitude: (a.lng + b.lng) / 2, latitudeDelta: a.lat - b.lat, longitudeDelta: b.lng - a.lng };
  };
  const to = (n: MapViewState): void => {
    now.current = n;
    setV(n);
  };
  useImperativeHandle(ref, () => ({
    animateCamera: (c) => {
      to(viewOf(c));
      setTimeout(() => p.onRegionChangeComplete?.(region(), { isGesture: false }), 30);
    },
  }));
  useLayoutEffect(() => {
    const r = box.current!.getBoundingClientRect();
    setS({ w: r.width, h: r.height });
    if (!(window as unknown as { __noGoogle?: boolean }).__noGoogle) setTimeout(() => p.onMapLoaded?.(), 50);
  }, []);
  return (
    <div
      ref={box}
      data-testid="google-map"
      data-zoom={v.z}
      data-at={`${fromWorld(v).lat},${fromWorld(v).lng}`}
      style={{ position: 'absolute', inset: 0, background: '#dfe8d8', overflow: 'hidden', touchAction: 'none' }}
      onPointerDown={(e) => p.scrollEnabled && (last.current = { x: e.clientX, y: e.clientY })}
      onPointerMove={(e) => {
        if (!last.current) return;
        to(panBy(now.current, e.clientX - last.current.x, e.clientY - last.current.y));
        last.current = { x: e.clientX, y: e.clientY };
        p.onRegionChange?.(region(), { isGesture: true });
      }}
      onPointerUp={() => {
        if (last.current) p.onRegionChangeComplete?.(region(), { isGesture: true });
        last.current = null;
      }}
      // as Google may do it: moved by the person, yet not called a gesture
      onDoubleClick={(e) => {
        const r = box.current!.getBoundingClientRect();
        to(zoomTo(now.current, now.current.z + 1, e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2));
        p.onRegionChangeComplete?.(region(), { isGesture: false });
      }}
    >
      <Ctx.Provider value={{ v, ...s }}>{p.children}</Ctx.Provider>
    </div>
  );
});
export default MapView;

export function Marker({ identifier, coordinate, anchor, children }: { identifier: string; coordinate: { latitude: number; longitude: number }; anchor: { x: number; y: number }; children: React.ReactNode }): React.JSX.Element {
  const { v, w, h } = React.useContext(Ctx);
  const q = toScreen(v, { lat: coordinate.latitude, lng: coordinate.longitude }, w, h);
  return (
    <div data-testid={identifier} data-at={`${coordinate.latitude},${coordinate.longitude}`} style={{ position: 'absolute', left: q.x, top: q.y, transform: `translate(${-anchor.x * 100}%, ${-anchor.y * 100}%)` }}>
      {children}
    </div>
  );
}
export function Polyline({ coordinates }: { coordinates: unknown[] }): React.JSX.Element {
  return <i data-testid="google-line" data-n={coordinates.length} />;
}
