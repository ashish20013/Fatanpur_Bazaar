/** v2 P14h, P14i (C211–C222) — test centres (pathology, diagnostic) and hospitals share these shapes. */
import type { CardExtras } from './api';
export const LAB_TYPES = ['LAB', 'XRAY', 'ULTRASOUND', 'CT', 'MRI', 'ECG', 'OTHER'] as const;
/** what a hospital can list, in the order a patient looks for it */
export const HOSPITAL_TYPES = ['OPD', 'OPERATION', 'BED', 'ICU', 'VENTILATOR', 'LAB', 'XRAY', 'ULTRASOUND', 'CT', 'MRI', 'ECG', 'OTHER'] as const;
export const CARE_TYPES = HOSPITAL_TYPES;
export type CareType = (typeof CARE_TYPES)[number];
export const LAB_KINDS = ['PATHOLOGY', 'DIAGNOSTIC'] as const;
export type CareKind = (typeof LAB_KINDS)[number] | 'HOSPITAL';
/** HOME = they come for the sample · VISIT = he goes at his time · RIDE = they bring him and take him back · AMBULANCE = the hospital's ambulance */
export type CareHow = 'HOME' | 'VISIT' | 'RIDE' | 'AMBULANCE';
export type CareStatus = 'UNPAID' | 'BOOKED' | 'ACCEPTED' | 'COMING' | 'DONE' | 'REPORTED' | 'CANCELLED';
/** Only these can be done at somebody's home. */
export const HOME_TYPES: readonly CareType[] = ['LAB', 'ECG'];
/** The law asks for a paper of its own: ultrasound = PC-PNDT registration, X-ray and CT = AERB licence. */
export const careLawPapers = (types: readonly CareType[]): ('PCPNDT' | 'AERB')[] => [...(types.includes('ULTRASOUND') ? (['PCPNDT'] as const) : []), ...(types.includes('XRAY') || types.includes('CT') ? (['AERB'] as const) : [])];
/** Never without a doctor's prescription. */
export const CARE_RX_TYPES: readonly CareType[] = ['ULTRASOUND', 'CT', 'MRI', 'OPERATION'];
/** Priced by the day; the hospital can say how many are free. */
export const CARE_DAY_TYPES: readonly CareType[] = ['BED', 'ICU', 'VENTILATOR'];
/** Ends with a report on the phone; the rest ends with the patient's code. */
export const CARE_REPORT_TYPES: readonly CareType[] = ['LAB', 'XRAY', 'ULTRASOUND', 'CT', 'MRI', 'ECG'];

export interface CareCentreCard extends Partial<CardExtras> {
  id: number;
  name: string;
  kind: CareKind;
  address: string | null;
  regNo: string;
  doctor: string;
  isOpen: boolean;
  openFrom: string;
  openTo: string;
  /** null = it does not offer that */
  homeFee: string | null;
  rideFee: string | null;
  paperFee: string | null;
  ambulanceFee: string | null;
  /** open day and night */
  emergency: boolean;
  about: string | null;
  depts: { id: number; nameHi: string; nameEn: string }[];
}
export interface CareServiceCard extends Partial<CardExtras> {
  id: number;
  type: CareType;
  name: string;
  detail: string | null;
  prep: string | null;
  price: string;
  reportHours: number;
  rxRequired: boolean;
  atHome: boolean;
  doctor: string | null;
  /** beds free right now; null = the hospital does not count them */
  freeNow: number | null;
  centre: CareCentreCard;
}
export interface CareServiceMine extends Omit<CareServiceCard, 'centre'> {
  isOn: boolean;
  /** the admin's reason; set = no customer sees it */
  stopped: string | null;
  centreName?: string;
}
export interface CareCentreMine extends CareCentreCard {
  regTill: string;
  doctorReg: string;
  types: CareType[];
  offDays: number[];
  slotMin: number;
  slotCap: number;
  /** what he typed last, kept while the switch is off */
  fees: { home: string; ride: string; paper: string; ambulance: string };
  stopped: string | null;
  services: CareServiceMine[];
}
export interface CareSlot {
  time: string;
  left: number;
}
export interface CareBookingListItem {
  bookingNo: string;
  status: CareStatus;
  side: 'CUSTOMER' | 'CENTRE' | 'ADMIN';
  kind: CareKind;
  how: CareHow;
  /** the vehicle was asked for at once */
  now: boolean;
  centreName: string;
  patientName: string;
  village: string | null;
  tests: string[];
  date: string;
  time: string;
  total: string;
  late: boolean;
  createdAt: string;
}
export interface CareBookingView extends CareBookingListItem {
  centre: { name: string; address: string | null; regNo: string; doctor: string; doctorReg: string; lat: string | null; lng: string | null };
  patient: { name: string; age: number; sex: 'M' | 'F' | 'O' };
  ship: { name: string; village: string | null; line1: string; landmark: string | null; lat: string | null; lng: string | null } | null;
  note: string | null;
  lines: { id: number; type: CareType; name: string; prep: string | null; price: string; quantity: number }[];
  needsReport: boolean;
  itemsTotal: string;
  tripFee: string;
  paperFee: string;
  wantPaper: boolean;
  paperGiven: boolean;
  amountPaid: string;
  refunded: string;
  cancelReason: string | null;
  canCancel: boolean;
  /** signed for this person, 10 minutes */
  rxUrl: string | null;
  reports: { id: number; url: string; pdf: boolean; at: string }[];
  /** when the report is promised */
  reportBy: string | null;
  code?: string;
  earning?: string;
  payBy: string | null;
  chat: boolean;
}
