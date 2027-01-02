import { useEffect, useState } from 'react';
import type { DoorKey, HomeResponse, JoinRole, RootCategory } from '@fb/shared-types';
import { api } from './api';
import { useSettings } from '../store/settings';
import type { Then } from '../navigation/afterLogin';

/** v2 P12c (C177) — the shop's categories (goods + feature pages) in the owner's order; the home screen fills it. */
let known: RootCategory[] | null = null;
const waiting = new Set<(r: RootCategory[]) => void>();

export function keepRail(h: HomeResponse): void {
  known = h.rail ?? h.roots; // an older server has no `rail`
  waiting.forEach((f) => f(known ?? []));
}

/** Only what this app can open: a feature may be off here while the website runs it. */
export function useRail(): RootCategory[] {
  const { doors } = useSettings();
  const [rail, setRail] = useState<RootCategory[]>(known ?? []);
  useEffect(() => {
    waiting.add(setRail);
    if (known) setRail(known);
    else void api.get<HomeResponse>('/catalog/home').then(keepRail, () => undefined);
    return () => {
      waiting.delete(setRail);
    };
  }, []);
  return rail.filter((c) => !c.feature || doors.includes(c.feature));
}

type Go = (screen: never, params?: never) => void;
/** The screen of each feature category; goods open their shelf. */
const SCREEN: Record<DoorKey, [string, object?]> = {
  list_shopping: ['ListShop'],
  bulk_order: ['BulkOrder'],
  rides: ['RideBook'],
  work_booking: ['Work'],
  doctor: ['Doctors'],
  medstore: ['Medical'],
  labs: ['Labs'],
  hospital: ['Hospitals'],
  schools: ['Schools'],
  plans: ['Plans'],
  kheti_rates: ['RateBoard', { slug: 'kheti' }],
  mandi_rates: ['RateBoard', { slug: 'mandi' }],
  jewellery_rates: ['RateBoard', { slug: 'sona-chandi' }],
  farm_news: ['Board', { kind: 'KHAD' }],
  schemes: ['Board', { kind: 'SCHEME' }],
  jobs: ['Board', { kind: 'JOB' }],
  lawyers: ['Board', { kind: 'LAWYER' }],
  land: ['Board', { kind: 'LAND' }],
};
export function openCategory(navigate: unknown, c: { slug: string; feature?: DoorKey }): void {
  const [screen, params] = c.feature ? SCREEN[c.feature] : ['Categories', { slug: c.slug }];
  (navigate as Go)(screen as never, params as never);
}
/** That category's registration. A visitor signs in first: an application needs an account. */
export function openJoin(navigate: unknown, role: JoinRole, category: { slug: string; name: string } | null, signedIn: boolean): void {
  const go = navigate as Go;
  const form: Then = role === 'SCHOOL' ? { name: 'SchoolAdd' } : role === 'CSC' ? { name: 'Csc' } : { name: 'PartnerApply', params: { role, category: category ?? undefined } };
  if (signedIn) go(form.name as never, form.params as never);
  else go('Phone' as never, { then: form } as never);
}
