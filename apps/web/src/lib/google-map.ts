'use client';

import { useEffect, useLayoutEffect, useState, type RefObject } from 'react';
import { fromWorld, type MapViewState } from '@fb/shared-types/dist/map-view';
import type { MapOpen } from '@fb/shared-types';
import { call } from './client';
import { googleBroken, toOsm } from './map-mode';

/** The little of Google's library that we use. */
type GMap = { moveCamera(o: { center: { lat: number; lng: number }; zoom: number }): void; setMapTypeId(t: string): void };
type GWindow = Window & { gm_authFailure?: () => void; fbMapReady?: () => void; google?: { maps: { Map: new (el: HTMLElement, o: Record<string, unknown>) => GMap } } };
type Held = { el: HTMLDivElement; map: GMap };
type Owner = { h: Held | null; put(h: Held | null): void };

const WAIT_MS = 15_000;
let script: Promise<void> | null = null;
/** Maps nobody shows right now. Google counts every new map, so the small one, the big one and the next page share one. */
const idle: Held[] = [];
const owners = new Set<Owner>();

function load(key: string): Promise<void> {
  script ??= new Promise((ok, no) => {
    const w = window as GWindow;
    w.gm_authFailure = () => googleBroken('KEY');
    w.fbMapReady = ok;
    const s = document.createElement('script');
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=quarterly&loading=async&callback=fbMapReady&language=${document.documentElement.lang || 'hi'}&region=IN`;
    s.async = true;
    // Google copies this onto the pieces it adds itself
    s.nonce = document.querySelector<HTMLScriptElement>('script[nonce]')?.nonce ?? '';
    s.onerror = no;
    document.head.append(s);
    setTimeout(no, WAIT_MS);
  });
  return script;
}

/** null = Google is not to be used after all; the mode has already been changed */
async function take(): Promise<Held | null> {
  const old = idle.pop();
  if (old) return old;
  const r = await call<MapOpen>('/maps/open', { method: 'POST', body: {} }).catch(() => null);
  if (r?.mode !== 'GOOGLE' || !r.key) {
    toOsm();
    return null;
  }
  try {
    await load(r.key);
    const el = document.createElement('div');
    el.className = 'absolute inset-0 isolate'; // Google's own layers must not rise above our pins and buttons
    // fingers, buttons and pins are ours (MapCanvas), the same on both maps; Google gives the picture
    const map = new (window as GWindow).google!.maps.Map(el, { center: { lat: 25.742, lng: 81.954 }, zoom: 15, renderingType: 'RASTER', isFractionalZoomEnabled: true, disableDefaultUI: true, gestureHandling: 'none', keyboardShortcuts: false, clickableIcons: false, disableDoubleClickZoom: true, backgroundColor: '#e8e4da' });
    return { el, map };
  } catch {
    googleBroken('LOAD');
    return null;
  }
}

/** Puts Google's picture into `host` and keeps it on the same view as the pins. Returns whether it is there. */
export function useGoogleMap(host: RefObject<HTMLElement | null>, on: boolean, view: MapViewState, satellite: boolean): boolean {
  const [held, setHeld] = useState<Held | null>(null);
  useEffect(() => {
    if (!on) return;
    let gone = false;
    const me: Owner = {
      h: null,
      put: (h) => {
        me.h = h;
        if (h) host.current?.prepend(h.el);
        setHeld(h);
      },
    };
    // a full-screen map borrows the one it covers and gives it back afterwards
    const below = !idle.length && host.current?.closest('[role=dialog]') ? [...owners].reverse().find((o) => o.h) : undefined;
    owners.add(me);
    if (below) {
      const h = below.h;
      below.put(null);
      me.put(h);
    } else
      void take().then((h) => {
        if (h && gone) idle.push(h);
        else if (h) me.put(h);
      });
    return () => {
      gone = true;
      owners.delete(me);
      const h = me.h;
      me.put(null);
      if (!h) return;
      h.el.remove();
      if (below && owners.has(below) && !below.h) below.put(h);
      else idle.push(h);
    };
  }, [on, host]);
  useLayoutEffect(() => {
    held?.map.moveCamera({ center: fromWorld(view), zoom: view.z });
  }, [held, view.x, view.y, view.z]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    held?.map.setMapTypeId(satellite ? 'hybrid' : 'roadmap');
  }, [held, satellite]);
  return on && held !== null;
}
