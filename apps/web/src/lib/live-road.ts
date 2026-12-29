'use client';

import { useEffect, useRef, useState } from 'react';
import { askRoad, etaOf } from '@fb/shared-types/dist/map-mode';
import type { MapPoint } from '@fb/shared-types/dist/map-view';
import type { LiveRoute } from '@fb/shared-types';
import { askMode, mapCall, useMapMode } from './map-mode';

/** `leg` = the step the job is at (its status): a new step is a new road. `me` = the phone in hand is the rider's. */
export type Trip = { kind: 'ORDER' | 'RIDE' | 'MED'; no: string; leg: string; me?: boolean };

/**
 * The road still ahead of the rider, with minutes and km. One question lasts for the whole way: the phone itself works out how much
 * of the road is left, and asks again only when he has taken another road.
 */
export function useLiveRoad(trip: Trip | undefined, rider: (MapPoint & { stale?: boolean }) | null): { line: [number, number][]; min: number; km: number } | null {
  const mode = useMapMode();
  const [got, setGot] = useState<{ for: string; road: LiveRoute | null } | null>(null);
  const last = useRef({ for: '', at: 0 });
  const id = trip && mode ? `${trip.kind}${trip.no}${trip.leg}${mode}` : '';
  const here = got && got.for === id ? got.road : null;
  const where = rider && !rider.stale ? rider : null;

  useEffect(() => {
    if (!trip || !id || !where || !askRoad(last.current, id, here?.route, where)) return;
    last.current = { for: id, at: Date.now() };
    mapCall<LiveRoute | null>('/maps/live', { method: 'POST', body: { kind: trip.kind, no: trip.no, ...(trip.me ? { at: { lat: where.lat, lng: where.lng } } : {}) } }).then(
      (road) => {
        // the server has changed the map since: this road belongs on the other one
        if (road?.route.by && road.route.by !== mode) return void askMode();
        setGot({ for: id, road });
      },
      () => undefined,
    );
  });
  const eta = where ? etaOf(here?.route, where) : null;
  return eta ? { line: eta.ahead, min: eta.min, km: eta.km } : null;
}
