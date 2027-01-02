import { Linking } from 'react-native';
import { api } from './api';
import { CONFIG } from '../config';

/**
 * v2 P4 — Cashfree's checkout for an order, in the phone's browser (no native payment SDK in the app).
 * Our server makes the session (amount from the order, never from the app); the website's /pay/s
 * page hands it to Cashfree; Cashfree comes back to /pay/done, and the order screen asks our server.
 */
export async function openGatewayPayment(orderNumber: string): Promise<void> {
  const s = await api.post<{ paymentSessionId: string; mode: string }>(`/payments/gateway/session/${orderNumber}?client=app`, {});
  await Linking.openURL(`${CONFIG.siteUrl}/pay/s?sid=${encodeURIComponent(s.paymentSessionId)}&m=${s.mode === 'PROD' ? 'p' : 't'}&o=${encodeURIComponent(orderNumber)}`);
}

/** "Did it go through?" — the server asks Cashfree. */
export function checkGatewayPayment(orderNumber: string): Promise<{ paymentStatus: string }> {
  return api.post<{ paymentStatus: string }>(`/payments/gateway/check/${orderNumber}`, {});
}

/** v2 P5d — the same checkout for a plan (SUB-…): the server makes the session from the plan's own total. */
export async function openPlanPayment(subNumber: string): Promise<void> {
  const s = await api.post<{ paymentSessionId: string; mode: string }>(`/users/me/plans/${subNumber}/pay?client=app`, {});
  await Linking.openURL(`${CONFIG.siteUrl}/pay/s?sid=${encodeURIComponent(s.paymentSessionId)}&m=${s.mode === 'PROD' ? 'p' : 't'}&o=${encodeURIComponent(subNumber)}`);
}

/** v2 P13 — more goods in a running plan (PC-…): the server makes the session from the difference it worked out. */
export async function openPlanChangePayment(changeNumber: string, subNumber: string): Promise<void> {
  const s = await api.post<{ paymentSessionId: string; mode: string }>(`/users/me/plan-changes/${changeNumber}/pay?client=app`, {});
  await Linking.openURL(`${CONFIG.siteUrl}/pay/s?sid=${encodeURIComponent(s.paymentSessionId)}&m=${s.mode === 'PROD' ? 'p' : 't'}&o=${encodeURIComponent(subNumber)}`);
}

/** v2 P9d-2 — the same checkout for a doctor consultation (DC-…): the server makes the session from the doctor's fee. */
export async function openConsultPayment(consultNumber: string): Promise<void> {
  const s = await api.post<{ paymentSessionId: string; mode: string }>(`/consultations/${consultNumber}/pay?client=app`, {});
  await Linking.openURL(`${CONFIG.siteUrl}/pay/s?sid=${encodeURIComponent(s.paymentSessionId)}&m=${s.mode === 'PROD' ? 'p' : 't'}&o=${encodeURIComponent(consultNumber)}`);
}

/** v2 P10b — the same checkout for a ride (RD-…): the server makes the session from the fixed fare. */
export async function openRidePayment(rideNumber: string): Promise<void> {
  const s = await api.post<{ paymentSessionId: string; mode: string }>(`/rides/${rideNumber}/pay?client=app`, {});
  await Linking.openURL(`${CONFIG.siteUrl}/pay/s?sid=${encodeURIComponent(s.paymentSessionId)}&m=${s.mode === 'PROD' ? 'p' : 't'}&o=${encodeURIComponent(rideNumber)}`);
}

/** v2 P14d — the same checkout for a booking for later (DL-…): the server takes the agreed price. */
export async function openDealPayment(dealNumber: string): Promise<void> {
  const { session: s } = await api.post<{ session: { paymentSessionId: string; mode: string } }>(`/deals/${dealNumber}/pay?client=app`, { payMethod: 'ONLINE' });
  await Linking.openURL(`${CONFIG.siteUrl}/pay/s?sid=${encodeURIComponent(s.paymentSessionId)}&m=${s.mode === 'PROD' ? 'p' : 't'}&o=${encodeURIComponent(dealNumber)}`);
}

/** v2 P14g — the same checkout for medicines (MD-…): the server takes the bill's total. */
export async function openMedPayment(medNumber: string): Promise<void> {
  const { session: s } = await api.post<{ session: { paymentSessionId: string; mode: string } }>(`/med/orders/${medNumber}/pay?client=app`, { method: 'ONLINE' });
  await Linking.openURL(`${CONFIG.siteUrl}/pay/s?sid=${encodeURIComponent(s.paymentSessionId)}&m=${s.mode === 'PROD' ? 'p' : 't'}&o=${encodeURIComponent(medNumber)}`);
}

/** v2 P14e — extra money of a job (its own reference, DX-…). */
export async function openExtraPayment(dealNumber: string, extraId: number): Promise<void> {
  const { session: s } = await api.post<{ session: { paymentSessionId: string; mode: string } }>(`/deals/${dealNumber}/extra/${extraId}/pay?client=app`, { payMethod: 'ONLINE' });
  await Linking.openURL(`${CONFIG.siteUrl}/pay/s?sid=${encodeURIComponent(s.paymentSessionId)}&m=${s.mode === 'PROD' ? 'p' : 't'}&o=${encodeURIComponent(dealNumber)}`);
}

/** v2 P11d — the same checkout for a big order (BK-…). `version` = the price list on his screen. */
export async function openBulkPayment(bulkNumber: string, version: number, part: 'ADVANCE' | 'BALANCE'): Promise<void> {
  const s = await api.post<{ paymentSessionId: string; mode: string }>(`/bulk-requests/${bulkNumber}/pay?client=app`, { method: 'ONLINE', version, part });
  await Linking.openURL(`${CONFIG.siteUrl}/pay/s?sid=${encodeURIComponent(s.paymentSessionId)}&m=${s.mode === 'PROD' ? 'p' : 't'}&o=${encodeURIComponent(bulkNumber)}`);
}

/** v2 P14h — the same checkout for a test booking (CB-…). */
export async function openCarePayment(bookingNo: string): Promise<void> {
  const { session: s } = await api.post<{ session: { paymentSessionId: string; mode: string } }>(`/care/bookings/${bookingNo}/pay?client=app`, { method: 'ONLINE' });
  await Linking.openURL(`${CONFIG.siteUrl}/pay/s?sid=${encodeURIComponent(s.paymentSessionId)}&m=${s.mode === 'PROD' ? 'p' : 't'}&o=${encodeURIComponent(bookingNo)}`);
}
