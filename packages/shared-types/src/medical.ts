/** v2 P14g (C203–C208) — medical stores: verified stores list their own medicines or take an uploaded prescription. */
import type { CardExtras } from './api';
export const MED_FORMS = ['TABLET', 'SYRUP', 'CREAM', 'DROPS', 'INJECTION', 'POWDER', 'ITEM'] as const;
export type MedForm = (typeof MED_FORMS)[number];
export type MedStatus = 'OPEN' | 'TAKEN' | 'UNPAID' | 'PLACED' | 'ACCEPTED' | 'READY' | 'OUT' | 'DELIVERED' | 'CANCELLED';
export const MED_RETURN_REASONS = ['WRONG', 'DAMAGED', 'EXPIRED', 'NOT_NEEDED'] as const;
export type MedReturnReason = (typeof MED_RETURN_REASONS)[number];
export type MedReturnKind = 'RETURN' | 'REPLACE';

export interface MedStoreCard extends Partial<CardExtras> {
  id: number;
  name: string;
  address: string | null;
  licenceNo: string;
  pharmacist: string;
  isOpen: boolean;
  deliveryFee: string;
  deliveryMin: number;
  items: number;
}
export interface MedItemCard {
  id: number;
  name: string;
  salt: string;
  company: string;
  form: MedForm;
  pack: string;
  price: string;
  rxRequired: boolean;
  inStock: boolean;
  /** "2027-08" — the month printed on the pack that runs out first */
  expiry: string;
  store: { id: number; name: string; isOpen: boolean; deliveryFee: string; deliveryMin: number };
  photo?: CardExtras['photo'];
  video?: string | null;
}
/** the store's own line (and the admin's) */
export interface MedItemMine extends Omit<MedItemCard, 'store' | 'inStock'> {
  stockQty: number;
  status: 'LIVE' | 'PENDING' | 'REJECTED';
  reason: string | null;
  isOn: boolean;
  storeName?: string;
}
export interface MedStoreMine {
  id: number;
  name: string;
  isOpen: boolean;
  deliveryFee: string;
  deliveryMin: number;
  licenceNo: string;
  licenceTill: string;
  pharmacist: string;
  pharmacistReg: string;
  /** C245 — our riders deliver: the store does not set a delivery charge */
  byRider: boolean;
  /** set = no customer sees this store */
  stopped: string | null;
  items: MedItemMine[];
}
export interface MedLine {
  id: number;
  name: string;
  company: string | null;
  pack: string;
  rxRequired: boolean;
  quantity: number;
  price: string;
  lineTotal: string;
  batchNo: string | null;
  /** "2027-08" */
  expiry: string | null;
}
export interface MedReturnView {
  id: number;
  kind: MedReturnKind;
  reason: MedReturnReason;
  note: string | null;
  status: 'ASKED' | 'ACCEPTED' | 'DONE' | 'REFUSED';
  amount: string;
  fee: string;
  decideNote: string | null;
  lines: { id: number; name: string; quantity: number }[];
  createdAt: string;
}
export interface MedOrderListItem {
  medNumber: string;
  kind: 'LIST' | 'PARCHI';
  status: MedStatus;
  side: 'CUSTOMER' | 'STORE' | 'ADMIN';
  storeName: string | null;
  customerName: string | null;
  village: string | null;
  count: number;
  total: string | null;
  returnOpen: boolean;
  late: boolean;
  createdAt: string;
}
export type MedTripKind = 'DELIVER' | MedReturnKind;
export type MedTripStatus = 'SEARCHING' | 'TAKEN' | 'PICKED' | 'DONE' | 'CANCELLED';
/** What the rider sees of a medicine parcel (C245). Before he takes it `drop` has only the village. */
export interface MedTripView {
  id: number;
  kind: MedTripKind;
  status: MedTripStatus;
  medNumber: string;
  earning: string;
  store: { name: string; address: string | null; lat: string | null; lng: string | null };
  drop: { village: string | null; name?: string; line1?: string; landmark?: string | null; lat?: string | null; lng?: string | null };
  since: string;
}
export interface MedOrderView extends MedOrderListItem {
  store: { name: string; address: string | null; licenceNo: string; pharmacist: string; pharmacistReg: string; gstin: string | null; deliveryMin: number } | null;
  ship: { name: string; village: string | null; line1: string; landmark: string | null; lat: string | null; lng: string | null } | null;
  note: string | null;
  lines: MedLine[];
  itemsTotal: string;
  deliveryFee: string;
  amountPaid: string;
  refunded: string;
  cancelReason: string | null;
  /** the uploaded prescription (signed for this person, 10 minutes) */
  rxUrl: string | null;
  otp?: string;
  earning?: string;
  payBy: string | null;
  returns: MedReturnView[];
  /** null = cannot be returned (any more) */
  returnBy: string | null;
  /** delivery charge his next return would cost; "0" for the first one */
  returnFee: string;
  chat: boolean;
  /** C245 — true: our rider brings it (and fetches returns); false: the store does it itself */
  byRider: boolean;
  /** the rider's trip that is on now */
  trip: { id: number; kind: MedTripKind; status: MedTripStatus; riderId: number | null; riderName: string | null; escalated: boolean; riderAt: { lat: string; lng: string; at: string; accuracyM: number | null; stale: boolean } | null } | null;
  deliveredAt: string | null;
}
/** The last day of a printed "MM/YYYY" expiry, given as "2027-08". */
export function monthEnd(ym: string): string {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}
