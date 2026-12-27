/** v2 P14h (C211–C216) — test centres (pathology, diagnostic); hospitals will use the same shapes. */
export const CARE_TYPES = ['LAB', 'XRAY', 'ULTRASOUND', 'CT', 'MRI', 'ECG', 'OTHER'] as const;
export type CareType = (typeof CARE_TYPES)[number];
export const LAB_KINDS = ['PATHOLOGY', 'DIAGNOSTIC'] as const;
export type CareKind = (typeof LAB_KINDS)[number] | 'HOSPITAL';
/** HOME = they come for the sample · VISIT = he goes at his time · RIDE = they bring him and take him back */
export type CareHow = 'HOME' | 'VISIT' | 'RIDE';
export type CareStatus = 'UNPAID' | 'BOOKED' | 'ACCEPTED' | 'COMING' | 'DONE' | 'REPORTED' | 'CANCELLED';
/** Only these can be done at somebody's home. */
export const HOME_TYPES: readonly CareType[] = ['LAB', 'ECG'];
/** The law asks for a paper of its own: ultrasound = PC-PNDT registration, X-ray and CT = AERB licence. */
export const careLawPapers = (types: readonly CareType[]): ('PCPNDT' | 'AERB')[] => [...(types.includes('ULTRASOUND') ? (['PCPNDT'] as const) : []), ...(types.includes('XRAY') || types.includes('CT') ? (['AERB'] as const) : [])];
/** Never without a doctor's prescription. */
export const CARE_RX_TYPES: readonly CareType[] = ['ULTRASOUND', 'CT', 'MRI'];

export interface CareCentreCard {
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
}
export interface CareServiceCard {
  id: number;
  type: CareType;
  name: string;
  detail: string | null;
  prep: string | null;
  price: string;
  reportHours: number;
  rxRequired: boolean;
  atHome: boolean;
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
  fees: { home: string; ride: string; paper: string };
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
  how: CareHow;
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
  lines: { id: number; type: CareType; name: string; prep: string | null; price: string }[];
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
