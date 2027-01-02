import { useEffect, useRef, useState } from 'react';
import { metresApart, type MapPoint } from '@fb/shared-types';

const STEPS = 10;
const STEP_MS = 100;
/** farther than this he did not drive there between two reports: the mark simply stands at the new place */
const JUMP_M = 700;

/** The rider's mark drives to its new place within a second instead of jumping. Ends exactly on the reported point. */
export function useGlide(to: MapPoint | null): MapPoint | null {
  const [at, setAt] = useState(to);
  const now = useRef(to);
  const lat = to?.lat;
  const lng = to?.lng;
  useEffect(() => {
    const end = lat === undefined || lng === undefined ? null : { lat, lng };
    const from = now.current;
    const put = (p: MapPoint | null): void => {
      now.current = p;
      setAt(p);
    };
    if (!end || !from || (from.lat === end.lat && from.lng === end.lng) || metresApart(from, end) > JUMP_M) return put(end);
    let i = 0;
    const timer = setInterval(() => {
      i++;
      put(i >= STEPS ? end : { lat: from.lat + ((end.lat - from.lat) * i) / STEPS, lng: from.lng + ((end.lng - from.lng) * i) / STEPS });
      if (i >= STEPS) clearInterval(timer);
    }, STEP_MS);
    return () => clearInterval(timer);
  }, [lat, lng]);
  return at;
}
